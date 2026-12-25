import { createHash } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { memberResponse } from './members.js';
import { handleResources } from './resources.js';
import { handleClasswork } from './classwork.js';
import { handleExtendedMember } from './rosters.js';
import { provesSeb, sebExam } from './seb.js';

const cookieName = 'mylms_session', sessionHours = 12;
const maxPart = 4 * 1024 * 1024, maxParts = 5;
const examPaths = new Set(['bootstrap', 'class-assignments', 'class-assignment', 'classwork-file', 'submit-assignment', 'upload-part'].map(path => '/api/member/' + path));

export function roleFor(email) {
  if (/^[^\s@]+@st\.ueh\.edu\.vn$/.test(email)) return 'student';
  if (/^[^\s@]+@ueh\.edu\.vn$/.test(email)) return 'instructor';
  return null;
}

// googleKeys: key set that verifies Google ID tokens. secret: any long private string; it signs the session cookie.
export function createApp({ storage, googleKeys, clientId, secret }) {
  const sessionKey = createHash('sha256').update('mylms-session:' + secret).digest();
  const cookie = (value, maxAge) => `${cookieName}=${value}; Path=/api; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

  // purpose keeps a SCORM or exam link from working as a session, or for another package.
  const createToken = (user, purpose, lifetime = sessionHours + 'h') => new SignJWT(user).setProtectedHeader({ alg: 'HS256' })
    .setAudience(purpose).setExpirationTime(lifetime).sign(sessionKey);
  async function readToken(token, purpose) {
    try {
      const { payload: { aud, exp, ...user } } = await jwtVerify(token, sessionKey, { algorithms: ['HS256'], audience: purpose });
      return user;
    } catch { return null; }
  }
  const currentUser = request => readToken(request.headers.get('cookie')?.match(/(?:^|;\s*)mylms_session=([^;]+)/)?.[1], 'session');

  async function signIn(request) {
    let claims;
    try {
      const { credential } = await request.json();
      claims = (await jwtVerify(credential, googleKeys, {
        algorithms: ['RS256'], audience: clientId, issuer: ['https://accounts.google.com', 'accounts.google.com']
      })).payload;
    } catch { return memberResponse({ error: 'Google could not verify this account. Please try again.' }, 401); }
    const email = String(claims.email || '').toLowerCase(), role = claims.email_verified === true && roleFor(email);
    if (!role) return memberResponse({ error: 'Use your UEH account (@ueh.edu.vn or @st.ueh.edu.vn).' }, 403);
    const user = { sub: claims.sub, email, name: claims.name || email, role };
    const response = memberResponse({ user });
    response.headers.set('Set-Cookie', cookie(await createToken(user, 'session'), sessionHours * 3600));
    return response;
  }

  // Vercel rejects request bodies over 4.5 MB, so the browser sends larger files in parts (public/upload.js).
  const uploadPrefix = (user, id) => 'uploads/' + encodeURIComponent(user.sub) + '/' + id + '/';
  const validUpload = id => /^[0-9a-f-]{36}$/.test(id || '');

  async function savePart(request, user, params) {
    const part = Number(params.get('part')), data = await request.arrayBuffer();
    if (!validUpload(params.get('id')) || !Number.isInteger(part) || part < 0 || part >= maxParts || !data.byteLength || data.byteLength > maxPart) {
      return memberResponse({ error: 'Files must be 20 MB or smaller.' }, 413);
    }
    if (part === 0) {
      await storage.DB.prepare("DELETE FROM stored_files WHERE key>='uploads/' AND key<'uploads0' AND created_at<?")
        .bind(new Date(Date.now() - 864e5).toISOString()).run();
    }
    await storage.BUCKET.put(uploadPrefix(user, params.get('id')) + part, data);
    return memberResponse({ saved: true });
  }

  async function joinParts(request, user, id) {
    const count = Number(request.headers.get('x-upload-parts'));
    if (!validUpload(id) || !Number.isInteger(count) || count < 1 || count > maxParts) throw Error('Invalid upload.');
    const parts = [];
    for (let part = 0; part < count; part++) {
      const object = await storage.BUCKET.get(uploadPrefix(user, id) + part);
      if (!object) throw Error('Missing upload part.');
      parts.push(await new Response(object.body).arrayBuffer());
    }
    return new Request(request.url, { method: 'POST', headers: request.headers, body: new Blob(parts) });
  }

  // SCORM pages run in a sandboxed frame that sends no cookies, so their links carry a signed token instead.
  async function launchScorm(request, user) {
    const response = await member(request, user);
    if (!response.ok) return response;
    const path = (await response.json()).launch.slice('/api/member/scorm/'.length);
    return memberResponse({ launch: '/api/scorm/' + await createToken(user, 'scorm:' + path.split('/')[0]) + '/' + path });
  }
  async function scormFile(url) {
    const [token, materialId, ...file] = url.pathname.slice('/api/scorm/'.length).split('/');
    const user = await readToken(token, 'scorm:' + materialId);
    if (!user) return memberResponse({ error: 'Reopen this package from MyLMS.' }, 401);
    return member(new Request(url.origin + '/api/member/scorm/' + [materialId, ...file].join('/') + url.search), user);
  }

  // The student starts an exam in their usual browser. SEB then gets a file whose start page signs them in for that exam only.
  async function launchExam(request, user) {
    const response = await member(request, user);
    if (!response.ok) return response;
    const { exam, quit } = await response.json(), { origin } = new URL(request.headers.get('origin'));
    const file = origin + '/api/seb/exam/' + await createToken({ ...user, exam, quit, origin }, 'exam', '15m');
    return memberResponse({ file, link: file.replace(/^http/, 'seb') });
  }
  async function examFile(token) {
    const claims = await readToken(token, 'exam');
    if (!claims) return memberResponse({ error: 'This exam link has expired. Start the exam again from MyLMS.' }, 410);
    return new Response(sebExam(claims, token).file, { headers: {
      'Content-Type': 'application/seb', 'Content-Disposition': 'attachment; filename="MyLMS-exam.seb"', 'Cache-Control': 'no-store'
    } });
  }
  async function enterExam(request) {
    const { token } = await request.json(), claims = await readToken(token, 'exam');
    if (!claims) return memberResponse({ error: 'This exam link has expired. Close Safe Exam Browser and start the exam again from MyLMS.' }, 401);
    const { quit, ...user } = claims, session = { ...user, configKey: sebExam(claims, token).configKey };
    if (!provesSeb(request, session)) return memberResponse({ error: 'Open this exam in Safe Exam Browser.' }, 403);
    const response = memberResponse({ entered: true });
    response.headers.set('Set-Cookie', cookie(await createToken(session, 'session'), sessionHours * 3600));
    return response;
  }

  async function member(request, user) {
    return await handleResources(request, storage, user)
      || await handleClasswork(request, storage, user)
      || await handleExtendedMember(request, storage, user);
  }

  async function route(request) {
    const { pathname, searchParams } = new URL(request.url);
    if (!['GET', 'HEAD'].includes(request.method)) {
      const origin = request.headers.get('origin');
      if (!URL.canParse(origin) || new URL(origin).host !== request.headers.get('host')) return memberResponse({ error: 'Request blocked.' }, 403);
    }
    if (pathname === '/api/auth/session') {
      const { configKey, origin, ...user } = await currentUser(request) || {};
      return memberResponse({ user: user.sub ? user : null, clientId });
    }
    if (pathname === '/api/auth/google' && request.method === 'POST') return signIn(request);
    if (pathname === '/api/auth/signout' && request.method === 'POST') {
      const response = memberResponse({ signedOut: true });
      response.headers.set('Set-Cookie', cookie('', 0));
      return response;
    }
    if (pathname === '/api/seb/enter' && request.method === 'POST') return enterExam(request);
    if (pathname.startsWith('/api/seb/exam/')) return examFile(pathname.slice('/api/seb/exam/'.length));
    if (pathname === '/api/seb/quit') return new Response('You can close this window.');
    if (pathname.startsWith('/api/scorm/') && request.method === 'GET') return scormFile(new URL(request.url));
    if (!pathname.startsWith('/api/member/')) return memberResponse({ error: 'Not found.' }, 404);
    const user = await currentUser(request);
    if (!user) return memberResponse({ error: 'Please sign in.' }, 401);
    if (user.exam && !examPaths.has(pathname)) return memberResponse({ error: 'This is not available during an exam.' }, 403);
    if (user.exam && !provesSeb(request, user)) return memberResponse({ error: 'Open this exam in Safe Exam Browser.' }, 403);
    if (pathname === '/api/member/seb-launch' && request.method === 'POST') return launchExam(request, user);
    if (pathname === '/api/member/upload-part' && request.method === 'POST') return savePart(request, user, searchParams);
    if (pathname === '/api/member/material-file' && searchParams.get('launch') === '1') return launchScorm(request, user);
    const uploadId = request.headers.get('x-upload-id');
    if (!uploadId || request.method !== 'POST') return member(request, user);
    const response = await member(await joinParts(request, user, uploadId), user);
    const { objects } = await storage.BUCKET.list({ prefix: uploadPrefix(user, uploadId) });
    await storage.BUCKET.delete(objects.map(object => object.key));
    return response;
  }

  return async request => {
    try { return await route(request); } catch (error) {
      console.error(error);
      return memberResponse({ error: 'MyLMS could not complete this operation. Please try again.' }, 500);
    }
  };
}
