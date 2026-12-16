// 회원가입·로그인 화면 (담당: 김정우)
(function () {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const nextUrl = (n => (n && n.startsWith('/') && !n.startsWith('//') ? n : null))(params.get('next'));
  const invite = params.get('invite') || sessionStorageGet('wm_invite');
  if (params.get('invite')) sessionStorageSet('wm_invite', params.get('invite'));

  const state = { cfg: {}, user: null, view: null, renaming: false };
  const VIEWS = ['vLogin', 'vNick', 'vMe', 'vWithdraw', 'vBye'];

  function sessionStorageGet(k) { try { return sessionStorage.getItem(k); } catch { return null; } }
  function sessionStorageSet(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch {} }

  async function api(path, opts = {}) {
    const r = await fetch('/api/auth' + path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.message || '문제가 생겼어요. 잠시 후 다시 시도해 주세요.'), { code: data.error, status: r.status });
    return data;
  }

  let toastTimer;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2400);
  }
  function showAlert(msg) { const a = $('alert'); a.textContent = msg || ''; a.classList.toggle('hidden', !msg); }
  function hint(el, msg, kind) { el.textContent = msg || ''; el.className = 'hint' + (kind ? ' ' + kind : ''); }
  function show(view) {
    state.view = view;
    $('loading').classList.add('hidden');
    VIEWS.forEach(v => $(v).classList.toggle('hidden', v !== view));
    const titles = { vLogin: ['🔐 회원가입 · 로그인', '아톤 사내 계정(@atoncorp.com)이나 카카오로 시작해요'], vNick: ['🏷️ 닉네임', ''], vMe: ['🙋 내 정보', ''], vWithdraw: ['회원탈퇴', ''], vBye: ['회원탈퇴', ''] };
    $('title').textContent = titles[view][0];
    $('lead').textContent = titles[view][1];
    $('lead').classList.toggle('hidden', !titles[view][1]);
    window.scrollTo(0, 0);
  }
  async function busy(btn, label, fn) {
    const old = btn.textContent; btn.disabled = true; btn.textContent = label;
    try { return await fn(); } finally { btn.disabled = false; btn.textContent = old; }
  }
  const josa = (w, a, b) => { const c = String(w).slice(-1).charCodeAt(0); if (c < 0xAC00 || c > 0xD7A3) return `${a}(${b})`; return (c - 0xAC00) % 28 ? a : b; };
  const fmtDate = iso => { const d = new Date(iso); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`; };

  /* ---------- 로그인 ---------- */
  function agreed() {
    if ($('agreeAge').checked && $('agreePrivacy').checked) return true;
    showAlert('아래 필수 항목에 동의해 주세요.');
    $('agreeAge').closest('.panel').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }
  $('termsBtn').onclick = e => { e.preventDefault(); const t = $('terms'); t.classList.toggle('hidden'); e.target.textContent = t.classList.contains('hidden') ? '내용 보기' : '접기'; };

  let timerId;
  function startTimer(minutes) {
    clearInterval(timerId);
    let left = minutes * 60;
    const tick = () => { const m = Math.floor(left / 60), s = left % 60; $('timer').textContent = left > 0 ? `(${m}:${String(s).padStart(2, '0')})` : '(만료)'; if (left-- <= 0) clearInterval(timerId); };
    tick(); timerId = setInterval(tick, 1000);
  }

  async function sendCode(btn) {
    showAlert('');
    const email = $('email').value.trim();
    if (!agreed()) return;
    try {
      const r = await busy(btn, '보내는 중…', () => api('/email/send', { method: 'POST', body: { email } }));
      $('codeForm').classList.remove('hidden');
      $('email').readOnly = true;
      hint($('emailHint'), `${email}(으)로 인증번호를 보냈어요.`, 'ok');
      hint($('codeHint'), r.devCode ? `[테스트 모드] 인증번호: ${r.devCode}` : '메일이 안 보이면 스팸함도 확인해 주세요.');
      startTimer(r.ttlMinutes || 10);
      $('code').value = ''; $('code').focus();
    } catch (e) { hint($('emailHint'), e.message, 'err'); }
  }
  $('emailForm').onsubmit = e => { e.preventDefault(); sendCode($('sendBtn')); };
  $('resendBtn').onclick = () => sendCode($('resendBtn'));
  $('email').oninput = () => hint($('emailHint'), '');
  $('code').oninput = e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); if (e.target.value.length === 6) $('codeForm').requestSubmit(); };

  $('codeForm').onsubmit = async e => {
    e.preventDefault();
    const code = $('code').value;
    if (code.length !== 6) return hint($('codeHint'), '6자리를 입력해 주세요.', 'err');
    try {
      const r = await busy($('verifyBtn'), '확인 중…', () => api('/email/verify', { method: 'POST', body: { email: $('email').value.trim(), code, invite } }));
      clearInterval(timerId);
      sessionStorageSet('wm_invite', null);
      afterLogin(r.user, r.needsNickname);
    } catch (err) { hint($('codeHint'), err.message, 'err'); }
  };

  $('kakaoBtn').onclick = () => {
    showAlert('');
    if (!agreed()) return;
    const q = new URLSearchParams();
    if (nextUrl) q.set('next', nextUrl);
    if (invite) q.set('invite', invite);
    location.href = '/api/auth/kakao/login?' + q;
  };

  function afterLogin(user, needsNickname) {
    state.user = user;
    if (needsNickname) return openNickname(false);
    if (nextUrl) return (location.href = nextUrl);
    renderMe();
  }

  /* ---------- 닉네임 ---------- */
  let nickSeq = 0, nickTimer, nickOk = false;
  function openNickname(renaming) {
    state.renaming = renaming;
    $('nickTitle').textContent = renaming ? '닉네임 변경' : '닉네임을 정해 주세요';
    $('nickBtn').textContent = renaming ? '변경하기' : '시작하기';
    $('nickCancel').classList.toggle('hidden', !renaming);
    $('nick').value = renaming ? state.user.nickname : '';
    show('vNick');
    checkNick();
    if (!renaming) $('nick').focus();
  }
  function checkNick() {
    const v = $('nick').value.trim();
    $('cnt').textContent = `${[...v].length}/10`;
    nickOk = false; $('nickBtn').disabled = true; clearTimeout(nickTimer);
    if (!v) return hint($('nickHint'), '');
    if (state.renaming && v === state.user.nickname) return hint($('nickHint'), '지금 쓰고 있는 닉네임이에요.');
    hint($('nickHint'), '확인 중…');
    const my = ++nickSeq;
    nickTimer = setTimeout(async () => {
      try {
        const r = await api('/nickname/check?nickname=' + encodeURIComponent(v));
        if (my !== nickSeq) return;
        nickOk = r.ok; $('nickBtn').disabled = !r.ok;
        hint($('nickHint'), r.message, r.ok ? 'ok' : 'err');
      } catch (e) { if (my === nickSeq) hint($('nickHint'), e.message, 'err'); }
    }, 300);
  }
  $('nick').oninput = checkNick;
  $('diceBtn').onclick = async () => { try { $('nick').value = (await api('/nickname/random')).nickname; checkNick(); } catch (e) { hint($('nickHint'), e.message, 'err'); } };
  $('nickCancel').onclick = () => renderMe();
  $('nickForm').onsubmit = async e => {
    e.preventDefault();
    if (!nickOk) return;
    try {
      const r = await busy($('nickBtn'), '저장 중…', () => api('/nickname', { method: 'POST', body: { nickname: $('nick').value.trim() } }));
      const first = !state.renaming;
      state.user = r.user;
      toast(first ? `${r.user.nickname}님, 환영해요!` : '닉네임을 바꿨어요.');
      if (first && nextUrl) return (location.href = nextUrl);
      renderMe();
    } catch (err) { hint($('nickHint'), err.message, 'err'); }
  };

  /* ---------- 내 정보 · 초대 ---------- */
  function inviteLink() { return `${location.origin}/auth/?invite=${encodeURIComponent(state.user.inviteCode)}`; }
  function renderMe() {
    const u = state.user;
    $('avatar').textContent = [...u.nickname][0];
    $('meNick').textContent = u.nickname;
    $('meMethod').textContent = u.loginMethod === 'kakao' ? '카카오 계정' : `아톤 계정 · ${u.email}`;
    $('meJoined').textContent = fmtDate(u.createdAt);
    $('inviteUrl').value = inviteLink();
    $('inviteNative').classList.toggle('hidden', !navigator.share);
    $('inviteKakao').disabled = !state.cfg.kakaoJsKey;
    $('inviteKakao').title = state.cfg.kakaoJsKey ? '' : '카카오 공유는 준비 중이에요';
    api('/invite-stats').then(r => { $('inviteCount').textContent = r.joined ? `지금까지 ${r.joined}명이 가입했어요.` : ''; }).catch(() => {});
    show('vMe');
  }
  const inviteText = () => `${state.user.nickname}님이 '오늘 어디서 만나?'에 초대했어요! 모임 장소, 같이 정해요 🍻`;
  $('inviteCopy').onclick = async () => toast((await WMShare.copy(inviteLink())) ? '초대 링크를 복사했어요.' : '복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.');
  $('inviteKakao').onclick = async () => { if (!(await WMShare.kakao({ text: inviteText(), url: inviteLink(), buttonTitle: '초대 받기' }))) toast('카카오톡 공유를 열 수 없어요.'); };
  $('inviteNative').onclick = () => WMShare.native({ title: '오늘 어디서 만나?', text: inviteText(), url: inviteLink() });
  $('inviteUrl').onfocus = e => e.target.select();

  $('renameBtn').onclick = () => openNickname(true);
  $('logoutBtn').onclick = async e => {
    await busy(e.currentTarget, '로그아웃…', () => api('/logout', { method: 'POST' }).catch(() => {}));
    state.user = null; toast('로그아웃했어요.'); show('vLogin');
  };

  /* ---------- 회원탈퇴 ---------- */
  $('withdrawBtn').onclick = () => {
    const n = state.user.nickname;
    $('wdNick').textContent = n; $('wdNick').nextSibling.textContent = josa(n, '이', '가') + ' 즉시 삭제돼요.';
    $('wdNick2').textContent = n; $('wdNick2').nextSibling.textContent = josa(n, '을', '를') + ' 입력해 주세요';
    $('wdAgree').checked = false; $('wdConfirm').value = ''; hint($('wdHint'), '', 'err'); syncWd();
    show('vWithdraw');
  };
  function syncWd() { $('wdSubmit').disabled = !($('wdAgree').checked && $('wdConfirm').value.trim() === state.user.nickname); }
  $('wdAgree').onchange = syncWd; $('wdConfirm').oninput = syncWd;
  $('wdCancel').onclick = () => renderMe();
  $('wdForm').onsubmit = async e => {
    e.preventDefault(); syncWd(); if ($('wdSubmit').disabled) return;
    try {
      await busy($('wdSubmit'), '처리 중…', () => api('/me', { method: 'DELETE', body: { confirm: $('wdConfirm').value.trim() } }));
      state.user = null; show('vBye');
    } catch (err) { hint($('wdHint'), err.message, 'err'); }
  };

  /* ---------- 시작 ---------- */
  const ERRORS = { kakao_off: '카카오 로그인은 아직 준비 중이에요.', kakao_cancel: '카카오 로그인을 취소했어요.', kakao_state: '로그인 요청이 만료됐어요. 다시 시도해 주세요.', kakao_fail: '카카오 로그인에 실패했어요. 잠시 후 다시 시도해 주세요.' };
  (async function boot() {
    if (params.get('error')) showAlert(ERRORS[params.get('error')] || '로그인에 실패했어요.');
    try {
      const [cfg, me] = await Promise.all([api('/config'), api('/me')]);
      state.cfg = cfg;
      $('kakaoBtn').classList.toggle('hidden', !cfg.kakaoLogin);
      $('kakaoOff').classList.toggle('hidden', cfg.kakaoLogin);
      $('email').placeholder = `you@${cfg.emailDomains[0] || 'atoncorp.com'}`;
      if (me.user) return afterLogin(me.user, me.needsNickname);
      if (invite) api('/invite/' + encodeURIComponent(invite)).then(r => { const b = $('inviteBanner'); b.textContent = `💌 ${r.nickname}님이 초대했어요! 가입하고 같이 모임 장소를 정해 봐요.`; b.classList.remove('hidden'); }).catch(() => {});
      show('vLogin');
    } catch (e) {
      $('loading').textContent = e.code === 'db_off' ? '서버의 DB가 아직 연결되지 않았어요.' : '서버에 연결하지 못했어요. 새로고침해 주세요.';
    }
  })();
})();
