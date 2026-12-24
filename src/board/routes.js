// 공지사항 API — https://주소/api/board/...  (담당: 권기석)
//   읽기: 로그인한 회원 / 등록·수정·삭제·이미지 올리기: 관리자만
//   관리자 = Railway Variables 의 BOARD_ADMIN_EMAILS 에 적은 아톤 메일 (쉼표로 여러 명)
//   ※ 저장소가 공개 상태이므로 관리자 메일을 코드에 적지 마세요.
const express = require('express');
const crypto = require('crypto');
const { ensureAuthSchema } = require('../auth/lib/db');
const { requireLogin } = require('../auth/lib/session');

const router = express.Router();

const CATEGORIES = ['일반', '모임', '긴급'];
const MAX_IMAGES = 10;

// 이미지는 DB에 저장 (Railway 서버의 디스크는 재배포하면 지워짐)
const SCHEMA = `
create table if not exists board_notices (
  id         text primary key,
  author_id  bigint references users(id) on delete set null,
  category   text not null,
  title      text not null,
  body       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create table if not exists board_images (
  id         text primary key,
  notice_id  text references board_notices(id) on delete cascade,  -- 등록 전에는 비어 있음
  position   int not null default 0,
  type       text not null,
  data       bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists board_images_notice on board_images (notice_id);
`;
let ready = null;
async function ensureSchema(db) {
  await ensureAuthSchema(db);
  if (!ready) ready = db.query(SCHEMA).catch(e => { ready = null; throw e; });
  return ready;
}

class HttpError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const wrap = fn => async (req, res, next) => { try { await ensureSchema(req.app.locals.db); await fn(req, res, next); } catch (e) { next(e); } };
const newId = () => crypto.randomBytes(9).toString('hex');

const adminEmails = () => (process.env.BOARD_ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const isAdmin = user => !!user.email && adminEmails().includes(user.email.toLowerCase());
const requireAdmin = (req, res, next) => next(isAdmin(req.user) ? undefined : new HttpError(403, 'admin_only', '관리자만 할 수 있어요.'));

const member = [wrap(requireLogin)];
const admin = [...member, requireAdmin];

function readNotice(body) {
  const title = String(body?.title ?? '').trim().slice(0, 100);
  const text = String(body?.body ?? '').trim().slice(0, 10000);
  const images = [...new Set((Array.isArray(body?.images) ? body.images : []).filter(i => typeof i === 'string'))];
  if (!title) throw new HttpError(400, 'title_required', '제목을 입력해 주세요.');
  if (!text && !images.length) throw new HttpError(400, 'body_required', '내용을 쓰거나 이미지를 첨부해 주세요.');
  if (images.length > MAX_IMAGES) throw new HttpError(400, 'too_many_images', `이미지는 ${MAX_IMAGES}장까지 첨부할 수 있어요.`);
  return { title, text, images, category: CATEGORIES.includes(body?.category) ? body.category : CATEGORIES[0] };
}

async function transaction(db, fn) {
  const c = await db.connect();
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback').catch(() => {}); throw e; }
  finally { c.release(); }
}

// 공지에 남긴 이미지만 연결하고, 뺀 이미지는 삭제
async function saveImages(c, noticeId, images) {
  await c.query('delete from board_images where notice_id = $1 and id <> all($2::text[])', [noticeId, images]);
  const { rowCount } = await c.query(
    `update board_images b set notice_id = $1, position = x.n
       from unnest($2::text[]) with ordinality as x(id, n)
      where b.id = x.id and (b.notice_id is null or b.notice_id = $1)`,
    [noticeId, images]
  );
  if (rowCount !== images.length) throw new HttpError(400, 'image_missing', '첨부한 이미지 일부를 찾을 수 없어요. 빼고 다시 첨부해 주세요.');
}

/* ---------- 공지 ---------- */
router.get('/notices', member, wrap(async (req, res) => {
  const { rows } = await req.app.locals.db.query(
    `select n.*, coalesce((select json_agg(i.id order by i.position) from board_images i where i.notice_id = n.id), '[]') as images
       from board_notices n order by n.created_at desc, n.id`
  );
  res.set('Cache-Control', 'no-store').json({
    admin: isAdmin(req.user),
    notices: rows.map(n => ({ id: n.id, category: n.category, title: n.title, body: n.body, images: n.images, createdAt: n.created_at, updatedAt: n.updated_at })),
  });
}));

router.post('/notices', admin, wrap(async (req, res) => {
  const n = readNotice(req.body), id = newId();
  await transaction(req.app.locals.db, async c => {
    await c.query('insert into board_notices (id, author_id, category, title, body) values ($1, $2, $3, $4, $5)', [id, req.user.id, n.category, n.title, n.text]);
    await saveImages(c, id, n.images);
  });
  res.status(201).json({ id });
}));

router.put('/notices/:id', admin, wrap(async (req, res) => {
  const n = readNotice(req.body), id = req.params.id;
  await transaction(req.app.locals.db, async c => {
    const { rowCount } = await c.query('update board_notices set category = $2, title = $3, body = $4, updated_at = now() where id = $1', [id, n.category, n.title, n.text]);
    if (!rowCount) throw new HttpError(404, 'not_found', '삭제되었거나 없는 공지예요.');
    await saveImages(c, id, n.images);
  });
  res.json({ id });
}));

router.delete('/notices/:id', admin, wrap(async (req, res) => {
  await req.app.locals.db.query('delete from board_notices where id = $1', [req.params.id]); // 이미지도 함께 삭제
  res.json({ ok: true });
}));

/* ---------- 이미지 ---------- */
// 파일 앞부분을 보고 실제 이미지인지 확인 (이름이나 Content-Type 은 믿지 않음)
function imageType(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

router.post('/images', admin, express.raw({ type: 'image/*', limit: '8mb' }), wrap(async (req, res) => {
  const type = imageType(req.body);
  if (!type) throw new HttpError(400, 'bad_image', 'JPG, PNG, GIF, WebP 이미지만 올릴 수 있어요.');
  const db = req.app.locals.db, id = newId();
  await db.query("delete from board_images where notice_id is null and created_at < now() - interval '7 days'"); // 등록 안 된 이미지 정리
  await db.query('insert into board_images (id, type, data) values ($1, $2, $3)', [id, type, req.body]);
  res.status(201).json({ id });
}));

router.get('/images/:id', member, wrap(async (req, res) => {
  const { rows } = await req.app.locals.db.query('select type, data from board_images where id = $1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'not_found', '이미지를 찾을 수 없어요.');
  res.set({ 'Content-Type': rows[0].type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(rows[0].data);
}));

// 등록 전에 뺀 이미지 (공지에 연결된 이미지는 공지를 수정할 때 삭제됨)
router.delete('/images/:id', admin, wrap(async (req, res) => {
  await req.app.locals.db.query('delete from board_images where id = $1 and notice_id is null', [req.params.id]);
  res.json({ ok: true });
}));

/* ---------- 오류 응답 ---------- */
router.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('[board]', err);
  const message = status === 413 ? '이미지는 8MB까지 올릴 수 있어요.' : status >= 500 && err.code !== 'db_off' ? '문제가 생겼어요. 잠시 후 다시 시도해 주세요.' : err.message;
  res.status(status).json({ error: err.code || 'server_error', message });
});

module.exports = router;
