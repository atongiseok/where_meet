// 카카오 로컬 API (키워드 검색) — 로그인과 같은 KAKAO_REST_API_KEY 사용
// 문서: https://developers.kakao.com/docs/latest/ko/local/dev-guide
const BASE = process.env.KAKAO_DAPI_BASE || 'https://dapi.kakao.com';

const enabled = () => !!process.env.KAKAO_REST_API_KEY;

// params: { query, category_group_code, x, y, radius, rect, page, size, sort }
async function keywordSearch(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const r = await fetch(`${BASE}/v2/local/search/keyword.json?${q}`, {
    headers: { Authorization: `KakaoAK ${process.env.KAKAO_REST_API_KEY}` },
  });
  if (!r.ok) {
    const body = await r.text().catch(() => '');
    throw Object.assign(new Error(`카카오 로컬 API 오류 (${r.status}) ${body.slice(0, 200)}`), { status: r.status === 429 ? 429 : 502, code: 'kakao_local' });
  }
  return r.json();
}

module.exports = { enabled, keywordSearch };
