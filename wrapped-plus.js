/*
INSTALLATION SUR GITHUB — trois changements dans index.html :
1. Remplace la balise d’ouverture <script type="…-text/javascript"> par <script>.
2. Supprime la balise qui charge /cdn-cgi/.../rocket-loader.min.js (et seulement cette balise).
3. Ajoute <script src="./wrapped-plus.js"></script> juste avant </body>.
Enregistre ce fichier sous wrapped-plus.js, à côté de index.html et youtube.html.
L’ancien lien YouTube fourni dans index.html est remplacé automatiquement.
Ce module s’appuie sur le index.html partagé dans le chat. Aucun npm ni backend.
*/
(() => {
  'use strict';
  if (typeof S === 'undefined' || typeof RENDERERS === 'undefined') return;

  const DAY = 86400000;
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const zones = Array.from(new Set([localZone, 'UTC', 'Europe/Paris', 'Europe/London', 'America/Montreal', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney', ...(Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [])]));
  const defaults = { zone: localZone, days: 'all', start: '', end: '', content: '', comparison: 'off', a: '', b: '' };
  const advanced = () => Object.assign({}, defaults, S.filters.plus);
  const iso = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && Number.isFinite(isoMs(v)) && new Date(isoMs(v)).toISOString().slice(0, 10) === v;
  const isoMs = k => Date.parse(k + 'T00:00:00Z');
  const shift = (k, n) => new Date(isoMs(k) + n * DAY).toISOString().slice(0, 10);
  const size = (a, b) => (isoMs(b) - isoMs(a)) / DAY + 1;
  const periodCount = n => fmtInt(n) + (n === 1 ? ' jour' : ' jours');
  let cachedZone, dateParts, prettyTime;
  function zone() {
    const z = S.filters.plus?.zone;
    return zones.includes(z) ? z : localZone;
  }
  function formatter() {
    const z = zone();
    if (z !== cachedZone) {
      cachedZone = z;
      dateParts = new Intl.DateTimeFormat('en-CA', { timeZone: z, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
      prettyTime = new Intl.DateTimeFormat('fr-FR', { timeZone:z, hour:'2-digit', minute:'2-digit' });
    }
    return dateParts;
  }
  function parts(ts) {
    const p = {};
    for (const x of formatter().formatToParts(ts)) if (x.type !== 'literal') p[x.type] = x.value;
    return p;
  }
  function day(ts) { const p = parts(ts); return `${p.year}-${p.month}-${p.day}`; }
  function startOf(k) {
    // Recherche la première milliseconde de ce jour civil, y compris au changement d’heure.
    let lo = isoMs(k) - 2 * DAY, hi = isoMs(k) + 2 * DAY;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (day(mid) < k) lo = mid + 1; else hi = mid;
    }
    return lo;
  }
  enrichPlays = function (rows) {
    if (zone() === localZone) return nativeEnrich(rows);
    for (const r of rows) {
      if (r._plusZone === zone() && r._d) continue;
      const p = parts(r.ts);
      r._y = +p.year; r._m = `${p.year}-${p.month}`; r._d = `${r._m}-${p.day}`;
      r._h = +p.hour; r._w = (new Date(isoMs(r._d)).getUTCDay() + 6) % 7;
      r._plusZone = zone();
    }
    return rows;
  };
  function enrich(rows) {
    const tag = zone();
    if (rows.length && (rows[0]._plusZone !== tag || rows.at(-1)._plusZone !== tag)) {
      enrichPlays(rows);
      if (tag === localZone) for (const r of rows) r._plusZone = tag;
    }
  }
  const nativeEnrich = (() => {
    // Même format interne que le fichier principal, sans champs stockés supplémentaires.
    return rows => {
      for (const r of rows) {
        const d = new Date(r.ts);
        r._y = d.getFullYear(); r._m = `${r._y}-${pad2(d.getMonth() + 1)}`;
        r._d = `${r._m}-${pad2(d.getDate())}`; r._h = d.getHours(); r._w = (d.getDay() + 6) % 7;
      }
      return rows;
    };
  })();
  function bounds(f, rows) {
    if (!rows.length) return null;
    const first = day(rows[0].ts), last = day(rows.at(-1).ts);
    if (f.period === 'year' && /^\d{4}$/.test(f.year)) return [f.year + '-01-01', f.year + '-12-31'];
    if (f.period === 'month' && iso(f.month + '-01')) {
      const a = f.month + '-01';
      return [a, shift(shift(a, 32).slice(0, 7) + '-01', -1)];
    }
    if (f.period === 'custom') {
      const a = iso(f.from) ? f.from : first, b = iso(f.to) ? f.to : last;
      return a <= b ? [a, b] : [b, a];
    }
    const n = { last30:30, last90:90, last365:365 }[f.period];
    return n ? [shift(last, 1 - n), last] : [first, last];
  }
  let fixedRange = null;
  periodRange = function(f, rows) {
    const range = fixedRange || bounds(f, rows);
    return range ? [startOf(range[0]), startOf(shift(range[1], 1))] : [-Infinity, Infinity];
  };
  const originalPeriodText = periodText;
  periodText = function() {
    const f = S.filters;
    if (f.period === 'custom' && activePlays().length) {
      const [a,b] = bounds(f,activePlays());
      return `${fmtDayKey(a)} – ${fmtDayKey(b)}`;
    }
    if (f.period === 'last365') return '365 derniers jours de l’historique';
    return originalPeriodText();
  };
  const originalCompute = compute;
  function acceptsHabit(p, f) {
    const time = f.start || f.end ? parts(p.ts) : null;
    const minute = time ? `${time.hour}:${time.minute}` : '';
    if (f.days === 'week' && p._w >= 5 || f.days === 'weekend' && p._w < 5) return false;
    if (!time || f.start === f.end) return true;
    if (!f.start) return minute < f.end;
    if (!f.end) return minute >= f.start;
    return f.start < f.end ? minute >= f.start && minute < f.end : minute >= f.start || minute < f.end;
  }
  function allowed(p, f, a, t) {
    const content = advanced().content;
    const kind = content === 'music' ? p.k === 0 : content === 'podcasts' ? p.k === 1 : content === 'books' ? p.k === 2 : content === 'all' || f.podcasts || p.k === 0;
    return kind && !a.has(p.a) && !t.has(trackKey(p));
  }
  compute = function() {
    const key = S.demo ? 'demoPlays' : 'plays';
    const source = S[key] || [], f = S.filters, adv = advanced();
    enrich(source);
    const range = bounds(f, source);
    const a = new Set(f.exArtists), t = new Set(f.exTracks);
    const needsScope = adv.days !== 'all' || adv.start || adv.end || adv.content;
    const scoped = needsScope ? source.filter(p => allowed(p, f, a, t) && acceptsHabit(p, adv)) : source;
    const previousPod = f.podcasts;
    S[key] = scoped;
    if (adv.content) f.podcasts = true;
    fixedRange = range;
    let c;
    try { c = originalCompute(); }
    finally { S[key] = source; f.podcasts = previousPod; fixedRange = null; }
    c.plusBounds = range;
    c.plusScoped = scoped;
    c.skipKnown = 0; c.skips = 0;
    for (let i = lowerBound(scoped,c.from), end = lowerBound(scoped,c.to); i < end; i++) {
      const p = scoped[i];
      if (p.k !== 0 || p.src !== 2 || !allowed(p,f,a,t)) continue;
      if (p.sk != null || ['fwdbtn','backbtn','trackdone'].includes(p.re)) {
        c.skipKnown++;
        if (isSkip(p)) c.skips++;
      }
    }
    return c;
  };

  const css = document.createElement('style');
  css.textContent = `
    .plus-sources{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--line);border-radius:9px;background:var(--card);flex:none}
    .plus-sources a,.plus-sources span{font-size:12px;line-height:1.2;padding:8px 10px;color:var(--mute);text-decoration:none;border-radius:7px;white-space:nowrap;display:inline-flex;align-items:center;min-height:36px}
    .plus-sources a:hover,.plus-sources a:focus-visible{color:var(--fg);background:var(--card2)}
    .plus-sources [aria-current]{background:var(--card2);color:var(--fg)}
    .plus-sources [aria-current]::before{content:'';width:5px;height:5px;border-radius:50%;background:var(--accent);margin-right:6px}
    .plus-chips{padding:0 24px 8px}.plus-chips:empty{display:none}
    .plus-label{display:grid;gap:5px;min-width:0;color:var(--mute);font-size:12px}.plus-label input,.plus-label select{width:100%;min-width:0}
    .plus-race-slider{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;margin-top:8px}
    .plus-race-slider .range{min-width:0;margin:0;height:44px;touch-action:pan-y}.plus-race-slider button{min-width:36px;min-height:36px}
    .plus-race-stage{overflow:hidden}.plus-race-meta{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}.plus-race-meta strong{font-size:17px}
    .plus-race-ends{display:flex;justify-content:space-between;gap:8px;color:var(--mute);font-size:11px}
    .plus-comp path.ln:nth-of-type(3){stroke-dasharray:6 5}
    .cal button.c,.heat button.c{border:0;padding:0;display:block}.cal button.c:hover,.heat button.c:hover{outline:1px solid #aaa}.cal button:focus-visible,.heat button:focus-visible{outline:2px solid #fff;z-index:1}
    .plus-journal{list-style:none;padding:0!important}.plus-journal li{padding:8px 0;border-bottom:1px solid var(--line);display:flex;gap:14px}.plus-journal time{min-width:70px;color:var(--mute)}
    .plus-stat-tools{display:flex;gap:6px;flex-wrap:wrap}.plus-preset{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.plus-hero{min-height:122px}.plus-hero .kpi-v{font-size:clamp(25px,4vw,36px)}
    @media(max-width:980px){.plus-chips{padding:0 16px 8px}.topbar .plus-sources{order:-1}.plus-hero{grid-column:1/-1}.plus-sources a,.plus-sources span{min-height:38px}}
  `;
  document.head.append(css);

  const oldLink = document.querySelector('body > div > a[href="./youtube.html"]');
  if (oldLink && oldLink.parentElement.children.length === 1 && oldLink.parentElement.parentElement === document.body) oldLink.parentElement.remove();
  const filters = $('.filters');
  filters.insertAdjacentHTML('afterbegin', '<nav class="plus-sources" aria-label="Source musicale"><span aria-current="page">Spotify</span><a href="./youtube.html">YouTube Music</a></nav>');
  $('#fMin').insertAdjacentHTML('afterend', '<button class="btn" type="button" id="plusFilters">Filtres avancés</button>');
  $('#fPod').closest('label').hidden = true;
  $('#fPod').closest('label').style.display = 'none';
  $('#fMin').hidden = true;
  $('#btnExclude').hidden = true;
  $('#btnExclude').style.display = 'none';
  filters.insertAdjacentHTML('afterend', '<div class="chips plus-chips" id="plusChips"></div>');
  function commit(patch) { S.filters.plus = Object.assign(advanced(), patch); applyFilters(); }
  function choices(entries, value) { return entries.map(([v,l]) => `<option value="${esc(v)}"${String(value) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join(''); }
  const contentOptions = [['','Réglage d’origine'],['music','Musique'],['podcasts','Podcasts'],['books','Livres audio'],['all','Tous les contenus']];
  const weekdayOptions = [['all','Tous les jours'],['week','Du lundi au vendredi'],['weekend','Week-end']];
  const comparisonOptions = [['off','Désactivée'],['previous','Période précédente de même durée'],['year','Même période l’année précédente'],['custom','Dates de référence personnalisées']];
  function openAdvanced(compareOnly = false) {
    const f = advanced();
    const body = openModal(compareOnly ? 'Comparer à…' : 'Filtres avancés', `
      <form class="stack"><div class="grid g-2" ${compareOnly ? 'hidden' : ''} style="${compareOnly ? 'display:none' : ''}">
      <label class="plus-label">Type de contenu<select class="select" name="content">${choices(contentOptions, f.content)}</select></label>
      <label class="plus-label">Écoute minimum en secondes<input class="input" type="number" name="seconds" min="0" max="86400" required value="${esc(S.filters.minSec)}"></label>
      <label class="plus-label">Jours<select class="select" name="days">${choices(weekdayOptions, f.days)}</select></label>
      <label class="plus-label">Fuseau des regroupements<select class="select" name="zone">${choices(zones.map(z => [z,z === localZone ? z + ' · appareil' : z]), zone())}</select></label>
      <label class="plus-label">À partir de<input class="input" type="time" name="start" value="${esc(f.start)}"></label>
      <label class="plus-label">Jusqu’à (exclu)<input class="input" type="time" name="end" value="${esc(f.end)}"></label>
      <p class="muted span-all">Une plage comme 22:00–02:00 traverse minuit. Chaque écoute reste comptée au jour où son horodatage tombe. Vide, ou deux bornes identiques : aucune restriction horaire.</p></div>
      <label class="plus-label">Période de référence<select class="select" name="comparison">${choices(comparisonOptions, f.comparison)}</select></label>
      <div class="grid g-2" data-dates><label class="plus-label">Début de référence<input class="input" type="date" name="a" value="${esc(f.a)}"></label><label class="plus-label">Fin de référence<input class="input" type="date" name="b" value="${esc(f.b)}"></label></div>
      <p role="alert" class="muted" data-error></p>
      <div class="plus-stat-tools"><button type="submit" class="btn primary">Appliquer</button>${compareOnly ? '' : '<button type="button" class="btn" data-exclusions>Gérer les exclusions</button>'}</div></form>`);
    const form = $('form', body), comparison = $('[name=comparison]',form);
    const toggle = () => $('[data-dates]',form).classList.toggle('hidden', comparison.value !== 'custom');
    toggle(); comparison.addEventListener('change',toggle);
    $('[data-exclusions]',form)?.addEventListener('click',openExclusions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      if (data.comparison === 'custom' && (!iso(data.a) || !iso(data.b) || data.b < data.a)) {
        $('[data-error]',form).textContent = 'Choisis deux dates de référence dans le bon ordre.'; return;
      }
      if (!compareOnly) S.filters.minSec = Number(data.seconds);
      delete data.seconds;
      if (compareOnly) for (const k of ['content','days','zone','start','end']) delete data[k];
      form.closest('dialog').close(); commit(data);
    });
  }
  $('#plusFilters').addEventListener('click', () => openAdvanced());
  const originalSync = syncFilterUI;
  syncFilterUI = function() {
    const min = S.filters.minSec;
    const select = $('#fMin');
    select.querySelector('[data-plus-option]')?.remove();
    if (!Array.from(select.options).some(o => o.value === String(min))) {
      const opt = new Option(`${min} s`, String(min)); opt.dataset.plusOption = '1'; select.add(opt);
    }
    originalSync();
    const f = advanced();
    const chips = [];
    if (S.filters.minSec) chips.push(['min', `≥ ${S.filters.minSec} s`]);
    if (f.content) chips.push(['content',contentOptions.find(x=>x[0]===f.content)?.[1] || f.content]);
    if (f.days !== 'all') chips.push(['days',f.days === 'weekend' ? 'Week-end' : 'En semaine']);
    if (f.start || f.end) chips.push(['hours', `${f.start || '00:00'}–${f.end || '24:00'}`]);
    if (zone() !== localZone) chips.push(['zone',zone()]);
    if (f.comparison !== 'off') chips.push(['comparison','Comparaison active']);
    const n = S.filters.exArtists.length + S.filters.exTracks.length;
    if (n) chips.push(['ex',`${n} exclusion${n > 1 ? 's' : ''}`]);
    $('#plusChips').innerHTML = chips.map(([k,l])=>`<span class="chip">${esc(l)} <button type="button" data-chip="${k}" aria-label="${k === 'ex' ? 'Gérer' : 'Retirer'} : ${esc(l)}">${k === 'ex' ? '…' : '×'}</button></span>`).join('');
  };
  $('#plusChips').addEventListener('click', e => {
    switch (e.target.closest('[data-chip]')?.dataset.chip) {
      case 'min': S.filters.minSec = 0; applyFilters(); break;
      case 'days': commit({days:'all'}); break;
      case 'hours': commit({start:'',end:''}); break;
      case 'zone': commit({zone:localZone}); break;
      case 'content': S.filters.podcasts = false; commit({content:''}); break;
      case 'comparison': commit({comparison:'off'}); break;
      case 'ex': openExclusions(); break;
    }
  });
  saveFilters = function() {
    if (S.demo) return;
    try { localStorage.setItem('wu.filters', JSON.stringify(S.filters)); } catch {}
  };
  const nativeRefreshYears = refreshYears;
  refreshYears = function() {
    nativeRefreshYears();
    const rows = activePlays();
    if (!rows.length) return;
    const first = +day(rows[0].ts).slice(0,4), last = +day(rows.at(-1).ts).slice(0,4);
    S.years = Array.from({length:Math.max(0,last-first+1)},(_,i)=>String(last-i));
    $('#fYear').replaceChildren(...S.years.map(y=>new Option(y,y)));
    if (!S.years.includes(String(S.filters.year))) S.filters.year = S.years[0] || '';
    $('#fYear').value = S.filters.year;
  };
  const originalApply = applyFilters;
  applyFilters = function() { refreshYears(); originalApply(); };

  // Frise : le mois choisi est mémorisé par clé, pas par indice.
  let raceKey = '', raceReset = () => {};
  stopRace = function() {
    clearTimeout(S.raceTimer);
    S.raceTimer = null;
    raceReset();
  };
  RENDERERS.race = function(el,c) {
    const R = getRace(c), n = R.frames.length;
    const existing = R.months.indexOf(raceKey);
    S.raceIndex = existing < 0 ? n - 1 : existing;
    let playing = false, pointer = false;
    raceBars = new Map();
    el.innerHTML = viewHead('Course de classement','Top 10 artistes mois par mois — ' + periodText()) + `<div class="stack">
      <section class="card race">${cardHead(R.mode === 'cum' ? 'Temps d’écoute cumulé' : 'Temps d’écoute du mois','',segHTML('raceMode',[['cum','Cumul'],['month','Mois par mois']],R.mode))}
        <div class="plus-race-meta"><div><strong id="raceMonth"></strong><div class="muted" id="raceSub"></div></div><button class="btn" id="racePlay" type="button"></button></div>
        <div class="race-stage plus-race-stage" id="raceStage" style="height:${10 * RACE_ROW}px"></div>
        <div class="plus-race-slider"><button class="btn" id="racePrev" aria-label="Mois précédent">‹</button><input type="range" class="range" id="raceRange" min="0" max="${n-1}" step="1" aria-label="Mois affiché"><button class="btn" id="raceNext" aria-label="Mois suivant">›</button></div>
        <div class="plus-race-ends"><span>${esc(fmtMonthKey(R.months[0]))}</span><span>${esc(fmtMonthKey(R.months.at(-1)))}</span></div>
      </section><section class="card">${cardHead('Top 5 artistes — courbes comparatives','Temps d’écoute par mois')}<div class="chart" id="raceLines"></div><div class="legend">${R.top5.map((a,i)=>`<span><i style="background:${SERIES_COLORS[i]}"></i>${esc(a.name)}</span>`).join('')}</div></section></div>`;
    const button = $('#racePlay'), range = $('#raceRange'), prev = $('#racePrev'), next = $('#raceNext');
    const clear = () => { clearTimeout(S.raceTimer); S.raceTimer = null; };
    function controls() {
      button.disabled = n < 2;
      button.textContent = n < 2 ? 'Un seul mois' : playing ? '❚❚ Pause' : S.raceIndex === n-1 ? '↺ Relire' : '▶ Reprendre';
      prev.disabled = S.raceIndex <= 0; next.disabled = S.raceIndex >= n-1; range.disabled = n < 2;
    }
    function show(i) {
      S.raceIndex = clamp(i,0,n-1); raceKey = R.months[S.raceIndex];
      drawRaceFrame(R,S.raceIndex);
      if (!R.frames[S.raceIndex].items[0]?.ms) for (const bar of raceBars.values()) $('.race-fill',bar).style.width = '0%';
      $('#raceSub').textContent = `${S.raceIndex + 1} / ${n}${R.frames[S.raceIndex].items.length ? '' : ' · aucune écoute'}`;
      range.setAttribute('aria-valuetext',fmtMonthKeyLong(raceKey));
      controls();
    }
    function queue() {
      clear();
      if (!playing || pointer) return;
      if (S.raceIndex === n-1) { playing = false; controls(); return; }
      S.raceTimer = setTimeout(() => { if (!range.isConnected) return; show(S.raceIndex+1); queue(); }, 900);
    }
    raceReset = () => { playing = false; pointer = false; if (button.isConnected) controls(); };
    range.addEventListener('pointerdown',() => { pointer = true; clear(); });
    const done = () => { if (!pointer) return; pointer = false; queue(); };
    // Capture la fin du geste même si le doigt ou la souris sort de la barre.
    const life = new AbortController();
    window.addEventListener('pointerup',done,{signal:life.signal,capture:true});
    window.addEventListener('pointercancel',done,{signal:life.signal,capture:true});
    window.addEventListener('blur',done,{signal:life.signal});
    const reset = raceReset;
    raceReset = () => { life.abort(); reset(); };
    range.addEventListener('input', () => { show(Number(range.value)); if (!pointer) queue(); });
    prev.onclick = () => { show(S.raceIndex-1); queue(); };
    next.onclick = () => { show(S.raceIndex+1); queue(); };
    button.onclick = () => {
      if (playing) { playing = false; clear(); controls(); return; }
      if (S.raceIndex === n-1) show(0);
      playing = true; controls(); queue();
    };
    $('#raceMode').onclick = e => {
      const mode = e.target.closest('[data-v]')?.dataset.v;
      if (mode && mode !== R.mode) { S.raceMode = mode; renderView(); }
    };
    show(S.raceIndex);
    lineChart($('#raceLines'),{labels:R.months.map(fmtMonthKeyLong),short:R.months.map(fmtMonthKey),area:false,height:260,aria:'Top 5 artistes par mois',series:R.top5});
  };

  function reference(range,f) {
    const [a,b] = range;
    if (f.comparison === 'previous') return [shift(a,-size(a,b)),shift(a,-1)];
    if (f.comparison === 'year') {
      const minus = k => { const y = String(+k.slice(0,4)-1).padStart(4,'0'), v = y + k.slice(4); return iso(v) ? v : y + '-02-28'; };
      return [minus(a),minus(b)];
    }
    return f.comparison === 'custom' && iso(f.a) && iso(f.b) && f.a <= f.b ? [f.a,f.b] : null;
  }
  function totals(rows, range, f, compareScope = true) {
    const exA = new Set(f.exArtists), exT = new Set(f.exTracks);
    const a = startOf(range[0]), b = startOf(shift(range[1],1));
    const byDay = new Map(), artists = new Set();
    let ms = 0, n = 0;
    for (let i = lowerBound(rows,a), end = lowerBound(rows,b); i < end; i++) {
      const p = rows[i];
      if (p.ms < f.minSec * 1000 || (compareScope && !allowed(p,f,exA,exT))) continue;
      ms += p.ms; n++; artists.add(p.a); addTo(byDay,p._d,p.ms);
    }
    return {ms,n,artists:artists.size,byDay};
  }
  function comparison(el,c) {
    const f = advanced(), a = c.plusBounds;
    if (!a || f.comparison === 'off') return;
    const b = reference(a,f);
    if (!b) return;
    const now = {ms:c.totalMs,n:c.streams,artists:c.artists.length,byDay:c.dayMs};
    const old = totals(c.plusScoped,b,S.filters);
    const daysA = size(...a), daysB = size(...b);
    const signed = (x,format) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${format(Math.abs(x))}`;
    const metrics = [['Temps mesuré',now.ms,old.ms,fmtDur],['Écoutes',now.n,old.n,fmtInt],['Artistes distincts',now.artists,old.artists,fmtInt],['Moyenne / jour',now.ms/daysA,old.ms/daysB,fmtTime]];
    const node = document.createElement('section');
    node.className = 'card plus-comp'; node.style.marginTop = '14px';
    node.innerHTML = cardHead('Comparaison des périodes',`${fmtDayKey(a[0])} → ${fmtDayKey(a[1])} (${periodCount(daysA)}) · référence : ${fmtDayKey(b[0])} → ${fmtDayKey(b[1])} (${periodCount(daysB)})`) +
      '<div class="grid g-4">' + metrics.map(([label,x,y,format])=>kpi(label,format(x),`Réf. ${format(y)} · ${signed(x-y,format)} · ${y > 0 ? signed((x-y)/y,fmtPct) : 'variation % non calculable'}`)).join('') + '</div>' +
      '<div class="chart" data-comp style="margin-top:14px"></div><div class="legend"><span><i style="background:var(--accent)"></i>Période sélectionnée</span><span><i style="background:#aaa"></i>Référence (pointillée)</span></div><p class="muted">Mêmes filtres sur les deux périodes. La moyenne inclut tous les jours civils sélectionnés. Une absence dans l’archive ne prouve pas une absence d’écoute.</p>';
    el.append(node);
    const shared = Math.min(daysA,daysB), stride = Math.max(1,Math.ceil(shared/100));
    const labels = [], seriesA = [], seriesB = [];
    for (let i = 0; i < shared; i += stride) {
      const j = Math.min(shared,i+stride), sum = (m,k) => { let total=0; for(let d=i;d<j;d++) total+=m.get(shift(k,d))||0; return total; };
      labels.push(stride === 1 ? `Jour ${i+1}` : `Jours ${i+1}–${j}`);
      seriesA.push(sum(now.byDay,a[0])); seriesB.push(sum(old.byDay,b[0]));
    }
    lineChart($('[data-comp]',node),{labels,area:true,height:225,aria:'Temps comparé depuis le début de chaque période',series:[{name:'Sélection',values:seriesA},{name:'Référence',values:seriesB,color:'#aaa'}]});
    // Cible précisément la courbe de référence, sans dépendre de l’aire ou de la grille.
    const line = node.querySelectorAll('path.ln')[1];
    if (line) line.style.strokeDasharray = '6 5';
    if (daysA !== daysB) node.insertAdjacentHTML('beforeend',`<p class="muted">Graphique : ${periodCount(shared)} comparés depuis le début de chaque période. Les cartes couvrent les périodes entières.</p>`);
  }

  function methodology(c) {
    openModal('Comment c’est calculé ?',`<h3>Temps et écoutes</h3><p>${fmtDur(c.totalMs)} mesurés sur ${fmtInt(c.streams)} entrées Spotify retenues. On additionne la durée enregistrée dans tes fichiers ; on n’utilise pas la durée catalogue. Une entrée retenue compte pour une écoute.</p><h3>Skip et fin du titre</h3><p>Sur les morceaux de l’historique étendu, avant le seuil de durée : ${fmtInt(c.skips)} skips sur ${fmtInt(c.skipKnown)} issues identifiables (indicateur Spotify ou raison explicite de passage ou de fin). ${fmtInt(c.done)} fins naturelles sur ${fmtInt(c.endKnown)} raisons de fin renseignées. Les issues inconnues ne sont pas assimilées à un skip.</p><h3>Dates et découvertes</h3><p>Les regroupements utilisent ${esc(zone())}. Une découverte est la première occurrence connue avec les filtres de contenu, d’habitudes et de durée ; elle ne prouve pas que tu n’avais jamais écouté l’artiste avant l’archive. La moyenne de l’aperçu couvre le premier au dernier jour d’écoute retenu ; celle de la comparaison couvre chaque période entière.</p><h3>Spotify / YouTube Music</h3><p>La comparaison des sources ne mélange pas minutes Spotify et entrées Takeout. Les libellés de chaîne YouTube sont des indices, pas des identifiants d’artistes fiables.</p>`);
  }
  function openStory(c) {
    const body = openModal('Carte partageable · 1080 × 1920',`<form class="stack"><p>Choisis les éléments visibles sur ton image.</p>${[['streams','Nombre d’écoutes'],['time','Temps d’écoute'],['artist','Artiste n°1'],['track','Titre n°1']].map(([k,l])=>`<label class="switch" style="width:max-content"><input type="checkbox" name="${k}" checked>${l}</label>`).join('')}<button class="btn primary" style="width:max-content">Télécharger le PNG</button></form>`);
    $('form',body).onsubmit = e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget), canvas = document.createElement('canvas');
      canvas.width=1080; canvas.height=1920;
      const ctx=canvas.getContext('2d'); if (!ctx) { toast('Canvas indisponible.','err'); return; }
      ctx.fillStyle='#000'; ctx.fillRect(0,0,1080,1920);
      function line(s,y,font,color,max=920) {
        ctx.font=font; ctx.fillStyle=color;
        let chars=Array.from(String(s));
        if(ctx.measureText(chars.join('')).width>max){ let i=chars.length; while(i>0&&ctx.measureText(chars.slice(0,i).join('')+'…').width>max)i--; chars=chars.slice(0,i).concat('…'); }
        ctx.fillText(chars.join(''),80,y);
      }
      line('WRAPPED  /  SPOTIFY',155,'600 32px system-ui','#1DB954');
      line(S.demo ? 'Historique de démo' : 'Mon historique',285,'700 82px system-ui','#ededed');
      line(periodText(),365,'400 34px system-ui','#aaa');
      const cards = [['streams','Écoutes',fmtInt(c.streams)],['time','Temps écouté',fmtDur(c.totalMs)],['artist','Artiste n°1',c.artists[0]?.name || '—'],['track','Titre n°1',c.tracks[0]?.name || '—']].filter(([k])=>form.has(k));
      cards.forEach(([,label,value],i)=>{const y=475+i*300;ctx.strokeStyle='#252525';ctx.strokeRect(80,y,920,244);ctx.save();ctx.translate(26,0);line(label,y+75,'500 32px system-ui','#aaa',865);line(value,y+163,'600 58px system-ui',i?'#ededed':'#1DB954',865);ctx.restore();});
      line('WRAPPED ILLIMITÉ · selon les filtres actifs',1835,'500 25px system-ui','#aaa');
      canvas.toBlob(b => b ? exportDownload(b,'wrapped-story.png') : toast('Impossible de créer le PNG.','err'),'image/png');
    };
  }
  const overview = RENDERERS.overview;
  RENDERERS.overview = (el,c) => {
    overview(el,c);
    $('.kpi',el)?.classList.add('plus-hero');
    const toolbar = document.createElement('div'); toolbar.className='plus-stat-tools';
    toolbar.innerHTML='<button class="btn sm" data-plus="compare">Comparer à…</button><button class="btn sm ghost" data-plus="method">Comment c’est calculé ?</button><button class="btn sm" data-plus="story">Carte partageable</button>';
    $('.view-h',el).append(toolbar);
    toolbar.onclick = e => { const a=e.target.closest('[data-plus]')?.dataset.plus; if(a==='compare')openAdvanced(true); if(a==='method')methodology(c); if(a==='story')openStory(c); };
    comparison(el,c);
  };

  // Calendrier et heatmap → journal, avec navigation par date et pagination.
  function journal(c, opts) {
    const dates = [];
    let last = '';
    for (const p of c.F) {
      if (p._d === last || opts.weekday != null && p._w !== opts.weekday) continue;
      // Dernière date ajoutée seulement si une entrée correspond à la cellule horaire.
      if (opts.hour != null && !c.dayN.has(p._d)) continue;
      dates.push(p._d); last=p._d;
    }
    let selected=opts.date || dates.at(-1) || c.lastDay, limit=50;
    const body=openModal('Journal d’écoute',`<div class="toolbar"><button class="btn" data-before>‹ Jour précédent</button><label class="plus-label">Date<input class="input" data-jdate type="date" min="${esc(c.firstDay)}" max="${esc(c.lastDay)}" value="${esc(selected)}"></label><button class="btn" data-after>Jour suivant ›</button></div><p data-jstatus class="muted"></p><ol class="plus-journal"></ol><button class="btn hidden" data-jmore>Afficher 50 de plus</button>`);
    const input=$('[data-jdate]',body), status=$('[data-jstatus]',body), list=$('ol',body), more=$('[data-jmore]',body);
    function draw(){
      input.value=selected;
      formatter();
      const first=lowerBound(c.F,startOf(selected)), end=lowerBound(c.F,startOf(shift(selected,1)));
      const entries=c.F.slice(first,end).filter(p=>opts.hour==null||p._h===opts.hour);
      status.textContent=`${fmtDayKey(selected)} · ${fmtInt(entries.length)} écoutes · ${zone()}${opts.hour==null?'':` · ${pad2(opts.hour)}:00–${pad2(opts.hour+1)}:00`}`;
      list.innerHTML=entries.slice(0,limit).map(p=>`<li><time>${esc(prettyTime.format(p.ts))}</time><div><b>${esc(p.t)}</b><div class="muted">${esc(p.a)} · ${esc(fmtTime(p.ms))}</div></div></li>`).join('') || '<li>Aucune écoute pour ce créneau.</li>';
      more.classList.toggle('hidden',entries.length<=limit);
      $('[data-before]',body).disabled=!dates.some(k=>k<selected);
      $('[data-after]',body).disabled=!dates.some(k=>k>selected);
    }
    input.onchange=()=>{if(iso(input.value)){selected=input.value;limit=50;draw();}};
    $('[data-before]',body).onclick=()=>{const k=dates.filter(x=>x<selected).at(-1);if(k){selected=k;limit=50;draw();}};
    $('[data-after]',body).onclick=()=>{const k=dates.find(x=>x>selected);if(k){selected=k;limit=50;draw();}};
    more.onclick=()=>{limit+=50;draw();}; draw();
  }
  function interactiveCells(el,c,calendar){
    const cells=$$(calendar?'.cal .c':'.heat .c',el);
    let first;
    if(calendar && c.lastDay){const end=isoMs(c.lastDay);const d=new Date(end-364*DAY);first=shift(d.toISOString().slice(0,10),-((d.getUTCDay()+6)%7));}
    let hub=cells.findIndex(cell=>cell.dataset.tv&&!/^Aucune|^0 min$|^0 écoutes$/.test(cell.dataset.tv));
    if(hub<0)hub=0;
    const buttons=cells.map((cell,i)=>{
      const button=document.createElement('button'); button.type='button';button.className=cell.className;button.style.cssText=cell.style.cssText;
      Object.assign(button.dataset,cell.dataset);
      button.setAttribute('aria-label',`${cell.dataset.tt} : ${cell.dataset.tv}. Ouvrir le journal`);
      button.tabIndex=i===hub?0:-1;
      button.onclick=()=>journal(c,calendar?{date:shift(first,i)}:{weekday:Math.floor(i/24),hour:i%24});
      cell.replaceWith(button);return button;
    });
    buttons.forEach((button,i)=>button.onkeydown=e=>{
      const move=calendar?{ArrowRight:7,ArrowLeft:-7,ArrowDown:1,ArrowUp:-1}:{ArrowRight:1,ArrowLeft:-1,ArrowDown:24,ArrowUp:-24};
      if(!(e.key in move))return; e.preventDefault();
      const target=clamp(i+move[e.key],0,buttons.length-1);buttons[hub].tabIndex=-1;hub=target;buttons[hub].tabIndex=0;buttons[hub].focus();
    });
  }
  const timeline=RENDERERS.timeline, habits=RENDERERS.habits;
  RENDERERS.timeline=(el,c)=>{timeline(el,c);interactiveCells(el,c,true);};
  RENDERERS.habits=(el,c)=>{habits(el,c);interactiveCells(el,c,false);};

  // Les tendances utilisent la période filtrée, les absences utilisent la dernière date de l’archive.
  function listenProfile(c){
    const monthly = new Map(), previous = new Map(), returns = new Map(), trackHistory=new Map();
    const a=new Set(S.filters.exArtists),t=new Set(S.filters.exTracks);
    for(const p of c.plusScoped){
      if(p.k!==0||p.ms<S.filters.minSec*1000||!allowed(p,S.filters,a,t))continue;
      const key=trackKey(p), row=trackHistory.get(key)||{name:p.t,artist:p.a,n:0,last:0};row.n++;row.last=p.ts;trackHistory.set(key,row);
      const then=previous.get(p.a);previous.set(p.a,p.ts);
      if(p.ts<c.from||p.ts>=c.to)continue;
      if(!monthly.has(p._m))monthly.set(p._m,new Map());addTo(monthly.get(p._m),p.a,p.ms);
      if(then && p.ts-then>=180*DAY && (!returns.has(p.a)||returns.get(p.a).gap<p.ts-then))returns.set(p.a,{name:p.a,ts:p.ts,gap:p.ts-then});
    }
    const phases=[];
    for(const [month,map] of monthly){const leader=topN(map,1)[0];if(!leader)continue;const prev=phases.at(-1);if(prev?.name===leader.name&&shift(prev.end+'-01',32).slice(0,7)===month)prev.end=month;else phases.push({name:leader.name,start:month,end:month});}
    const anchor=activePlays().at(-1)?.ts||0;
    const forgotten=Array.from(trackHistory.values()).filter(r=>r.n>=5&&anchor-r.last>=180*DAY).sort((a,b)=>b.n-a.n||b.last-a.last);
    return {phases, forgotten, returns:Array.from(returns.values()).sort((a,b)=>b.ts-a.ts)};
  }
  const discovery = RENDERERS.discovery;
  RENDERERS.discovery = (el,c) => {
    discovery(el,c);
    const p = listenProfile(c), top5 = c.artists.slice(0,5).reduce((n,a)=>n+a.n,0);
    const list = (rows,fn) => rows.length ? `<ol class="plus-journal">${rows.slice(0,12).map(row=>`<li>${fn(row)}</li>`).join('')}</ol>` : '<p class="muted">Aucun résultat avec ces filtres.</p>';
    el.insertAdjacentHTML('beforeend',`<div class="grid g-2" style="margin-top:14px">
      ${kpi('Part des 5 artistes les plus écoutés',fmtPct(c.streams ? c.artists.slice().sort((a,b)=>b.n-a.n).slice(0,5).reduce((n,a)=>n+a.n,0)/c.streams : null),'Concentration par nombre d’écoutes')}
      ${kpi('Part des 5 artistes au top par durée',fmtPct(c.streams ? top5/c.streams : null),'Part de leurs écoutes dans le total')}
      <section class="card">${cardHead('Phases musicales','Artiste n°1 par mois, par temps d’écoute')}${list(p.phases.slice().reverse(),r=>`<span><b>${esc(r.name)}</b><br><span class="muted">${esc(fmtMonthKey(r.start))}${r.end===r.start?'':' → '+esc(fmtMonthKey(r.end))}</span></span>`)}</section>
      <section class="card">${cardHead('Grands retours','Artistes réécoutés sur la période après ≥ 180 jours')}${list(p.returns,r=>`<span><b>${esc(r.name)}</b><br><span class="muted">${esc(fmtDayKey(day(r.ts)))} · ${periodCount(Math.floor(r.gap/DAY))} depuis l’écoute précédente</span></span>`)}</section>
      <section class="card span-all">${cardHead('Titres oubliés','Au moins 5 écoutes connues, puis ≥ 180 jours sans écoute dans l’historique filtré hors dates')}${list(p.forgotten,r=>`<span><b>${esc(r.name)}</b> · ${esc(r.artist)}<br><span class="muted">${fmtInt(r.n)} écoutes · dernière : ${esc(fmtDayKey(day(r.last)))}</span></span>`)}</section>
    </div>`);
  };

  // Comparaison de volumes d’entrées : aucune durée supposée pour YouTube.
  const youtubeKey='plus.youtube.takeout.v1';
  function readYT(payload){
    if(!Array.isArray(payload))throw new Error('Choisis le JSON Takeout contenant une liste d’activités, pas le ZIP.');
    const rows=[];let ignored=0;
    for(const x of payload){
      if(!x||typeof x!=='object'){ignored++;continue;}
      const link=typeof x.titleUrl==='string'?x.titleUrl:'';
      let url;try{url=new URL(link);}catch{ignored++;continue;}
      const id=url.searchParams.get('v');
      const music=url.hostname==='music.youtube.com'||[x.header,...(Array.isArray(x.products)?x.products:[])].some(v=>typeof v==='string'&&v.trim().toLowerCase()==='youtube music');
      if(!music||url.protocol!=='https:'||!['music.youtube.com','www.youtube.com','youtube.com','m.youtube.com'].includes(url.hostname)||url.pathname!=='/watch'||!id||!/^[A-Za-z0-9_-]{11}$/.test(id)){ignored++;continue;}
      const ts=typeof x.time==='string'?Date.parse(x.time):NaN;
      const title=typeof x.title==='string'?x.title.replace(/^(watched|regardé(?:e)?|a regardé|vous avez regardé|écouté(?:e)?|listened to)\s+/iu,'').trim():'';
      const artist=String(Array.isArray(x.subtitles)?x.subtitles[0]?.name||'':'').replace(/\s*[-–]\s*Topic$/i,'').trim();
      if(Number.isFinite(ts)&&title)rows.push({ts,id,title,artist});else ignored++;
    }
    return {rows,ignored};
  }
  async function sourceCompare(c){
    const body=openModal('Spotify / YouTube Music',`<p>Importe ici l’historique Google Takeout en JSON pour comparer les plateformes sur les dates de l’aperçu. Cet import est séparé de la page YouTube Music et reste sur cet appareil.</p><div class="toolbar"><button class="btn" data-yt-pick>Importer le JSON Takeout</button><button class="btn ghost" data-yt-clear>Effacer la copie comparée</button><input type="file" accept=".json,application/json" hidden></div><p class="muted" role="status" data-yt-status></p><div data-yt-result></div>`);
    const input=$('input',body),status=$('[data-yt-status]',body), result=$('[data-yt-result]',body),pick=$('[data-yt-pick]',body),clear=$('[data-yt-clear]',body);
    let rows=[];
    function draw(){
      if(!rows.length){result.innerHTML='<p class="muted">Aucune entrée YouTube Music importée pour cette comparaison.</p>';return;}
      const [a,b]=c.plusBounds, from=startOf(a),to=startOf(shift(b,1));
      const groups=list=>{const m=new Map();for(const name of list){const k=normText(name).trim();if(!k||k==='inconnu')continue;const row=m.get(k)||{name,n:0};row.n++;m.set(k,row);}return m;};
      const sp=c.plusScoped.filter(p=>p.k===0&&p.ts>=from&&p.ts<to&&!S.filters.exArtists.includes(p.a)&&!S.filters.exTracks.includes(trackKey(p)));
      const f=advanced();
      const yt=rows.filter(p=>{if(p.ts<from||p.ts>=to)return false;if(f.days==='all'&&!f.start&&!f.end)return true;const d=day(p.ts);return acceptsHabit({ts:p.ts,_w:(new Date(isoMs(d)).getUTCDay()+6)%7},f);});
      const sg=groups(sp.map(p=>p.a)),yg=groups(yt.map(p=>p.artist));
      const rowsFor=(map,other,both)=>Array.from(map).filter(([k])=>other.has(k)===both).sort((a,b)=>b[1].n-a[1].n).slice(0,10);
      const list=(items,against)=>items.length?`<ol>${items.map(([k,r])=>`<li>${esc(r.name)} · ${fmtInt(r.n)}${against?' / '+fmtInt(against.get(k).n):''}</li>`).join('')}</ol>`:'<p class="muted">Aucun résultat.</p>';
      result.innerHTML=`<div class="grid g-2">${kpi('Entrées Spotify',fmtInt(sp.length),'Musique, hors seuil de durée')}${kpi('Entrées YouTube Music',fmtInt(yt.length),'Durée réelle non renseignée')}</div><h3>Libellés communs · Spotify / YouTube</h3>${list(rowsFor(sg,yg,true),yg)}<h3>Favoris propres à Spotify</h3>${list(rowsFor(sg,yg,false))}<h3>Favoris propres à YouTube Music</h3>${list(rowsFor(yg,sg,false))}<p class="muted">${esc(fmtDayKey(a))} → ${esc(fmtDayKey(b))} · mêmes jours et horaires. Aucun seuil de durée des deux côtés. Les exclusions de titres et d’artistes Spotify ne sont pas transposées à YouTube. Correspondances par nom normalisé, sans fusion des personnes homonymes ni correction des alias.</p>`;
    }
    pick.disabled=clear.disabled=true;
    try{const saved=await idbGet(youtubeKey);if(Array.isArray(saved))rows=saved;}catch{status.textContent='Stockage local indisponible.';}
    if(!body.isConnected)return;
    draw();pick.disabled=clear.disabled=false;
    pick.onclick=()=>input.click();
    clear.onclick=async()=>{if(!confirm('Effacer la copie YouTube Music utilisée pour cette comparaison ?'))return;try{await idbDel(youtubeKey);rows=[];status.textContent='Copie effacée.';draw();}catch(e){status.textContent=e.message;}};
    input.onchange=async()=>{
      const file=input.files[0];input.value='';if(!file)return;
      pick.disabled=clear.disabled=true;
      try{const data=readYT(JSON.parse((await file.text()).replace(/^\uFEFF/,'')));const index=new Map(rows.map(p=>[`${p.ts}:${p.id}`,p]));for(const p of data.rows)index.set(`${p.ts}:${p.id}`,p);rows=Array.from(index.values());let saved=true;try{await idbSet(youtubeKey,rows);}catch{saved=false;}status.textContent=`${fmtInt(data.rows.length)} entrées reconnues · ${fmtInt(data.ignored)} ignorées${saved?'':' · non sauvegardées'}. Seules les entrées explicitement identifiées comme YouTube Music sont retenues.`;draw();}catch(e){status.textContent=e.message||'Fichier illisible.';}finally{pick.disabled=clear.disabled=false;}
    };
  }
  const ov = RENDERERS.overview;
  RENDERERS.overview=(el,c)=>{ov(el,c);const button=document.createElement('button');button.className='btn sm';button.textContent='Comparer Spotify / YouTube';button.onclick=()=>void sourceCompare(c);$('.plus-stat-tools',el).append(button);};

  const oldWelcome=welcomeHTML;
  welcomeHTML=function(){return oldWelcome().replace('Ton historique Spotify, sans limite','Ton historique Spotify, sans limite');};
  // Le démarrage de index.html peut déjà avoir fini si le fichier JS a été chargé lentement.
  if ($('#view').getAttribute('aria-busy') !== 'true') { invalidate(); refreshYears(); syncFilterUI(); renderNav(); renderView(); }
})();
