// 다른 기능 화면에서 로그인 정보를 쓰는 도우미 (담당: 김정우)
// <script src="/auth/client.js"></script> 를 넣고:
//   const me = await WhereMeetAuth.me();          // { id, nickname, loginMethod, ... } 또는 null
//   const me = await WhereMeetAuth.requireLogin(); // 로그인 안 했으면 로그인 화면으로 보냈다가 다시 돌아옴
//   await WhereMeetAuth.logout();
(function () {
  let cache;
  async function me() {
    if (cache !== undefined) return cache;
    try {
      const r = await fetch('/api/auth/me', { credentials: 'same-origin' }).then(r => r.json());
      cache = r.user && !r.needsNickname ? r.user : null;
    } catch { cache = null; }
    return cache;
  }
  async function requireLogin() {
    const user = await me();
    if (!user) location.href = '/auth/?next=' + encodeURIComponent(location.pathname + location.search);
    return user;
  }
  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    cache = null;
  }
  window.WhereMeetAuth = { me, requireLogin, logout };
})();
