import { test, before } from 'node:test';
import assert from 'node:assert/strict';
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
