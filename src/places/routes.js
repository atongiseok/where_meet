// 역별 테마 맛집 추천 API — https://주소/api/places/...  (담당: 김정우)
//   GET /api/places/themes                         테마 목록
//   GET /api/places/stations?q=삼각                 서울 지하철역 검색 (자동완성)
//   GET /api/places/recommend?station=삼각지&theme=izakaya&radius=600&limit=15
// 데이터: 카카오 로컬 API (Railway Variables 의 KAKAO_REST_API_KEY)
const express = require('express');
const kakao = require('./lib/kakaoLocal');
const { byId, publicList } = require('./lib/themes');

const router = express.Router();

// 서울 전체를 덮는 사각형 (경도1,위도1,경도2,위도2) — 역 검색을 서울로 한정
const SEOUL_RECT = '126.76,37.41,127.19,37.72';
const RADII = [300, 600, 1000];
const CACHE_MS = 6 * 60 * 60 * 1000; // 같은 검색은 6시간 동안 메모리에서 재사용 (호출량 절약)

/* ---------- 간단한 메모리 캐시 + IP 제한 ---------- */
const cache = new Map();
async function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 1000) cache.delete(cache.keys().next().value);
  return value;
}
const ipHits = new Map();
function limitIp(req) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip;
  const now = Date.now();
  const hits = (ipHits.get(ip) || []).filter(t => now - t < 60 * 1000);
  if (hits.length >= 60) throw Object.assign(new Error('요청이 너무 많아요. 잠시 후 다시 시도해 주세요.'), { status: 429, code: 'too_many' });
  hits.push(now); ipHits.set(ip, hits);
}
const wrap = fn => async (req, res, next) => {
  try {
    if (!kakao.enabled()) return res.status(503).json({ error: 'kakao_off', message: '맛집 검색은 준비 중이에요. (카카오 키 미설정)' });
    limitIp(req);
    await fn(req, res, next);
  } catch (e) { next(e); }
};

/* ---------- 지하철역 ---------- */
const cleanStation = s => String(s || '').trim().replace(/\s+/g, '').replace(/역$/, '');

// 카카오 '지하철역'(SW8) 결과를 역 이름 기준으로 합침: 삼각지역 4호선 + 삼각지역 6호선 → 삼각지 (4호선, 6호선)
function groupStations(docs) {
  const map = new Map();
  for (const d of docs) {
    if (!/^서울/.test(d.address_name || d.road_address_name || '')) continue;
    const m = d.place_name.match(/^(.+?역)(?:\s+(.+))?$/);
    if (!m) continue;
    const name = m[1].replace(/역$/, '');
    const line = (m[2] || d.category_name.split('>').pop() || '').trim();
    const s = map.get(name) || { name, lines: [], x: Number(d.x), y: Number(d.y) };
    if (line && !s.lines.includes(line)) s.lines.push(line);
    map.set(name, s);
  }
  return [...map.values()];
}

async function searchStations(q) {
  const query = cleanStation(q);
  if (!query) return [];
  return cached('st:' + query, async () => {
    const data = await kakao.keywordSearch({ query, category_group_code: 'SW8', rect: SEOUL_RECT, size: 15 });
    return groupStations(data.documents || []);
  });
}

async function findStation(name) {
  const want = cleanStation(name);
  const list = await searchStations(want);
  return list.find(s => s.name === want) || list[0] || null;
}

router.get('/stations', wrap(async (req, res) => {
  res.json({ stations: (await searchStations(req.query.q)).slice(0, 10) });
}));

router.get('/themes', (req, res) => res.json({ themes: publicList(), radii: RADII }));

/* ---------- 추천 ---------- */
async function recommend(station, theme, radius) {
  return cached(`rec:${station.name}|${theme.id}|${radius}`, async () => {
    const seen = new Map();
    for (const query of theme.queries) {
      const data = await kakao.keywordSearch({
        query, category_group_code: theme.category, x: station.x, y: station.y, radius, sort: 'accuracy', size: 15,
      });
      (data.documents || []).forEach((d, rank) => {
        if (theme.include && !theme.include.test(d.category_name)) return;
        const prev = seen.get(d.id);
        if (!prev || rank < prev.rank) seen.set(d.id, { d, rank, hits: (prev?.hits || 0) + 1 });
        else prev.hits++;
      });
    }
    // 점수: 검색 순위가 높을수록, 여러 검색어에 걸릴수록, 역에 가까울수록 위로
    return [...seen.values()]
      .map(({ d, rank, hits }) => ({ d, score: rank * 10 - (hits - 1) * 15 + Number(d.distance || 0) / 40 }))
      .sort((a, b) => a.score - b.score)
      .map(({ d }) => ({
        id: d.id,
        name: d.place_name,
        category: d.category_name.split('>').map(s => s.trim()).slice(1).join(' > ') || d.category_name,
        distance: Number(d.distance || 0),
        address: d.road_address_name || d.address_name,
        phone: d.phone || null,
        x: Number(d.x), y: Number(d.y),
        kakaoUrl: d.place_url,
        naverUrl: `https://map.naver.com/p/search/${encodeURIComponent(`${d.place_name} ${d.road_address_name || d.address_name}`)}`,
      }));
  });
}

router.get('/recommend', wrap(async (req, res) => {
  const theme = byId(req.query.theme);
  if (!theme) return res.status(400).json({ error: 'bad_theme', message: '알 수 없는 테마예요.' });
  const radius = RADII.includes(Number(req.query.radius)) ? Number(req.query.radius) : 600;
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 15, 1), 30);
  const station = await findStation(req.query.station);
  if (!station) return res.status(404).json({ error: 'no_station', message: '서울 지하철역을 찾지 못했어요.' });
  const places = await recommend(station, theme, radius);
  res.json({ station, theme: { id: theme.id, label: theme.label, emoji: theme.emoji }, radius, places: places.slice(0, limit) });
}));

router.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('[places]', err.message);
  res.status(status).json({ error: err.code || 'server_error', message: status >= 500 ? '맛집 정보를 가져오지 못했어요. 잠시 후 다시 시도해 주세요.' : err.message });
});

module.exports = router;
