// 공유하기 화면 (담당: 김정우)
// ① 공유 받은 화면:  /share/?id=공유ID
// ② 공유 만들기:     /share/?place=장소&area=지역&address=주소&when=언제&title=모임이름&memo=한마디&lat=..&lng=..&mapUrl=..
//    (다른 기능에서 장소가 정해지면 이 주소로 보내 주세요. 모든 값은 선택, place 만 있으면 바로 채워짐)
(function () {
  const $ = id => document.getElementById(id);
  const q = new URLSearchParams(location.search);
  const VIEWS = ['vView', 'vCompose', 'vDone'];
  let current = null; // 지금 화면에 보이는 공유 데이터

  let toastTimer;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2400); }
  function show(v, title, lead) {
    $('loading').classList.add('hidden');
    VIEWS.forEach(x => $(x).classList.toggle('hidden', x !== v));
    if (title) $('title').textContent = title;
    $('lead').textContent = lead || ''; $('lead').classList.toggle('hidden', !lead);
  }
  function fail(msg) { $('loading').classList.add('hidden'); const a = $('alert'); a.textContent = msg; a.classList.remove('hidden'); }

  const shareUrl = id => `${location.origin}/share/?id=${encodeURIComponent(id)}`;
  const mapLink = s => s.mapUrl || `https://map.naver.com/p/search/${encodeURIComponent([s.address, s.placeName].filter(Boolean).join(' ') || s.placeName)}`;
  const shareText = s => [`📍 ${s.title ? s.title + ' — ' : ''}${s.placeName}${s.area ? ` (${s.area})` : ''}`, s.meetAt ? `🕖 ${s.meetAt}` : '', s.memo || ''].filter(Boolean).join('\n');

  function card(el, s) {
    el.replaceChildren();
    const add = (cls, txt) => { if (!txt) return; const d = document.createElement('div'); d.className = cls; d.textContent = txt; el.appendChild(d); return d; };
    add('tag', s.area ? `📍 ${s.area}` : '📍 모임 장소');
    add('title', s.title);
    add('place', s.placeName);
    const meta = document.createElement('div'); meta.className = 'meta';
    if (s.meetAt) meta.appendChild(Object.assign(document.createElement('div'), { textContent: `🕖 ${s.meetAt}` }));
    if (s.address) meta.appendChild(Object.assign(document.createElement('div'), { textContent: `🏠 ${s.address}` }));
    if (meta.childNodes.length) el.appendChild(meta);
    add('memo', s.memo);
    add('from', s.from ? `${s.from}님이 공유했어요` : '');
  }

  async function shareKakao(s) {
    const ok = await WMShare.kakao({ text: shareText(s), url: shareUrl(s.id), buttonTitle: '장소 확인하기' });
    if (!ok) toast('카카오톡 공유는 준비 중이에요. 링크 복사를 이용해 주세요.');
  }
  async function copyLink(s) { toast((await WMShare.copy(shareUrl(s.id))) ? '링크를 복사했어요.' : '복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.'); }

  /* ① 공유 받은 화면 */
  async function view(id) {
    const r = await fetch('/api/share/' + encodeURIComponent(id));
    const s = await r.json().catch(() => ({}));
    if (!r.ok) return fail(s.message || '공유 링크를 열 수 없어요.');
    current = s;
    card($('viewCard'), s);
    $('viewMap').href = mapLink(s);
    show('vView', '📍 모임 장소가 정해졌어요', s.from ? `${s.from}님이 보낸 장소예요` : '');
    document.title = `${s.placeName} | 오늘 어디서 만나?`;
  }
  $('viewKakao').onclick = () => shareKakao(current);
  $('viewCopy').onclick = () => copyLink(current);

  /* ② 공유 만들기 */
  async function compose() {
    const user = await WhereMeetAuth.requireLogin();
    if (!user) return;
    $('fPlace').value = q.get('place') || '';
    $('fArea').value = q.get('area') || '';
    $('fAddress').value = q.get('address') || '';
    $('fWhen').value = q.get('when') || '';
    $('fTitle').value = q.get('title') || '';
    $('fMemo').value = q.get('memo') || '';
    show('vCompose', '📤 공유하기', '정한 장소를 친구들에게 알려요');
    if (!$('fPlace').value) $('fPlace').focus();
  }
  $('composeForm').onsubmit = async e => {
    e.preventDefault();
    const body = {
      placeName: $('fPlace').value, area: $('fArea').value, address: $('fAddress').value,
      meetAt: $('fWhen').value, title: $('fTitle').value, memo: $('fMemo').value,
      lat: q.get('lat'), lng: q.get('lng'), mapUrl: q.get('mapUrl'),
    };
    if (!body.placeName.trim()) { $('composeHint').textContent = '장소 이름을 입력해 주세요.'; return $('fPlace').focus(); }
    const btn = $('composeBtn'); btn.disabled = true; btn.textContent = '만드는 중…';
    try {
      const r = await fetch('/api/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || '공유 링크를 만들지 못했어요.');
      const me = await WhereMeetAuth.me();
      current = { id: d.id, placeName: body.placeName.trim(), area: body.area.trim(), address: body.address.trim(), meetAt: body.meetAt.trim(), title: body.title.trim(), memo: body.memo.trim(), from: me && me.nickname };
      card($('doneCard'), current);
      $('doneUrl').value = shareUrl(d.id);
      $('doneOpen').href = d.path;
      $('doneNative').classList.toggle('hidden', !navigator.share);
      history.replaceState(null, '', location.pathname);
      show('vDone', '✅ 공유 링크가 생겼어요', '친구들에게 보내 주세요');
    } catch (err) { $('composeHint').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = '공유 링크 만들기'; }
  };
  $('doneKakao').onclick = () => shareKakao(current);
  $('doneCopy').onclick = () => copyLink(current);
  $('doneNative').onclick = () => WMShare.native({ title: current.placeName, text: shareText(current), url: shareUrl(current.id) });
  $('doneUrl').onfocus = e => e.target.select();

  (q.get('id') ? view(q.get('id')) : compose()).catch(() => fail('서버에 연결하지 못했어요. 새로고침해 주세요.'));
  WMShare.kakaoAvailable().then(ok => ['viewKakao', 'doneKakao'].forEach(id => { $(id).disabled = !ok; $(id).title = ok ? '' : '카카오 공유는 준비 중이에요'; }));
})();
