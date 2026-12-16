// 로그인 세션 (쿠키) — 다른 기능의 routes.js 에서도 이렇게 씁니다:
//   const { requireLogin, getUser } = require('../auth/lib/session');
//   router.get('/mine', requireLogin, (req, res) => res.json({ me: req.user }));
//   req.user = { id, nickname, email, kakao: true/false }
const crypto = require('crypto');
const { ensureAuthSchema } = require('./db');

const COOKIE = 'wm_session';
const DAYS = 30;

const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isHttps(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function setCookie(req, res, name, value, maxAgeSec) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (isHttps(req)) parts.push('Secure');
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [].concat(prev || [], parts.join('; ')));
}

async function createSession(req, res, userId) {
  const db = req.app.locals.db;
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(
    `insert into auth_sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '${DAYS} days')`,
    [sha256(token), userId]
  );
  await db.query('update users set last_login_at = now() where id = $1', [userId]);
  setCookie(req, res, COOKIE, token, DAYS * 86400);
  req._wmUser = await userById(db, userId); // 같은 요청 안에서 바로 getUser() 가능
}

async function destroySession(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token && req.app.locals.db) await req.app.locals.db.query('delete from auth_sessions where token_hash = $1', [sha256(token)]);
  setCookie(req, res, COOKIE, '', 0);
}

const USER_COLS = 'u.id, u.nickname, u.email, u.kakao_id, u.invite_code, u.created_at';
const toUser = u => u && { id: Number(u.id), nickname: u.nickname, email: u.email, kakao: !!u.kakao_id, inviteCode: u.invite_code, createdAt: u.created_at };

// 회원 ID 로 조회
async function userById(db, id) {
  const { rows } = await db.query(`select ${USER_COLS} from users u where u.id = $1`, [id]);
  return toUser(rows[0]) || null;
}

// 로그인한 사용자 (없으면 null)
async function getUser(req) {
  if (req._wmUser !== undefined) return req._wmUser;
  const db = req.app.locals.db;
  const token = parseCookies(req)[COOKIE];
  req._wmUser = null;
  if (!db || !token) return null;
  await ensureAuthSchema(db);
  const { rows } = await db.query(
    `select ${USER_COLS} from auth_sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)]
  );
  req._wmUser = toUser(rows[0]) || null;
  return req._wmUser;
}

// 로그인 + 닉네임까지 마친 사용자만 통과 (아니면 401)
async function requireLogin(req, res, next) {
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'login_required', message: '로그인이 필요해요.' });
    if (!user.nickname) return res.status(403).json({ error: 'nickname_required', message: '닉네임을 먼저 정해 주세요.' });
    req.user = user;
    next();
  } catch (e) { next(e); }
}

module.exports = { getUser, userById, requireLogin, createSession, destroySession, parseCookies, setCookie, sha256 };
