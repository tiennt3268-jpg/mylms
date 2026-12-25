import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { SignJWT, generateKeyPair } from 'jose';
import { createApp } from '../server/app.js';
import { openStorage } from '../server/storage.js';
import fflate from '../server/fflate.cjs';
import { migrate } from '../migrate.js';

const origin = 'https://mylms.test', clientId = 'test-client';
const google = await generateKeyPair('RS256'), stranger = await generateKeyPair('RS256');
let app, client;

const idToken = (claims, { key = google.privateKey, audience = clientId } = {}) =>
  new SignJWT({ email_verified: true, ...claims }).setProtectedHeader({ alg: 'RS256' })
    .setIssuer('https://accounts.google.com').setAudience(audience).setExpirationTime('5m').sign(key);

async function call(path, { cookie, json, body, headers = {}, from = origin } = {}) {
  const post = json !== undefined || body !== undefined;
  const response = await app(new Request(origin + '/api/' + path, {
    method: post ? 'POST' : 'GET', body: json !== undefined ? JSON.stringify(json) : body,
    headers: { host: 'mylms.test', ...(post ? { origin: from } : {}), ...(cookie ? { cookie } : {}), ...headers }
  }));
  const bytes = Buffer.from(await response.arrayBuffer());
  let data = null;
  try { data = JSON.parse(bytes); } catch {}
  return { status: response.status, data, bytes, cookie: response.headers.get('set-cookie') };
}
const signInWith = async credential => call('auth/google', { json: { credential } });
async function signIn(sub, email) {
  const result = await signInWith(await idToken({ sub, email, name: sub }));
  assert.equal(result.status, 200);
  const cookie = result.cookie.split(';')[0];
  const profile = email.endsWith('@ueh.edu.vn') ? { fullName: sub, department: 'KDQT' }
    : { familyName: 'Nguyen', givenName: sub, studentClass: 'A1', studentId: sub };
  assert.equal((await call('member/profile', { cookie, json: profile })).status, 200);
  return cookie;
}

before(async () => {
  client = createClient({ url: 'file:' + join(mkdtempSync(join(tmpdir(), 'mylms-')), 'test.sqlite') });
  await migrate(client);
  await migrate(client); // running again must change nothing
  app = createApp({ storage: openStorage(client), googleKeys: google.publicKey, clientId, secret: 'test-secret' });
});

test('only verified UEH Google accounts can sign in, and the email sets the role', async () => {
  assert.equal((await signInWith(await idToken({ sub: 't', email: 'gv@ueh.edu.vn' }))).data.user.role, 'instructor');
  assert.equal((await signInWith(await idToken({ sub: 's', email: 'sv@st.ueh.edu.vn' }))).data.user.role, 'student');
  for (const email of ['a@gmail.com', 'a@ueh.edu.vn.evil.com', 'a@evil-ueh.edu.vn', 'a@b@ueh.edu.vn']) {
    assert.equal((await signInWith(await idToken({ sub: 'x', email }))).status, 403, email);
  }
  assert.equal((await signInWith(await idToken({ sub: 'x', email: 'gv@ueh.edu.vn', email_verified: false }))).status, 403);
  assert.equal((await signInWith(await idToken({ sub: 'x', email: 'gv@ueh.edu.vn' }, { key: stranger.privateKey }))).status, 401);
  assert.equal((await signInWith(await idToken({ sub: 'x', email: 'gv@ueh.edu.vn' }, { audience: 'other-app' }))).status, 401);
});

test('requests without a valid session or from another site are refused', async () => {
  assert.equal((await call('member/bootstrap')).status, 401);
  assert.equal((await call('member/bootstrap', { cookie: 'mylms_session=forged' })).status, 401);
  const cookie = await signIn('csrf', 'csrf@ueh.edu.vn');
  assert.equal((await call('member/courses', { cookie, json: { courses: [] }, from: 'https://evil.test' })).status, 403);
  assert.equal((await call('member/courses', { cookie, json: { courses: [] }, from: 'null' })).status, 403);
});

test('a student submission reaches the instructor, and nobody else', async () => {
  const teacher = await signIn('teacher', 'teacher@ueh.edu.vn'), other = await signIn('other', 'other@ueh.edu.vn');
  const student = await signIn('student', 'student@st.ueh.edu.vn'), classmate = await signIn('classmate', 'classmate@st.ueh.edu.vn');
  await call('member/courses', { cookie: teacher, json: { courses: [{ id: 'c', name: 'IB', code: 'IBS201' }] } });
  const assignment = (id, extra) => ({ id, title: id, status: 'published', ...extra });
  assert.equal((await call('member/class-assignments', { cookie: teacher, json: { courseId: 'c', assignments: [
    assignment('quiz', { kind: 'mcq', questions: [{ text: '1+1?', options: ['1', '2'], correct: 1 }] }),
    assignment('essay', { kind: 'essay', format: 'file', questions: ['Attach your report'] })
  ] } })).data.saved, 2);

  assert.equal((await call('member/class-assignments?courseId=c', { cookie: student })).status, 403);
  for (const cookie of [student, classmate]) await call('member/enroll', { cookie, json: { courseId: 'c' } });
  const seen = (await call('member/class-assignments?courseId=c', { cookie: student })).data.assignments;
  assert.equal(seen.length, 2);
  assert.equal(JSON.stringify(seen).includes('correct'), false);

  const quiz = await call('member/submit-assignment', { cookie: student, json: { assignmentId: 'quiz', answers: ['1'] } });
  assert.equal(quiz.data.submission.score, 10);

  // 9 MB is over the 4.5 MB Vercel limit, so it travels in three parts.
  const file = Buffer.alloc(9 * 1024 * 1024, 'report-'), id = crypto.randomUUID(), size = 4 * 1024 * 1024;
  for (let part = 0; part < 3; part++) {
    assert.equal((await call(`member/upload-part?id=${id}&part=${part}`, { cookie: student, body: file.subarray(part * size, (part + 1) * size) })).status, 200);
  }
  const uploaded = await call('member/classwork-file?assignmentId=essay&kind=submission&fileId=f1',
    { cookie: student, body: '', headers: { 'x-upload-id': id, 'x-upload-parts': '3' } });
  assert.equal(uploaded.status, 200);
  assert.equal((await client.execute("SELECT count(*) AS n FROM stored_files WHERE key LIKE 'uploads/%'")).rows[0].n, 0);
  assert.equal((await call('member/submit-assignment', { cookie: student, json: { assignmentId: 'essay', answers: [''], files: [{ id: 'f1', name: 'r.pdf', size: file.length, serverKey: uploaded.data.serverKey }] } })).status, 200);

  const download = 'member/classwork-file?assignmentId=essay&kind=submission&fileId=f1';
  assert.ok((await call(download, { cookie: teacher })).bytes.equals(file));
  assert.equal((await call('member/class-submissions?assignmentId=quiz', { cookie: teacher })).data.submissions[0].submission.authorEmail, 'student@st.ueh.edu.vn');
  assert.equal((await call(download, { cookie: classmate })).status, 404);
  assert.equal((await call('member/class-submissions?assignmentId=quiz', { cookie: student })).status, 403);
  assert.equal((await call('member/class-submissions?assignmentId=quiz', { cookie: other })).status, 404);
});

test('a SCORM link opens only its own package and is not a session', async () => {
  const teacher = await signIn('scorm', 'scorm@ueh.edu.vn');
  await call('member/courses', { cookie: teacher, json: { courses: [{ id: 'sc', name: 'IB', code: 'IBS201' }] } });
  const zip = fflate.zipSync({
    'imsmanifest.xml': fflate.strToU8('<manifest><resource href="index.html"/></manifest>'),
    'index.html': fflate.strToU8('<head></head>'), 'app.js': fflate.strToU8('ok')
  });
  for (const id of ['one', 'two']) {
    await call('member/materials', { cookie: teacher, json: { id, courseId: 'sc', title: id, kind: 'scorm', viewOnly: false } });
    assert.equal((await call('member/material-file?materialId=' + id, { cookie: teacher, body: zip })).status, 200);
  }
  const { launch } = (await call('member/material-file?materialId=one&launch=1', { cookie: teacher })).data;
  const asset = launch.replace('/api/', '').replace('index.html', 'app.js');
  assert.equal((await call(asset)).bytes.toString(), 'ok');
  assert.equal((await call(asset.replace('/one/', '/two/'))).status, 401);
  assert.equal((await call('member/bootstrap', { cookie: 'mylms_session=' + launch.split('/')[3] })).status, 401);
});

test('a class with approval on admits students only after the owner approves', async () => {
  const teacher = await signIn('owner', 'owner@ueh.edu.vn'), other = await signIn('rival', 'rival@ueh.edu.vn');
  const an = await signIn('an', 'an@st.ueh.edu.vn'), binh = await signIn('binh', 'binh@st.ueh.edu.vn');
  const publish = approval => call('member/courses', { cookie: teacher, json: { courses: [{ id: 'ap', name: 'IB', code: 'IBS', approval }] } });
  const open = cookie => call('member/class-assignments?courseId=ap', { cookie });
  const decide = (cookie, userIds, approve) => call('member/join-requests', { cookie, json: { courseId: 'ap', userIds, approve } });
  await publish(true);

  for (const cookie of [an, binh, an]) assert.equal((await call('member/enroll', { cookie, json: { courseId: 'ap' } })).data.pending, true);
  assert.equal((await open(an)).status, 403);
  assert.deepEqual((await call('member/bootstrap', { cookie: an })).data.pendingCourseIds, ['ap']);
  assert.equal((await call('member/bootstrap', { cookie: teacher })).data.courses.find(c => c.id === 'ap').joinRequests, 2);

  for (const cookie of [an, other]) {
    assert.equal((await decide(cookie, ['an'], true)).status, 403);
    assert.equal((await call('member/join-requests?courseId=ap', { cookie })).status, 403);
  }
  assert.deepEqual((await call('member/join-requests?courseId=ap', { cookie: teacher })).data.requests.map(r => r.id), ['an', 'binh']);
  assert.equal((await decide(teacher, ['an', 'stranger'], true)).data.handled, 1);
  assert.equal((await decide(teacher, ['binh', 'an'], false)).data.handled, 1);
  assert.equal((await open(an)).status, 200);
  assert.equal((await open(binh)).status, 403);
  assert.equal((await call('member/join-requests?courseId=ap', { cookie: teacher })).data.requests.length, 0);
  assert.equal((await call('member/enroll', { cookie: an, json: { courseId: 'ap' } })).data.enrolled, true);

  assert.equal((await call('member/remove-member', { cookie: other, json: { courseId: 'ap', email: 'an@st.ueh.edu.vn' } })).status, 403);
  assert.equal((await call('member/remove-member', { cookie: teacher, json: { courseId: 'ap', email: 'an@st.ueh.edu.vn' } })).status, 200);
  await call('member/bootstrap', { cookie: an });
  assert.equal((await open(an)).status, 403);

  await call('member/enroll', { cookie: binh, json: { courseId: 'ap' } });
  await publish(false);
  assert.equal((await call('member/enroll', { cookie: binh, json: { courseId: 'ap' } })).data.enrolled, true);
  assert.equal((await call('member/delete-course', { cookie: teacher, json: { courseId: 'ap', confirmCode: 'IBS' } })).data.deleted, true);
});

test('questions stay secret until opening time, and a one-time submission is final', async () => {
  const teacher = await signIn('examiner', 'examiner@ueh.edu.vn'), student = await signIn('chi', 'chi@st.ueh.edu.vn');
  await call('member/courses', { cookie: teacher, json: { courses: [{ id: 'ex', name: 'Exam', code: 'EX' }] } });
  await call('member/enroll', { cookie: student, json: { courseId: 'ex' } });
  const vietnamTime = minutes => new Date(Date.now() + (7 * 60 + minutes) * 6e4).toISOString().slice(0, 16);
  const save = extra => call('member/class-assignments', { cookie: teacher, json: { courseId: 'ex', assignments: [
    { id: 'final', title: 'Final', kind: 'mcq', status: 'published', body: 'secret case', singleSubmission: true, questions: [{ text: 'secret question', options: ['a', 'b'], correct: 1 }], ...extra },
    { id: 'report', title: 'Report', kind: 'essay', status: 'published', singleSubmission: true, questions: ['Write'] }
  ] } });
  const submit = answer => call('member/submit-assignment', { cookie: student, json: { assignmentId: 'final', answers: [answer] } });

  assert.equal((await save({ openAt: vietnamTime(60), deadline: vietnamTime(30) })).status, 400);
  assert.equal((await save({ openAt: vietnamTime(60) })).status, 200);
  const early = await Promise.all(['class-assignments?courseId=ex', 'class-assignment?assignmentId=final', 'search?q=secret'].map(path => call('member/' + path, { cookie: student })));
  for (const { bytes } of early) assert.equal(bytes.includes('secret'), false);
  assert.equal(early[0].data.assignments.find(a => a.id === 'final').title, 'Final');
  assert.equal((await submit('1')).status, 403);

  await save({ openAt: vietnamTime(-5) });
  assert.equal((await call('member/class-assignment?assignmentId=final', { cookie: student })).data.assignment.questions[0].text, 'secret question');
  const attempts = await Promise.all([submit('0'), submit('0')]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  assert.equal((await submit('1')).status, 409);
  assert.equal((await call('member/class-submissions?assignmentId=final', { cookie: teacher })).data.submissions[0].submission.score, 0);

  const upload = id => call(`member/classwork-file?assignmentId=${id}&kind=submission&fileId=f`, { cookie: student, body: 'work' });
  const { serverKey } = (await upload('report')).data;
  await call('member/submit-assignment', { cookie: student, json: { assignmentId: 'report', answers: ['x'], files: [{ id: 'f', name: 'a.txt', serverKey }] } });
  assert.equal((await upload('report')).status, 409);
  await save({ singleSubmission: false, deadline: vietnamTime(-1) });
  assert.equal((await upload('final')).status, 400);
});

test('an exam that requires Safe Exam Browser opens only there, and only that exam', async () => {
  const teacher = await signIn('proctor', 'proctor@ueh.edu.vn'), student = await signIn('dung', 'dung@st.ueh.edu.vn');
  await call('member/courses', { cookie: teacher, json: { courses: [{ id: 'seb', name: 'SEB', code: 'SEB' }] } });
  await call('member/enroll', { cookie: student, json: { courseId: 'seb' } });
  const vietnamTime = minutes => new Date(Date.now() + (7 * 60 + minutes) * 6e4).toISOString().slice(0, 16);
  const save = extra => call('member/class-assignments', { cookie: teacher, json: { courseId: 'seb', assignments: [
    { id: 'locked', title: 'Locked', kind: 'mcq', status: 'published', requireSeb: true, sebQuitPassword: 'leave-now', deadline: vietnamTime(60), questions: [{ text: 'secret question', options: ['a', 'b'], correct: 1 }], ...extra },
    { id: 'homework', title: 'Homework', kind: 'essay', status: 'published', questions: ['Write'] }
  ] } });
  const submit = options => call('member/submit-assignment', { json: { assignmentId: 'locked', answers: ['1'] }, ...options });
  const read = (id, options) => call('member/class-assignment?assignmentId=' + id, options);

  assert.equal((await save({ deadline: '' })).status, 400);
  assert.equal((await save({ sebQuitPassword: ' ' })).status, 400);
  assert.equal((await save({ kind: 'essay', format: 'file', questions: ['Upload'] })).status, 400);
  assert.equal((await save()).status, 200);

  // The usual browser shows neither the questions nor the quit password, and cannot submit.
  const list = await call('member/class-assignments?courseId=seb', { cookie: student });
  assert.equal(list.data.assignments.find(a => a.id === 'locked').requireSeb, true);
  for (const { bytes } of [list, await call('member/search?q=secret', { cookie: student })]) assert.doesNotMatch(bytes.toString(), /secret|leave-now/);
  assert.equal((await read('locked', { cookie: student })).status, 403);
  assert.equal((await submit({ cookie: student })).status, 403);

  assert.equal((await call('member/seb-launch', { cookie: teacher, json: { assignmentId: 'locked' } })).status, 400);
  assert.equal((await call('member/seb-launch', { cookie: student, json: { assignmentId: 'homework' } })).status, 400);
  const { data: { file, link } } = await call('member/seb-launch', { cookie: student, json: { assignmentId: 'locked' } });
  assert.equal(link, file.replace('https://', 'sebs://'));
  const examFile = (await call(file.slice((origin + '/api/').length))).bytes.toString();
  assert.doesNotMatch(examFile, /leave-now/);
  const setting = name => examFile.match(new RegExp(`<key>${name}</key><string>([^<]*)`))[1];

  // Safe Exam Browser: read the file, compute its Config Key, open the start page.
  const settings = Object.fromEntries([...examFile.matchAll(/<key>(\w+)<\/key><(?:(true|false)\/|(?:string|integer)>([^<]*))/g)]
    .map(([, key, flag, text]) => [key, flag ? flag === 'true' : key === 'sebConfigPurpose' ? Number(text) : text]));
  const sorted = Object.fromEntries(Object.entries(settings).sort(([a], [b]) => a.localeCompare(b)));
  const sha256 = text => createHash('sha256').update(text).digest('hex'), configKey = sha256(JSON.stringify(sorted));
  const token = setting('startURL').split('#seb=')[1];
  const page = { 'x-mylms-seb': sha256(origin + '/' + configKey) };
  const refused = await call('seb/enter', { json: { token } }); // the exam link opened in another browser
  assert.equal(refused.status, 403);
  assert.equal(refused.cookie, null);
  const entered = await call('seb/enter', { json: { token }, headers: page }), exam = entered.cookie.split(';')[0];
  assert.deepEqual((await call('auth/session', { cookie: exam })).data.user.exam, { id: 'locked', classId: 'seb' });

  assert.equal((await read('locked', { cookie: exam })).status, 403); // the exam session copied to another browser
  assert.equal((await read('locked', { cookie: exam, headers: { 'x-mylms-seb': sha256(origin + '/') } })).status, 403);
  assert.equal((await read('locked', { cookie: student, headers: page })).status, 403);
  const opened = await read('locked', { cookie: exam, headers: page });
  assert.equal(opened.data.assignment.questions[0].text, 'secret question');
  assert.doesNotMatch(opened.bytes.toString(), /leave-now/);
  const address = origin + '/api/member/class-assignment?assignmentId=locked';
  assert.equal((await read('locked', { cookie: exam, headers: { 'x-safeexambrowser-configkeyhash': sha256(address + configKey) } })).status, 200);

  // Nothing but the exam is available there.
  assert.equal((await read('homework', { cookie: exam, headers: page })).status, 403);
  assert.equal((await call('member/materials?courseId=seb', { cookie: exam, headers: page })).status, 403);
  assert.deepEqual((await call('member/class-assignments?courseId=seb', { cookie: exam, headers: page })).data.assignments.map(a => a.id), ['locked']);
  assert.equal((await submit({ cookie: exam, headers: page })).status, 200);
  assert.equal((await call('member/class-submissions?assignmentId=locked', { cookie: teacher })).data.submissions[0].submission.score, 10);

  // A session is not an exam link, an exam link is not a session, and the exam opens normally after its due date.
  assert.equal((await call('seb/enter', { json: { token: student.split('=')[1] } })).status, 401);
  assert.equal((await call('member/bootstrap', { cookie: 'mylms_session=' + token })).status, 401);
  await save({ deadline: vietnamTime(-1) });
  assert.equal((await read('locked', { cookie: student })).status, 200);
  assert.equal((await call('member/seb-launch', { cookie: student, json: { assignmentId: 'locked' } })).status, 400);
});
