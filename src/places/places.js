// 역 주변 맛집 화면 (담당: 김정우)
// 다른 기능에서 바로 열기: /places/?station=삼각지&theme=izakaya&radius=600
(function () {
  const $ = id => document.getElementById(id);
  const q = new URLSearchParams(location.search);
  const state = { station: null, theme: q.get('theme') || 'all', radius: Number(q.get('radius')) || 600, themes: [], radii: [] };

  let toastTimer;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2400); }
  function alertMsg(msg) { const a = $('alert'); a.textContent = msg || ''; a.classList.toggle('hidden', !msg); }
  async function api(path) {
    const r = await fetch('/api/places' + path);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.message || '문제가 생겼어요.'), { code: d.error });
    return d;
  }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const fmtDist = m => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`);
  const walkMin = m => Math.max(1, Math.round(m / 70));

  /* ---------- 칩 (테마·거리) ---------- */
  function chips(box, items, current, onPick) {
    box.replaceChildren();
    items.forEach(it => {
      const b = el('button', 'chip', it.text);
      b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(it.value === current));
      b.onclick = () => { box.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-checked', 'false')); b.setAttribute('aria-checked', 'true'); onPick(it.value); };
      box.appendChild(b);
    });
  }

  /* ---------- 역 자동완성 ---------- */
  const input = $('station'), list = $('suggest');
  let sugTimer, sugSeq = 0, sugItems = [], sugIdx = -1;
  function closeSuggest() { list.classList.add('hidden'); input.setAttribute('aria-expanded', 'false'); sugIdx = -1; }
  function renderSuggest() {
    list.replaceChildren();
    sugItems.forEach((s, i) => {
      const li = el('li'); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === sugIdx));
      li.append(el('span', null, s.name + '역'), el('span', 'lines', s.lines.join(' · ')));
      li.onmousedown = e => { e.preventDefault(); pickStation(s); };
      list.appendChild(li);
    });
    const open = sugItems.length > 0;
    list.classList.toggle('hidden', !open); input.setAttribute('aria-expanded', String(open));
  }
  input.oninput = () => {
    state.station = null;
    clearTimeout(sugTimer);
    const v = input.value.trim();
    if (!v) { sugItems = []; return closeSuggest(); }
    const my = ++sugSeq;
    sugTimer = setTimeout(async () => {
      try {
        const r = await api('/stations?q=' + encodeURIComponent(v));
        if (my !== sugSeq) return;
        sugItems = r.stations; sugIdx = -1; renderSuggest();
        $('stationHint').textContent = r.stations.length ? '' : '서울 지하철역만 찾을 수 있어요.';
      } catch (e) { $('stationHint').textContent = e.message; }
    }, 250);
  };
  input.onkeydown = e => {
    if (list.classList.contains('hidden')) { if (e.key === 'Enter') { e.preventDefault(); search(input.value); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); sugIdx = Math.min(sugIdx + 1, sugItems.length - 1); renderSuggest(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sugIdx = Math.max(sugIdx - 1, 0); renderSuggest(); }
    else if (e.key === 'Enter') { e.preventDefault(); pickStation(sugItems[Math.max(sugIdx, 0)]); }
    else if (e.key === 'Escape') closeSuggest();
  };
  input.onblur = () => setTimeout(closeSuggest, 100);
  function pickStation(s) { if (!s) return; input.value = s.name + '역'; closeSuggest(); search(s.name); }

  /* ---------- 검색 · 결과 ---------- */
  let searchSeq = 0;
  async function search(name) {
    name = String(name || '').trim().replace(/역$/, '');
    if (!name) return;
    alertMsg('');
    const my = ++searchSeq;
    const ul = $('places');
    ul.replaceChildren(...[0, 1, 2].map(() => el('li', 'skeleton')));
    $('empty').classList.add('hidden'); $('resultHead').classList.add('hidden');
    try {
      const r = await api(`/recommend?station=${encodeURIComponent(name)}&theme=${state.theme}&radius=${state.radius}`);
      if (my !== searchSeq) return;
      state.station = r.station;
      input.value = r.station.name + '역';
      history.replaceState(null, '', `?station=${encodeURIComponent(r.station.name)}&theme=${state.theme}&radius=${state.radius}`);
      render(r);
    } catch (e) {
      if (my !== searchSeq) return;
      ul.replaceChildren(); alertMsg(e.message);
    }
  }

  function render(r) {
    const ul = $('places'); ul.replaceChildren();
    const head = $('resultHead'); head.replaceChildren();
    head.append(el('b', null, `${r.station.name}역`), ` ${fmtDist(r.radius)} 안 · ${r.theme.emoji} ${r.theme.label} `, el('span', 'muted', `${r.places.length}곳`));
    head.classList.remove('hidden');
    if (!r.places.length) { const e = $('empty'); e.textContent = '조건에 맞는 곳이 없어요. 거리를 넓히거나 다른 테마를 골라 보세요.'; e.classList.remove('hidden'); return; }
    r.places.forEach(p => {
      const li = el('li', 'place');
      const top = el('div', 'top'); top.append(el('div', 'name', p.name), el('span', 'dist', `${fmtDist(p.distance)} · 도보 ${walkMin(p.distance)}분`));
      li.append(top, el('div', 'cat', p.category), el('div', 'addr', p.address));
      const acts = el('div', 'acts');
      const kakao = el('a', 'btn gray', '카카오맵'); kakao.href = p.kakaoUrl; kakao.target = '_blank'; kakao.rel = 'noopener';
      const naver = el('a', 'btn gray', '네이버 지도'); naver.href = p.naverUrl; naver.target = '_blank'; naver.rel = 'noopener';
      const share = el('a', 'btn', '공유하기');
      share.href = '/share/?' + new URLSearchParams({ place: p.name, area: `${r.station.name}역`, address: p.address, lat: p.y, lng: p.x, mapUrl: p.kakaoUrl });
      acts.append(kakao, naver, share);
      li.appendChild(acts);
      ul.appendChild(li);
    });
  }

  /* ---------- 시작 ---------- */
  (async function boot() {
    try {
      const t = await api('/themes');
      state.themes = t.themes; state.radii = t.radii;
      if (!t.themes.some(x => x.id === state.theme)) state.theme = 'all';
      if (!t.radii.includes(state.radius)) state.radius = 600;
      chips($('themes'), t.themes.map(x => ({ value: x.id, text: `${x.emoji} ${x.label}` })), state.theme, v => { state.theme = v; if (state.station) search(state.station.name); });
      chips($('radii'), t.radii.map(m => ({ value: m, text: `${fmtDist(m)} (도보 ${walkMin(m)}분)` })), state.radius, v => { state.radius = v; if (state.station) search(state.station.name); });
      if (q.get('station')) search(q.get('station')); else input.focus();
    } catch (e) { alertMsg(e.message); }
  })();
})();
