/* D-Lish Radio — front-end. Only dependency: the official SoundCloud Widget API.
   SoundCloud-compliance rules baked in (see README "Compliance"):
   - nothing plays before the visitor's first tap (auto_play=false everywhere until then)
   - one visible widget, normal size, never muted, volume is never touched by script
   - no single-track repeat; a finished queue stops ("end of the set") instead of restarting
   - idle safeguard: after N minutes without interaction, pause + "Still listening?" (no auto-resume) */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const IC = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M6 5l9 7-9 7zM17 5h2v14h-2z"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M18 5l-9 7 9 7zM5 5h2v14H5z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M16 3h5v5l-2-2-4.5 4.5-1.4-1.4L17.6 4.6zM3 7h3.5c1.4 0 2.6.7 3.4 1.8l6.6 8.9c.4.5 1 .8 1.6.8H19l-2-2 1.4-1.4L22 18.6l-3.6 3.6L17 20.8l2-2h-.9c-1.3 0-2.5-.6-3.2-1.7L8.3 9.2C8 8.8 7.5 8.6 7 8.6H3zM3 17h4c.7 0 1.3-.3 1.7-.8l1.2-1.6 1.2 1.6-1.3 1.7c-.8 1-2 1.6-3.2 1.6H3z"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M18 16a3 3 0 0 0-2.4 1.2L8.9 13.5a3.2 3.2 0 0 0 0-3l6.7-3.7A3 3 0 1 0 15 5.5l-.1.6-6.5 3.6a3 3 0 1 0 0 4.6l6.5 3.6-.1.6A3 3 0 1 0 18 16z"/></svg>',
};

const S = { sort: 'newest', series: '', genre: '', mood: '', tag: '', q: '', shuffle: true };   // shuffle ON by default
let META, ALL = [], BY = new Map(), LIST = [];
let queue = [], qpos = -1, bag = [], hist = [];
let widget = null, ready = false, pending = null, cur = null, playing = false;
let sessionStarted = false;          // becomes true only on a visitor tap that starts playback
let wantPlay = false;                // we asked the widget to play (used by the load-failure watchdog)
let duration = 0, lastPos = 0, lastProgressAt = 0, lastFinish = 0, shown = 0, groupKey = '';
let loadToken = 0, skipsInRow = 0, setEnded = false;
const CHUNK = 60;
const LOAD_TIMEOUT = 25000;          // ms without playback starting after a requested auto-advance -> skip
let idleMs = 120 * 60000, lastInteraction = Date.now(), idleShown = false;

/* ---------- helpers ---------- */
const fmtT = ms => { ms = Math.max(0, ms | 0); const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const fmtD = d => d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Date unknown';
const fmtDL = d => d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
const plays = n => n == null ? '' : (n >= 1000 ? (n / 1000).toFixed(1).replace('.0', '') + 'k' : n) + ' plays';
let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2800); };
const hue = t => t.h != null ? t.h : 0;
const accent = t => t.a || `hsl(${hue(t)} 70% 60%)`;
const tabVisible = () => document.visibilityState === 'visible';

function art(t, cls = '') {
  if (t.c) return `<img class="${cls}" src="covers/${t.id}.webp" loading="lazy" decoding="async" width="400" height="400" alt="">`;
  return `<div class="fb ${cls}" style="--h:${hue(t)}"><i>${esc(t.t.charAt(0))}</i></div>`;
}

/* ---------- boot ---------- */
fetch('tracks.json').then(r => r.json()).then(d => {
  META = d.meta; ALL = d.tracks;
  if (META.idle_minutes > 0) idleMs = META.idle_minutes * 60000;
  ALL.forEach(t => { BY.set(t.id, t); t._q = (t.ft + ' ' + t.g.join(' ') + ' ' + t.tg.join(' ') + ' ' + t.m.join(' ')).toLowerCase(); });
  init();
}).catch(e => { $('#tracks').innerHTML = '<li class="empty">Could not load the track list. Please refresh.</li>'; console.error(e); });

function init() {
  $('#bPlay').innerHTML = IC.play;
  $('#bNext').innerHTML = IC.next; $('#bPrev').innerHTML = IC.prev; $('#bShuffle').innerHTML = IC.shuffle; $('#bShare').innerHTML = IC.share;
  const saved = localStorage.getItem('dl_shuffle'); S.shuffle = saved === null ? true : saved === '1'; syncShuffle();
  const prof = META.soundcloud_profile || 'https://soundcloud.com/space5-850693145';
  ['#scFollow', '#scCatalogue', '#footCatalogue'].forEach(s => { const a = $(s); if (a) a.href = prof; });

  // series shelf
  const sh = [{ name: '', label: 'All series', n: META.count }].concat(META.series.map(s => ({ name: s.name, label: s.name, n: s.n, first: s.first, last: s.last })));
  $('#series').innerHTML = sh.map(s => {
    const covers = ALL.filter(t => (!s.name || t.s === s.name)).sort((a, b) => b.c - a.c).slice(0, 3);
    const stack = covers.map((t, i) => t.c ? `<img src="covers/${t.id}.webp" loading="lazy" alt="" style="--i:${i}">` : `<div class="fb" style="--i:${i};--h:${hue(t)}"><i>${esc(t.t.charAt(0))}</i></div>`).join('');
    const range = s.first ? (s.first === s.last ? fmtD(s.first) : fmtD(s.first) + ' → ' + fmtD(s.last)) : 'The whole catalogue';
    return `<button class="scard${s.name === S.series ? ' on' : ''}" role="listitem" data-series="${esc(s.name)}"><span class="stack">${stack}</span><b>${esc(s.label)}</b><small>${s.n} tracks</small><small class="rng">${esc(range)}</small></button>`;
  }).join('');

  const chip = (kind, o) => `<button class="chip" data-${kind}="${esc(o.name)}">${esc(o.name)}<em>${o.n}</em></button>`;
  $('#genres').innerHTML = META.genres.map(o => chip('genre', o)).join('');
  $('#moods').innerHTML = META.moods.map(o => chip('mood', o)).join('');
  $('#tags').innerHTML = META.tags.map(o => chip('tag', o)).join('');
  $('#footMeta').textContent = `${META.count} tracks · latest drop ${fmtDL(META.latest)} (Europe/London) · build ${META.source_sha}`;

  bind();
  apply();
  // Deep link: cue the track but NEVER auto-play (no user gesture yet).
  const h = decodeURIComponent(location.hash.slice(1));
  if (h && BY.has(h)) selectTrack(BY.get(h), { auto: false, scroll: true });
  else setInitialIframe(ALL[0]);
  window.addEventListener('hashchange', () => { const id = decodeURIComponent(location.hash.slice(1)); if (BY.has(id) && (!cur || cur.id !== id)) selectTrack(BY.get(id), { auto: false, scroll: true }); });
  idleLoop();
}

/* ---------- filtering / sorting / list ---------- */
function apply() {
  const q = S.q.trim().toLowerCase(), words = q ? q.split(/\s+/) : [];
  LIST = ALL.filter(t => (!S.series || t.s === S.series) && (!S.genre || t.g.includes(S.genre)) && (!S.mood || t.m.includes(S.mood)) &&
    (!S.tag || t.tg.includes(S.tag)) && words.every(w => t._q.includes(w)));
  const by = {
    newest: (a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0), oldest: (a, b) => (a.d > b.d ? 1 : a.d < b.d ? -1 : 0),
    plays: (a, b) => (b.p ?? -1) - (a.p ?? -1) || (a.d < b.d ? 1 : -1), az: (a, b) => a.t.localeCompare(b.t),
  }[S.sort];
  if (S.sort !== 'newest') LIST = LIST.slice().sort(by);
  document.querySelectorAll('[data-series]').forEach(b => b.classList.toggle('on', b.dataset.series === S.series));
  document.querySelectorAll('[data-genre]').forEach(b => b.classList.toggle('on', b.dataset.genre === S.genre));
  document.querySelectorAll('[data-mood]').forEach(b => b.classList.toggle('on', b.dataset.mood === S.mood));
  document.querySelectorAll('[data-tag]').forEach(b => b.classList.toggle('on', b.dataset.tag === S.tag));
  document.querySelectorAll('#sort button').forEach(b => b.classList.toggle('on', b.dataset.sort === S.sort));
  const active = [S.series, S.genre, S.mood, S.tag, S.q.trim() && `“${S.q.trim()}”`].filter(Boolean);
  $('#setCount').textContent = `${LIST.length} track${LIST.length === 1 ? '' : 's'}`;
  $('#setDesc').textContent = active.length ? ' · ' + active.join(' + ') : ' · everything, ' + ({ newest: 'newest first', oldest: 'oldest first', plays: 'most played first', az: 'A–Z' })[S.sort];
  $('#clear').hidden = !active.length;
  $('#empty').hidden = LIST.length > 0;
  renderList();
}
function renderList() { $('#tracks').innerHTML = ''; shown = 0; groupKey = ''; more(); }
function more() {
  const ol = $('#tracks'), grouped = S.sort === 'newest' || S.sort === 'oldest';
  const counts = {};
  if (grouped) LIST.forEach(t => { const k = t.d.slice(0, 10); counts[k] = (counts[k] || 0) + 1; });
  let html = '';
  for (const t of LIST.slice(shown, shown + CHUNK)) {
    if (grouped) {
      const k = t.d.slice(0, 10);
      if (k !== groupKey) { groupKey = k; html += `<li class="drop" data-drop="${k}"><span><b>${fmtD(k)}</b> · ${counts[k]} track${counts[k] > 1 ? 's' : ''}</span><button class="mini-btn" data-playdrop="${k}">▶ Play this drop</button></li>`; }
    }
    html += `<li class="row${cur && cur.id === t.id ? ' now' : ''}" data-id="${t.id}" tabindex="0" role="button" aria-label="Play ${esc(t.t)}">
      <span class="art">${art(t)}<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></span>
      <span class="rt"><b>${esc(t.t)}</b><small>${esc(t.s)} · ${esc(t.g.slice(0, 2).join(', '))}</small></span>
      <span class="rm"><small>${plays(t.p)}</small><small>${fmtD(t.d)}</small></span>
      <button class="rshare" data-share="${t.id}" aria-label="Share ${esc(t.t)}">${IC.share}</button></li>`;
  }
  shown += CHUNK;
  ol.insertAdjacentHTML('beforeend', html);
}
const io = new IntersectionObserver(es => { if (es[0].isIntersecting && shown < LIST.length) more(); }, { rootMargin: '1200px' });

/* ---------- events ---------- */
function bind() {
  io.observe($('#sentinel'));
  const toggle = (key, v) => { S[key] = S[key] === v ? '' : v; apply(); };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-series],[data-genre],[data-mood],[data-tag],[data-sort],[data-share],[data-playdrop],.row');
    if (!el) return;
    if (el.dataset.share) { e.stopPropagation(); share(BY.get(el.dataset.share)); return; }
    if (el.dataset.playdrop) { const ids = LIST.filter(t => t.d.startsWith(el.dataset.playdrop)); startQueue(ids, 0, { shuffle: false }); return; }
    if (el.dataset.series !== undefined) return toggle('series', el.dataset.series);
    if (el.dataset.genre) return toggle('genre', el.dataset.genre);
    if (el.dataset.mood) return toggle('mood', el.dataset.mood);
    if (el.dataset.tag) return toggle('tag', el.dataset.tag);
    if (el.dataset.sort) { S.sort = el.dataset.sort; return apply(); }
    if (el.classList.contains('row')) { const i = LIST.findIndex(t => t.id === el.dataset.id); startQueue(LIST.map(t => t.id), i, { keepShuffle: true }); }
  });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('row')) { e.preventDefault(); e.target.click(); } });
  let qt; $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value; apply(); }, 140); });
  $('#clear').onclick = () => { Object.assign(S, { series: '', genre: '', mood: '', tag: '', q: '' }); $('#q').value = ''; apply(); };
  $('#playSet').onclick = () => startQueue(LIST.map(t => t.id), 0, { shuffle: false });
  $('#shuffleSet').onclick = () => startQueue(LIST.map(t => t.id), -1, { shuffle: true });
  bindFeatured();
  $('#shuffleAll').onclick = () => { ['series', 'genre', 'mood', 'tag', 'q'].forEach(k => S[k] = ''); $('#q').value = ''; apply(); startQueue(LIST.map(t => t.id), -1, { shuffle: true }); };
  $('#playNewest').onclick = () => { S.sort = 'newest'; ['series', 'genre', 'mood', 'tag', 'q'].forEach(k => S[k] = ''); $('#q').value = ''; apply(); startQueue(LIST.map(t => t.id), 0, { shuffle: false }); };
  $('#bShuffle').onclick = () => { S.shuffle = !S.shuffle; localStorage.setItem('dl_shuffle', S.shuffle ? '1' : '0'); bag = []; syncShuffle(); toast(S.shuffle ? 'Shuffle on' : 'Shuffle off — playing in order'); };
  const pp = () => {
    if (idleShown) return;
    if (!sessionStarted || !cur) { startQueue(queue.length ? queue : LIST.map(t => t.id), cur ? Math.max(0, queue.indexOf(cur.id)) : 0, { keepShuffle: true }); return; }
    if (widget && ready) widget.toggle();
  };
  $('#bPlay').onclick = pp;
  $('#bNext').onclick = () => { if (idleShown) return; if (!sessionStarted) { startFromHere(); return; } next(true); };
  $('#bPrev').onclick = () => { if (idleShown) return; if (!sessionStarted) { startFromHere(); return; } prev(); };
  $('#bShare').onclick = () => cur && share(cur);
  $('#bar').addEventListener('click', e => { if (!widget || !duration || idleShown) return; const r = e.currentTarget.getBoundingClientRect(); widget.seekTo(duration * Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))); });
  $('#bar').addEventListener('keydown', e => { if (!widget || idleShown) return; if (e.key === 'ArrowRight') widget.getPosition(p => widget.seekTo(p + 10000)); if (e.key === 'ArrowLeft') widget.getPosition(p => widget.seekTo(Math.max(0, p - 10000))); });
  $('#idleYes').onclick = () => { hideIdle(); lastInteraction = Date.now(); if (widget && ready) widget.play(); };
  $('#idleNo').onclick = () => { hideIdle(); lastInteraction = Date.now(); wantPlay = false; };
  // user-interaction tracking for the idle safeguard
  ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach(ev => window.addEventListener(ev, () => { lastInteraction = Date.now(); }, { passive: true, capture: true }));
}
function startFromHere() { // first tap on next/prev with nothing started: begin the set from the cued/first track
  const ids = LIST.map(t => t.id); const i = cur ? Math.max(0, ids.indexOf(cur.id)) : 0;
  startQueue(ids, i, { keepShuffle: true });
}
/* ---------- featured video card: silent visual loop only; a tap picks the featured track like any row ---------- */
function bindFeatured() {
  const fv = $('#featured'); if (!fv) return;
  const vid = fv.querySelector('video');
  if (vid) {
    vid.muted = true; vid.defaultMuted = true; vid.volume = 0;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => { if (calm.matches) { vid.removeAttribute('autoplay'); vid.pause(); } else if (vid.paused && tabVisible()) vid.play().catch(() => {}); };
    sync(); if (calm.addEventListener) calm.addEventListener('change', sync);
    document.addEventListener('visibilitychange', () => { if (!tabVisible()) vid.pause(); else sync(); });
  }
  fv.querySelectorAll('.fv-play').forEach(b => b.addEventListener('click', () => {
    const id = fv.dataset.trackId; let t = BY.get(id);
    if (!t) {   // not in the catalogue list: load its SoundCloud URL into the same widget
      const ttl = fv.dataset.trackTitle || 'Featured track';
      t = { id: id || 'featured', t: ttl, ft: ttl, s: 'D-Lish', g: [], tg: [], m: [], u: fv.dataset.trackUrl, d: '', p: null, a: null, c: 0, _q: ttl.toLowerCase() };
      BY.set(t.id, t);
    }
    const ids = ALL.map(x => x.id); if (!ids.includes(t.id)) ids.unshift(t.id);
    track('featured_video_click', t);
    startQueue(ids, ids.indexOf(t.id), { keepShuffle: true });
  }));
}

function syncShuffle() { $('#bShuffle').classList.toggle('on', S.shuffle); $('#bShuffle').setAttribute('aria-pressed', S.shuffle); }

/* ---------- queue (no looping) ---------- */
function reshuffle() { bag = queue.filter(id => !cur || id !== cur.id); for (let i = bag.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [bag[i], bag[j]] = [bag[j], bag[i]]; } }
function startQueue(ids, pos, o = {}) {
  if (!ids.length) return;
  sessionStarted = true; setEnded = false; skipsInRow = 0; queue = ids.slice();
  if (o.shuffle !== undefined) { S.shuffle = o.shuffle; localStorage.setItem('dl_shuffle', S.shuffle ? '1' : '0'); syncShuffle(); }
  hist = [];
  if (pos < 0) { bag = queue.slice(); for (let i = bag.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [bag[i], bag[j]] = [bag[j], bag[i]]; } const id = bag.pop(); qpos = queue.indexOf(id); selectTrack(BY.get(id), { auto: true }); }
  else { qpos = pos; bag = S.shuffle ? queue.filter((_, i) => i !== pos) : queue.slice(pos + 1); if (S.shuffle) for (let i = bag.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [bag[i], bag[j]] = [bag[j], bag[i]]; } selectTrack(BY.get(queue[pos]), { auto: true }); }
  queueNote();
}
function queueNote() {
  const left = S.shuffle ? bag.length : Math.max(0, queue.length - 1 - qpos);
  $('#queueNote').textContent = setEnded ? 'End of the set — press Shuffle everything to start a new one.' :
    `${queue.length} tracks${S.shuffle ? ' · shuffled' : ' · in order'} · ${left} to go · continuous play: the next track starts automatically`;
}
function endOfSet() { setEnded = true; wantPlay = false; playing = false; syncPlay(); queueNote(); toast('That’s the end of the set. Tap “Shuffle everything” for a new one.'); }
function next(manual) {
  if (!queue.length) queue = LIST.map(t => t.id);
  if (!queue.length) return;
  let id;
  if (S.shuffle) {
    if (!bag.length) { if (manual) { toast('End of the set — tap “Shuffle everything” for a new one.'); } else endOfSet(); return; }
    id = bag.pop(); qpos = queue.indexOf(id);
  } else {
    if (qpos + 1 >= queue.length) { if (manual) toast('End of the set — tap “Shuffle everything” for a new one.'); else endOfSet(); return; }
    qpos += 1; id = queue[qpos];
  }
  setEnded = false;
  selectTrack(BY.get(id), { auto: true, pushHist: true });
}
function prev() {
  if (hist.length) { const id = hist.pop(); qpos = queue.indexOf(id); selectTrack(BY.get(id), { auto: true, noHist: true }); }
  else if (widget) widget.seekTo(0);
}

/* ---------- track selection / widget ---------- */
function playerSrc(url) { return 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(url) + '&color=%23b8c4d6&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false'; }
function setInitialIframe(t) {
  const f = $('#sc'); if (f.src && f.src !== 'about:blank') return;
  f.src = playerSrc(t.u); attachWidget(f);
}
// analytics events (no-ops unless the visitor accepted analytics AND a GA4 ID is configured; see consent.js)
let evStarted = null; const ev30 = new Set();
function track(name, t) { if (window.dlTrack) window.dlTrack(name, { track_id: t.id, track_title: t.t, series: t.s }); }
function attachWidget(f) {
  const go = () => {
    widget = SC.Widget(f);
    widget.bind(SC.Widget.Events.READY, () => {
      if (!ready) {
        ready = true;
        widget.bind(SC.Widget.Events.PLAY, () => {
          sessionStarted = true;           // a play only ever starts from the visitor (our buttons need a tap; the widget's own button is a tap)
          if (cur && cur.id !== evStarted) { evStarted = cur.id; track('listen_start', cur); }
          playing = true; skipsInRow = 0; lastProgressAt = Date.now(); syncPlay();
          widget.getDuration(d => { duration = d; $('#tLen').textContent = fmtT(d); });
        });
        widget.bind(SC.Widget.Events.PAUSE, () => { playing = false; syncPlay(); });
        widget.bind(SC.Widget.Events.FINISH, () => {
          const n = Date.now(); if (n - lastFinish < 1500) return; lastFinish = n;
          playing = false; syncPlay();
          if (!sessionStarted) return;                       // never advance/auto-play before the first tap
          next(false);                                       // continuous play (default)
        });
        widget.bind(SC.Widget.Events.PLAY_PROGRESS, e => {
          const p = e.currentPosition || 0;
          if (p !== lastPos) { lastPos = p; lastProgressAt = Date.now(); }
          if (p >= 30000 && cur && !ev30.has(cur.id)) { ev30.add(cur.id); track('listen_30s', cur); }
          $('#barFill').style.width = (e.relativePosition * 100) + '%'; $('#tNow').textContent = fmtT(p);
        });
        if (SC.Widget.Events.ERROR) widget.bind(SC.Widget.Events.ERROR, () => recover('error'));
      }
      widget.getDuration(d => { duration = d; $('#tLen').textContent = fmtT(d); });
      if (pending) { const p = pending; pending = null; loadInWidget(p.t, p.auto); }
    });
  };
  if (window.SC && SC.Widget) go(); else window.addEventListener('load', go);
}
function loadInWidget(t, auto) {
  $('#barFill').style.width = '0%'; $('#tNow').textContent = '0:00'; duration = 0; $('#tLen').textContent = '0:00'; lastPos = 0;
  wantPlay = !!auto;
  widget.load(t.u, { auto_play: auto, color: '#b8c4d6', hide_related: true, show_comments: false, show_user: true, show_reposts: false, show_teaser: false, visual: false,
    callback: () => { if (auto) { widget.play(); armLoadWatchdog(t); } } });
  if (auto) armLoadWatchdog(t);
}
/* Load-failure recovery: if a track we asked to play hasn't started (or stalls) we skip to the next one —
   only while the visitor's session is active, the tab is visible, and no idle prompt is open. */
function armLoadWatchdog(t) {
  const tok = ++loadToken, started = Date.now();
  clearTimeout(armLoadWatchdog.t);
  const check = () => {
    if (tok !== loadToken || cur !== t) return;
    if (playing && Date.now() - lastProgressAt < 45000) { armLoadWatchdog.t = setTimeout(check, 10000); return; }   // healthy; keep watching for stalls
    if (Date.now() - started < LOAD_TIMEOUT && !(playing && Date.now() - lastProgressAt >= 45000)) { armLoadWatchdog.t = setTimeout(check, 5000); return; }
    recover('timeout');
  };
  armLoadWatchdog.t = setTimeout(check, LOAD_TIMEOUT);
}
function recover(reason) {
  if (!sessionStarted || idleShown || setEnded) return;
  if (!tabVisible()) { setTimeout(() => recover(reason), 15000); return; }   // wait until the visitor is looking again
  if (playing && reason !== 'timeout') return;
  if (++skipsInRow > 3) { wantPlay = false; toast('Couldn’t load the next tracks — tap ▶ to try again'); return; }
  toast('Skipping a track that didn’t load…');
  next(false);
}

function selectTrack(t, o = {}) {
  if (!t) return;
  if (cur && cur.id !== t.id && !o.noHist) hist.push(cur.id);
  cur = t; $('#deck').classList.add('started'); showDeck(t);
  if (!queue.length) { queue = LIST.map(x => x.id); qpos = queue.indexOf(t.id); bag = queue.slice(qpos + 1); }
  history.replaceState(null, '', '#' + t.id);
  const f = $('#sc');
  const auto = !!o.auto && sessionStarted;
  if (!f.src || f.src === 'about:blank') { f.src = playerSrc(t.u); attachWidget(f); pending = auto ? { t, auto } : null; return markNow(t, o); }
  if (!ready) { pending = { t, auto }; return markNow(t, o); }
  loadInWidget(t, auto);
  markNow(t, o);
}
function markNow(t, o) {
  document.querySelectorAll('.row.now').forEach(r => r.classList.remove('now'));
  let row = document.querySelector(`.row[data-id="${t.id}"]`);
  if (!row && o.scroll) {
    const i = LIST.findIndex(x => x.id === t.id);
    if (i >= 0) { while (shown <= i) more(); row = document.querySelector(`.row[data-id="${t.id}"]`); }
  }
  if (row) { row.classList.add('now'); if (o.scroll) setTimeout(() => row.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80); }
}
function showDeck(t) {
  $('#label').innerHTML = t.c ? art(t, 'lab-img') : `<div class="fb big" style="--h:${hue(t)}"><span>${esc(t.t)}</span></div>`;
  $('#npTitle').textContent = t.t;
  $('#npEyebrow').textContent = playing ? 'Now spinning' : 'Cued up';
  $('#npSub').textContent = `${t.s} · ${fmtD(t.d)}${t.p != null ? ' · ' + plays(t.p) : ''}`;
  $('#npChips').innerHTML = t.g.slice(0, 3).map(g => `<button class="chip" data-genre="${esc(g)}">${esc(g)}</button>`).join('') + t.m.map(m => `<button class="chip mood" data-mood="${esc(m)}">${esc(m)}</button>`).join('');
  $('#scLink').href = t.u;
  document.documentElement.style.setProperty('--ac', accent(t));
  document.title = `${t.t} · D-Lish Radio`;
  document.querySelectorAll('#npChips .chip').forEach(c => c.classList.toggle('on', c.dataset.genre === S.genre || c.dataset.mood === S.mood));
  if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = new MediaMetadata({ title: t.t, artist: 'D-Lish', album: t.s, artwork: t.c ? [{ src: new URL(`covers/${t.id}.webp`, location.href).href, sizes: '400x400', type: 'image/webp' }] : [] }); } catch (e) {} }
}
function syncPlay() {
  $('#bPlay').innerHTML = playing ? IC.pause : IC.play;
  $('#platter').classList.toggle('spin', playing); $('#deck').classList.toggle('playing', playing);
  document.body.classList.toggle('is-playing', playing);
  if (cur) $('#npEyebrow').textContent = playing ? 'Now spinning' : 'Cued up';
}

/* ---------- idle safeguard ---------- */
function showIdle() { idleShown = true; $('#idle').hidden = false; $('#idleYes').focus(); }
function hideIdle() { idleShown = false; $('#idle').hidden = true; }
function idleLoop() {
  setInterval(() => {
    if (idleShown || !playing) return;
    if (Date.now() - lastInteraction >= idleMs) { if (widget && ready) widget.pause(); wantPlay = false; showIdle(); }
  }, 15000);
}

function shareUrl(t) { const base = META.base_url; return base ? `${base}/t/${t.id}/` : new URL('#' + t.id, location.href).href; }
async function share(t) {
  const url = shareUrl(t), data = { title: `${t.t} — D-Lish`, text: `Listen to “${t.t}” by D-Lish on D-Lish Radio`, url };
  try { if (navigator.share && matchMedia('(pointer:coarse)').matches) { await navigator.share(data); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link copied — paste it anywhere'); }
  catch (e) { prompt('Copy this link:', url); }
}
})();
