// 카카오 로그인 (REST API 방식)
// Railway Variables:
//   KAKAO_REST_API_KEY   (필수) 카카오 디벨로퍼스 > 앱 키 > REST API 키
//   KAKAO_CLIENT_SECRET  (선택) 보안 > Client Secret 을 '사용함'으로 했을 때만
//   KAKAO_ADMIN_KEY      (선택) 회원탈퇴 시 카카오 연결 끊기(unlink)에 사용
//   KAKAO_JS_KEY         (공유용) JavaScript 키 — 화면에서 카카오톡 공유에 사용 (공개돼도 되는 키)
const AUTH_BASE = process.env.KAKAO_AUTH_BASE || 'https://kauth.kakao.com';
const API_BASE = process.env.KAKAO_API_BASE || 'https://kapi.kakao.com';

const enabled = () => !!process.env.KAKAO_REST_API_KEY;

// 카카오 콘솔의 '리다이렉트 URI' 에 등록할 주소: https://<서비스 주소>/api/auth/kakao/callback
function redirectUri(req) {
  if (process.env.KAKAO_REDIRECT_URI) return process.env.KAKAO_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol;
  return `${proto}://${req.get('host')}/api/auth/kakao/callback`;
}

function authorizeUrl(req, state) {
  const q = new URLSearchParams({ response_type: 'code', client_id: process.env.KAKAO_REST_API_KEY, redirect_uri: redirectUri(req), state });
  return `${AUTH_BASE}/oauth/authorize?${q}`;
}

async function exchangeCode(req, code) {
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: process.env.KAKAO_REST_API_KEY, redirect_uri: redirectUri(req), code });
  if (process.env.KAKAO_CLIENT_SECRET) body.set('client_secret', process.env.KAKAO_CLIENT_SECRET);
  const r = await fetch(`${AUTH_BASE}/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, body });
  if (!r.ok) throw new Error(`카카오 토큰 발급 실패 (${r.status}) ${await r.text()}`);
  return (await r.json()).access_token;
}

async function fetchKakaoUserId(accessToken) {
  const r = await fetch(`${API_BASE}/v2/user/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!r.ok) throw new Error(`카카오 사용자 정보 조회 실패 (${r.status})`);
  const me = await r.json();
  return String(me.id);
}

// 회원탈퇴 시 앱과 카카오 계정 연결 끊기 (어드민 키가 있을 때만, 실패해도 탈퇴는 진행)
async function unlink(kakaoId) {
  if (!process.env.KAKAO_ADMIN_KEY || !kakaoId) return false;
  const r = await fetch(`${API_BASE}/v1/user/unlink`, {
    method: 'POST',
    headers: { Authorization: `KakaoAK ${process.env.KAKAO_ADMIN_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: new URLSearchParams({ target_id_type: 'user_id', target_id: kakaoId }),
  });
  if (!r.ok) console.warn('[auth] 카카오 연결 끊기 실패', r.status, await r.text());
  return r.ok;
}

module.exports = { enabled, authorizeUrl, exchangeCode, fetchKakaoUserId, unlink, redirectUri };
