// 카카오톡 공유 + 링크 복사 + 기기 공유 도우미 (담당: 김정우)
// 사용: <script src="/share/kakao.js"></script>
//   await WMShare.kakao({ text, url, buttonTitle })  → 카카오톡 공유 (키 없으면 false)
//   await WMShare.copy(url)                          → 클립보드 복사
//   await WMShare.native({ title, text, url })       → 휴대폰 기본 공유창 (지원 안 하면 false)
(function () {
  const SDK = 'https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js';
  let ready = null;

  function loadKakao() {
    if (ready) return ready;
    ready = (async () => {
      const cfg = await fetch('/api/auth/config').then(r => r.json()).catch(() => ({}));
      if (!cfg.kakaoJsKey) return false;
      if (!window.Kakao) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = SDK; s.crossOrigin = 'anonymous'; s.onload = resolve; s.onerror = reject;
          document.head.appendChild(s);
        });
      }
      if (!window.Kakao.isInitialized()) window.Kakao.init(cfg.kakaoJsKey);
      return true;
    })().catch(() => false);
    return ready;
  }

  async function kakao({ text, url, buttonTitle }) {
    if (!(await loadKakao())) return false;
    window.Kakao.Share.sendDefault({
      objectType: 'text',
      text: String(text).slice(0, 200),
      link: { mobileWebUrl: url, webUrl: url },
      buttonTitle: buttonTitle || '열어보기',
    });
    return true;
  }

  async function copy(url) {
    try { await navigator.clipboard.writeText(url); return true; }
    catch {
      const t = document.createElement('textarea');
      t.value = url; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      const ok = document.execCommand('copy'); t.remove(); return ok;
    }
  }

  async function native(data) {
    if (!navigator.share) return false;
    try { await navigator.share(data); return true; } catch { return false; }
  }

  window.WMShare = { kakao, copy, native, kakaoAvailable: loadKakao };
})();
