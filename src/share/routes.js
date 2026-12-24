// 공유하기 API — https://주소/api/share/...  (담당: 김정우)
//   POST /api/share        로그인 필요. 정한 장소를 저장하고 공유 링크 발급
//   GET  /api/share/:id    공유 받은 화면용 데이터 (로그인 불필요)
const express = require('express');
const crypto = require('crypto');
const { ensureAuthSchema } = require('../auth/lib/db');
const { requireLogin } = require('../auth/lib/session');

const router = express.Router();

const SCHEMA = `
create table if not exists shares (
  id          text primary key,
  user_id     bigint references users(id) on delete set null,   -- 탈퇴하면 보낸 사람만 비움
  title       text,
  place_name  text not null,
  area        text,
  address     text,
  lat         double precision,
  lng         double precision,
  map_url     text,
  meet_at     text,
  memo        text,
  created_at  timestamptz not null default now()
);
create index if not exists shares_user on shares (user_id);
`;
let ready = null;
async function ensureSchema(db) {
  await ensureAuthSchema(db);
  if (!ready) ready = db.query(SCHEMA).catch(e => { ready = null; throw e; });
  return ready;
}
const wrap = fn => async (req, res, next) => { try { await ensureSchema(req.app.locals.db); await fn(req, res, next); } catch (e) { next(e); } };

const text = (v, max) => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };
const num = (v, min, max) => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) && n >= min && n <= max ? n : null; };
const httpUrl = v => { try { const u = new URL(String(v)); return /^https?:$/.test(u.protocol) ? u.href.slice(0, 500) : null; } catch { return null; } };

router.post('/', wrap(requireLogin), wrap(async (req, res) => {
  const b = req.body || {};
  const placeName = text(b.placeName, 60);
  if (!placeName) return res.status(400).json({ error: 'place_required', message: '장소 이름을 입력해 주세요.' });
  const row = [
    text(b.title, 40), placeName, text(b.area, 20), text(b.address, 120),
    num(b.lat, -90, 90), num(b.lng, -180, 180), b.mapUrl ? httpUrl(b.mapUrl) : null,
    text(b.meetAt, 40), text(b.memo, 300),
  ];
  for (let i = 0; i < 5; i++) {
    const id = crypto.randomBytes(6).toString('base64url');
    try {
      await req.app.locals.db.query(
        `insert into shares (id, user_id, title, place_name, area, address, lat, lng, map_url, meet_at, memo)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [id, req.user.id, ...row]
      );
      return res.status(201).json({ id, path: `/share/?id=${id}` });
    } catch (e) { if (e.code !== '23505') throw e; }
  }
  throw new Error('공유 ID 생성 실패');
}));

router.get('/:id', wrap(async (req, res) => {
  const { rows } = await req.app.locals.db.query(
    `select s.*, u.nickname as from_nickname from shares s left join users u on u.id = s.user_id where s.id = $1`,
    [req.params.id]
  );
  const s = rows[0];
  if (!s) return res.status(404).json({ error: 'not_found', message: '공유 링크를 찾을 수 없어요.' });
  res.json({
    id: s.id, title: s.title, placeName: s.place_name, area: s.area, address: s.address,
    lat: s.lat, lng: s.lng, mapUrl: s.map_url, meetAt: s.meet_at, memo: s.memo,
    from: s.from_nickname, createdAt: s.created_at,
  });
}));

router.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('[share]', err);
  res.status(status).json({ error: err.code || 'server_error', message: status >= 500 && !err.code ? '문제가 생겼어요. 잠시 후 다시 시도해 주세요.' : err.message });
});

module.exports = router;
