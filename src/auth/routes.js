// 회원 기능 API — https://주소/api/auth/...  (담당: 김정우)
// 아톤 사내 계정(@atoncorp.com 인증번호) · 카카오 로그인, 닉네임, 초대 링크, 회원탈퇴
const express = require('express');
const crypto = require('crypto');
const { ensureAuthSchema } = require('./lib/db');
const { getUser, userById, createSession, destroySession, parseCookies, setCookie, sha256 } = require('./lib/session');
const { sendLoginCode, mailProvider } = require('./lib/mailer');
const kakao = require('./lib/kakao');
const { validateNickname, randomNickname } = require('./lib/nickname');

const router = express.Router();

const CODE_TTL_MIN = 10;      // 인증번호 유효시간
const CODE_MAX_TRIES = 5;     // 인증번호 입력 허용 횟수
const RESEND_SEC = 60;        // 같은 이메일 재발송 대기
const emailDomains = () => (process.env.AUTH_EMAIL_DOMAINS || 'atoncorp.com').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const devShowCode = () => mailProvider() === 'console' && process.env.AUTH_DEV_SHOW_CODE === '1';

class HttpError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const wrap = fn => async (req, res, next) => {
  try {
    await ensureAuthSchema(req.app.locals.db);
    await fn(req, res, next);
  } catch (e) { next(e); }
};
const safeNext = n => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/auth/');

// IP 당 인증번호 요청 제한 (10분 10회, 서버 메모리)
const ipHits = new Map();
function limitIp(req) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip;
  const now = Date.now();
  const hits = (ipHits.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  if (hits.length >= 10) throw new HttpError(429, 'too_many', '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
  hits.push(now); ipHits.set(ip, hits);
}

async function findInviter(db, code) {
  if (!code) return null;
  const { rows } = await db.query('select id from users where invite_code = $1', [String(code)]);
  return rows[0]?.id || null;
}

async function createUser(db, { email = null, kakaoId = null, invite }) {
  const invitedBy = await findInviter(db, invite);
  for (let i = 0; i < 5; i++) {
    const code = crypto.randomBytes(6).toString('base64url');
    try {
      const { rows } = await db.query(
        'insert into users (email, kakao_id, invite_code, invited_by) values ($1, $2, $3, $4) returning id',
        [email, kakaoId, code, invitedBy]
      );
      return rows[0].id;
    } catch (e) {
      if (e.code === '23505' && /invite_code/.test(e.constraint || '')) continue;
      throw e;
    }
  }
  throw new Error('초대 코드 생성 실패');
}

const publicUser = u => u && { id: u.id, nickname: u.nickname, loginMethod: u.kakao ? 'kakao' : 'aton', email: u.email, inviteCode: u.inviteCode, createdAt: u.createdAt };

/* ---------- 설정 (화면에서 사용) ---------- */
router.get('/config', (req, res) => {
  res.json({
    emailDomains: emailDomains(),
    kakaoLogin: kakao.enabled(),
    kakaoJsKey: process.env.KAKAO_JS_KEY || null,
    mailProvider: mailProvider(),
    devShowCode: devShowCode(),
  });
});

/* ---------- 내 정보 ---------- */
router.get('/me', wrap(async (req, res) => {
  const user = await getUser(req);
  res.json({ user: publicUser(user), needsNickname: !!user && !user.nickname });
}));

/* ---------- 아톤 사내 계정: 인증번호 ---------- */
router.post('/email/send', wrap(async (req, res) => {
  const db = req.app.locals.db;
  const email = String(req.body?.email || '').trim().toLowerCase();
  const domain = email.split('@')[1];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'bad_email', '이메일 형식을 확인해 주세요.');
  if (!emailDomains().includes(domain)) throw new HttpError(400, 'not_aton', `@${emailDomains().join(', @')} 메일만 가입할 수 있어요.`);

  const prev = await db.query('select extract(epoch from now() - sent_at) as ago from auth_email_codes where email = $1', [email]);
  if (prev.rows[0] && prev.rows[0].ago < RESEND_SEC) {
    throw new HttpError(429, 'wait', `${Math.ceil(RESEND_SEC - prev.rows[0].ago)}초 뒤에 다시 받을 수 있어요.`);
  }
  limitIp(req);

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await db.query(
    `insert into auth_email_codes (email, code_hash, expires_at, attempts, sent_at)
     values ($1, $2, now() + interval '${CODE_TTL_MIN} minutes', 0, now())
     on conflict (email) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = now()`,
    [email, sha256(email + ':' + code)]
  );
  await sendLoginCode(email, code);
  res.json({ ok: true, ttlMinutes: CODE_TTL_MIN, ...(devShowCode() ? { devCode: code } : {}) });
}));

router.post('/email/verify', wrap(async (req, res) => {
  const db = req.app.locals.db;
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').trim();
  const { rows } = await db.query('select code_hash, attempts, expires_at < now() as expired from auth_email_codes where email = $1', [email]);
  const row = rows[0];
  if (!row) throw new HttpError(400, 'no_code', '인증번호를 먼저 받아 주세요.');
  if (row.expired) throw new HttpError(400, 'expired', '인증번호가 만료됐어요. 다시 받아 주세요.');
  if (row.attempts >= CODE_MAX_TRIES) throw new HttpError(400, 'locked', '입력 횟수를 넘었어요. 인증번호를 다시 받아 주세요.');

  const ok = /^\d{6}$/.test(code) && crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha256(email + ':' + code)));
  if (!ok) {
    await db.query('update auth_email_codes set attempts = attempts + 1 where email = $1', [email]);
    const left = CODE_MAX_TRIES - row.attempts - 1;
    throw new HttpError(400, 'wrong_code', left > 0 ? `인증번호가 맞지 않아요. (${left}번 남음)` : '입력 횟수를 넘었어요. 인증번호를 다시 받아 주세요.');
  }
  await db.query('delete from auth_email_codes where email = $1', [email]);

  const found = await db.query('select id from users where email = $1', [email]);
  const userId = found.rows[0]?.id || await createUser(db, { email, invite: req.body?.invite });
  await createSession(req, res, userId);
  const user = await getUser(req);
  res.json({ user: publicUser(user), needsNickname: !user.nickname, isNew: !found.rows[0] });
}));

/* ---------- 카카오 로그인 ---------- */
router.get('/kakao/login', (req, res) => {
  if (!kakao.enabled()) return res.redirect('/auth/?error=kakao_off');
  const state = crypto.randomBytes(16).toString('base64url');
  setCookie(req, res, 'wm_oauth', JSON.stringify({ state, next: safeNext(req.query.next), invite: req.query.invite || null }), 600);
  res.redirect(kakao.authorizeUrl(req, state));
});

router.get('/kakao/callback', wrap(async (req, res) => {
  let saved = {};
  try { saved = JSON.parse(parseCookies(req).wm_oauth || '{}'); } catch {}
  setCookie(req, res, 'wm_oauth', '', 0);
  if (req.query.error) return res.redirect('/auth/?error=kakao_cancel');
  if (!req.query.code || !saved.state || saved.state !== req.query.state) return res.redirect('/auth/?error=kakao_state');

  const db = req.app.locals.db;
  const token = await kakao.exchangeCode(req, String(req.query.code));
  const kakaoId = await kakao.fetchKakaoUserId(token);
  const found = await db.query('select id, nickname from users where kakao_id = $1', [kakaoId]);
  const userId = found.rows[0]?.id || await createUser(db, { kakaoId, invite: saved.invite });
  await createSession(req, res, userId);
  const needsNickname = !found.rows[0]?.nickname;
  res.redirect(needsNickname ? `/auth/?step=nickname&next=${encodeURIComponent(saved.next || '/auth/')}` : (saved.next || '/auth/'));
}));

/* ---------- 닉네임 ---------- */
async function isAvailable(db, nick, myId) {
  const { rows } = await db.query('select 1 from users where lower(nickname) = lower($1) and id <> $2', [nick, myId || 0]);
  return rows.length === 0;
}

router.get('/nickname/check', wrap(async (req, res) => {
  const user = await getUser(req);
  const r = validateNickname(req.query.nickname);
  if (!r.ok) return res.json({ ok: false, message: r.msg });
  const available = await isAvailable(req.app.locals.db, r.nick, user?.id);
  res.json({ ok: available, message: available ? '사용할 수 있는 닉네임이에요!' : '이미 사용 중인 닉네임이에요.' });
}));

router.get('/nickname/random', wrap(async (req, res) => {
  const user = await getUser(req);
  for (let i = 0; i < 8; i++) {
    const n = randomNickname(i >= 2);
    if (await isAvailable(req.app.locals.db, n, user?.id)) return res.json({ nickname: n });
  }
  res.json({ nickname: randomNickname(true) });
}));

router.post('/nickname', wrap(async (req, res) => {
  const user = await getUser(req);
  if (!user) throw new HttpError(401, 'login_required', '로그인이 필요해요.');
  const r = validateNickname(req.body?.nickname);
  if (!r.ok) throw new HttpError(400, 'bad_nickname', r.msg);
  try {
    await req.app.locals.db.query('update users set nickname = $1 where id = $2', [r.nick, user.id]);
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'nick_taken', '이미 사용 중인 닉네임이에요.');
    throw e;
  }
  res.json({ user: publicUser(await userById(req.app.locals.db, user.id)) });
}));

/* ---------- 초대 링크 ---------- */
// 초대 링크(/auth/?invite=코드)를 연 사람에게 '누가 초대했는지' 보여주기 (닉네임만 공개)
router.get('/invite/:code', wrap(async (req, res) => {
  const { rows } = await req.app.locals.db.query('select nickname from users where invite_code = $1 and nickname is not null', [req.params.code]);
  if (!rows[0]) return res.status(404).json({ error: 'not_found', message: '초대 링크가 올바르지 않아요.' });
  res.json({ nickname: rows[0].nickname });
}));

// 내가 초대해서 가입한 친구 수
router.get('/invite-stats', wrap(async (req, res) => {
  const user = await getUser(req);
  if (!user) throw new HttpError(401, 'login_required', '로그인이 필요해요.');
  const { rows } = await req.app.locals.db.query('select count(*)::int as n from users where invited_by = $1', [user.id]);
  res.json({ joined: rows[0].n });
}));

/* ---------- 로그아웃 · 회원탈퇴 ---------- */
router.post('/logout', wrap(async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
}));

router.delete('/me', wrap(async (req, res) => {
  const user = await getUser(req);
  if (!user) throw new HttpError(401, 'login_required', '로그인이 필요해요.');
  const confirm = String(req.body?.confirm || '').trim();
  const expected = user.nickname || '탈퇴';
  if (confirm !== expected) throw new HttpError(400, 'confirm_mismatch', '확인 문구가 맞지 않아요.');

  const db = req.app.locals.db;
  const { rows } = await db.query('select kakao_id from users where id = $1', [user.id]);
  await db.query('delete from users where id = $1', [user.id]); // 세션은 cascade 로 함께 삭제
  if (user.email) await db.query('delete from auth_email_codes where email = $1', [user.email]);
  const unlinked = await kakao.unlink(rows[0]?.kakao_id).catch(() => false);
  setCookie(req, res, 'wm_session', '', 0);
  res.json({ ok: true, kakaoUnlinked: unlinked });
}));

/* ---------- 오류 응답 ---------- */
router.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('[auth]', err);
  if (req.path.startsWith('/kakao/')) return res.redirect('/auth/?error=kakao_fail');
  res.status(status).json({ error: err.code || 'server_error', message: status >= 500 && !err.code ? '문제가 생겼어요. 잠시 후 다시 시도해 주세요.' : err.message });
});

module.exports = router;
