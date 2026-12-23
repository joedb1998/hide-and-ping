{
  const $ = id => document.getElementById(id), body = document.body;
  const store = { get(k) { try { return localStorage.getItem('hp_' + k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('hp_' + k) : localStorage.setItem('hp_' + k, v); } catch {} } };
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const mmss = s => { s = Math.max(0, Math.ceil(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
  const RED = '#e5361f', BLUE = '#1b56e0';
  let S = null, sim = null, ws = null, offset = 0, pos = null, posErr = '', mates = [], near = [], want = null, tries = 0;
  const now = () => Date.now() + offset;
  const isHost = () => S && S.host === S.me.id;

  const App = window.HPApp; let appGame = '';   // the Android app, when the page runs inside it

  /* ---- connection ---- */
  const send = m => sim ? sim.send(m) : ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
  function connect(first) {
    want = first; if (ws) { ws.onclose = null; ws.close(); }
    const sock = ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws');
    sock.onopen = () => { tries = 0; $('net').hidden = true; sock.send(JSON.stringify(want)); if (pos) sendPos(true); };
    sock.onmessage = e => got(JSON.parse(e.data));
    sock.onclose = () => {
      const tok = store.get('tok'), c = store.get('room'); if (!want) return;
      $('net').hidden = false; if (S && tok) want = { t: 'resume', code: c, token: tok };
      setTimeout(() => want && ws === sock && connect(want), Math.min(5000, 600 * 2 ** tries++));
    };
  }
  function reset(text) {
    if (App && appGame) App.stop(); appGame = '';
    if (sim) sim.stop(); sim = null; want = null; if (ws) { ws.onclose = null; ws.close(); ws = null; }
    if (S) store.set('tok', null); S = null; mates = []; near = []; stopGps(); clearMap(); screen('home'); $('net').hidden = true; $('homenote').textContent = text || '';
    if (location.hash) history.replaceState(null, '', location.pathname);
  }
  function got(m) {
    if (m.t === 'state') {
      const was = S; offset = m.now - Date.now(); S = m;
      if (!sim) { store.set('tok', m.me.token); store.set('room', m.code); if (App && appGame !== m.me.token) App.play(m.code, appGame = m.me.token); }
      if (!was || was.phase !== m.phase) phase(was); render();
    } else if (m.t === 'error') {
      if (m.code === 'gone') reset(m.text); else if (!S) { reset(m.text); } else toast(m.text);
    } else if (m.t === 'left') reset(m.text);
    else if (m.t === 'mates') { mates = m.list; drawLive(); }
    else if (m.t === 'near') { near = m.list; drawLive(); }
    else if (m.t === 'event') event(m);
  }
  function event(m) {
    const buzz = { ping: [250, 100, 250], start: [600], seek: [300, 100, 300, 100, 600], end: [800], caught: [200], stray: [200], close: [500, 150, 500, 150, 500] }[m.kind];
    if (buzz && navigator.vibrate) try { navigator.vibrate(buzz); } catch {}
    if (m.kind === 'ping') { beep(880, 2); $('flash').classList.remove('go'); void $('flash').offsetWidth; $('flash').classList.add('go'); toast(S && S.me.role === 'seeker' ? 'Ping! Hiders are on the map' : 'Ping! The seeker was in the red circle'); return; }
    if (m.kind === 'close') { beep(1040, 4); $('pocket').hidden = true; if ($('menu').open) $('menu').close(); return; }
    if (m.kind === 'seek' || m.kind === 'end') beep(520, 3); else if (m.kind === 'caught') beep(330, 1);
    if (m.text) toast(m.text, m.long && 9000);
  }
  let audio; const unlock = () => { try { audio = audio || new (window.AudioContext || webkitAudioContext)(); audio.resume(); } catch {} };
  function beep(f, n) { if (audio) for (let i = 0; i < n; i++) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .22; o.frequency.value = f; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .18); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .2); } }
  let tt; function toast(t, ms) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(tt); tt = setTimeout(() => el.hidden = true, ms || 3500); }

  /* ---- GPS and keeping the screen awake ---- */
  let watch = null, lastSent = 0, lock = null;
  function startGps() {
    if (watch != null || sim && !sim.real) return;
    if (!navigator.geolocation || !isSecureContext) { posErr = 'GPS needs the https:// link. Open the game from the link the host shared.'; return; }
    watch = navigator.geolocation.watchPosition(p => { pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; const had = posErr; posErr = ''; if (sim) sim.gps(pos); else sendPos(); drawMe(); if (had) render(); },
      e => { if (sim && e.code !== 1) return; posErr = e.code === 1 ? 'Location is blocked. ' + (App ? 'Allow it for Hide and Ping in your phone settings.' : 'Allow location for this site in your browser settings, then reload.') : 'Looking for GPS. Being outdoors helps.'; if (S) render(); },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }
  function stopGps() { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; pos = null; posErr = ''; if (lock) lock.release().catch(() => {}); lock = null; }
  function sendPos(force) { const t = Date.now(); if (pos && (force || t - lastSent > 1500)) { lastSent = t; send({ t: 'pos', ...pos }); } }
  async function awake() { if (lock || sim && !sim.real || !S || document.hidden || !navigator.wakeLock) return; try { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => lock = null; } catch {} }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S) { awake(); if (!sim && ws && ws.readyState > 1) connect({ t: 'resume', code: store.get('room'), token: store.get('tok') }); } });
  setInterval(() => sendPos(), 5000);

  /* ---- map ---- */
  let map, base, areaL, meL, accL, live, intelL, mode = 'circle', pts = [], drawn = '', centred = false;
  // The real map is drawn on the phone from map data, so it stays sharp on any screen. Picture tiles are the backup.
  const bigger = v => typeof v === 'number' ? v * 1.3 : Array.isArray(v) && v[0] === 'interpolate' ? v.map((x, i) => i > 3 && i % 2 === 0 ? bigger(x) : x) : v;
  const script = src => new Promise((ok, no) => { const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = no; document.head.append(el); });
  let drawing;
  const sharpStyle = () => drawing = drawing || (async () => {
    if (window.TILE_URL || !document.createElement('canvas').getContext('webgl2')) throw 0;
    const [style] = await Promise.all([fetch('https://tiles.openfreemap.org/styles/liberty').then(r => r.ok ? r.json() : Promise.reject()), script('maplibre-4.7.1/maplibre-gl.js').then(() => script('maplibre-4.7.1/leaflet-maplibre-gl.js'))]);
    for (const l of style.layers) if (l.layout && l.layout['text-field']) {
      if (!/shield/.test(l.id)) l.layout['text-size'] = bigger(l.layout['text-size'] || 16);
      if (/^highway-name/.test(l.id)) { l.minzoom = Math.max(12, (l.minzoom || 13) - 1); l.paint = { ...l.paint, 'text-color': '#2b2822', 'text-halo-color': '#fff', 'text-halo-width': 2 }; }
    }
    return style;
  })().catch(e => { drawing = null; throw e; });
  function realMap() {
    const g = L.layerGroup().addTo(map), late = new Promise((_, no) => setTimeout(no, 9000));
    Promise.race([sharpStyle(), late]).then(style => base === g && g.addLayer(L.maplibreGL({ style, attributionControl: { customAttribution: '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' } })))
      .catch(() => base === g && !g.getLayers().length && g.addLayer(L.tileLayer(window.TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 20, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' })));
    return g;
  }
  function initMap() {
    if (!map) {
      map = L.map('map', { zoomControl: false, doubleClickZoom: false, zoomSnap: .25, maxZoom: 20 }).setView([53.8, -1.55], 13);
      areaL = L.featureGroup().addTo(map); intelL = L.layerGroup().addTo(map); live = L.layerGroup().addTo(map); map.on('click', tap);
    }
    if (!base) {
      if (sim) map.setView(sim.origin, 15.5);
      if (sim && !sim.real) { base = sim.layer(map); map.attributionControl.setPrefix(false).addAttribution(''); }
      else base = realMap();
    }
  }
  function clearMap() { if (!map) return; for (const l of [areaL, intelL, live]) l.clearLayers(); for (const l of [base, meL, accL]) if (l) l.remove(); base = meL = accL = null; drawn = ''; centred = false; pts = []; mode = 'circle'; }
  function tap(e) {
    if (!S) return; const p = { lat: e.latlng.lat, lng: e.latlng.lng };
    if (S.phase === 'lobby') {
      if (!isHost()) return;
      if (mode === 'circle') setCircle(p); else { if (pts.length < 40) pts.push(p); sendPoly(); }
    } else if (sim) sim.walk(p);
  }
  const R = () => { const v = 50 * Math.pow(60, $('radius').value / 100); return v < 500 ? Math.round(v / 10) * 10 : Math.round(v / 50) * 50; };
  const setCircle = (p, r = R()) => send({ t: 'area', area: { type: 'circle', ...p, r } });
  function sendPoly() { send({ t: 'area', area: pts.length >= 3 ? { type: 'poly', pts } : null }); drawArea(); }
  function drawArea() {
    if (!S || !map) return; const key = JSON.stringify([S.area, pts, mode, S.phase]); if (key === drawn) return;
    const prev = drawn; drawn = key; areaL.clearLayers(); const st = { color: '#1c1a17', weight: 4, fillColor: '#ffd02e', fillOpacity: S.phase === 'lobby' ? .14 : 0, smoothFactor: 0, interactive: false }, a = S.area;
    if (a) {
      const ring = a.type === 'circle' ? Array.from({ length: 72 }, (_, i) => { const q = Game.shift(a, a.r * Math.cos(i * Math.PI / 36), a.r * Math.sin(i * Math.PI / 36)); return [q.lat, q.lng]; }) : a.pts.map(p => [p.lat, p.lng]);
      const world = [[85, -720], [85, 720], [-85, 720], [-85, -720]];
      L.polygon([world, ring], { stroke: false, smoothFactor: 0, fillColor: '#1c1a17', fillOpacity: S.phase === 'lobby' ? .1 : .22, interactive: false }).addTo(areaL);
      const edge = (a.type === 'circle' ? L.circle(a, { ...st, radius: a.r }) : L.polygon(ring, st)).addTo(areaL); areaBounds = edge.getBounds();
    } else areaBounds = null;
    if (mode === 'poly' && S.phase === 'lobby' && isHost()) pts.forEach(p => L.circleMarker(p, { radius: 7, color: '#fff', weight: 2, fillColor: RED, fillOpacity: 1, interactive: false }).addTo(areaL));
    if (areaBounds && (!prev || a.type === 'circle' && S.phase === 'lobby' && !map.getBounds().contains(areaBounds) || S.phase !== 'lobby' && prev.includes('"lobby"'))) fitArea();
  }
  let areaBounds = null;
  function fitArea() { if (areaBounds) { map.invalidateSize(); const g = S.phase !== 'lobby'; map.fitBounds(areaBounds, { animate: false, paddingTopLeft: [20, g ? 105 : 20], paddingBottomRight: [20, g ? $('dock').parentNode.offsetHeight + 10 : 20] }); } }
  const tag = (name, small, c) => L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="pinm" style="--c:${c}"><b>${esc(name)}${small ? `<small>${esc(small)}</small>` : ''}</b></div>` });
  const dot = (c, n) => L.divIcon({ className: 'dot', iconSize: [n, n] });
  function drawMe() {
    const p = sim ? sim.where() : pos; if (!p || !map || !S) return;
    const c = S.me.role === 'seeker' ? RED : BLUE;
    if (!meL) { meL = L.marker(p, { icon: dot(c, 22), zIndexOffset: 1000, interactive: false }).addTo(map); accL = L.circle(p, { radius: 1, stroke: false, fillOpacity: .15, interactive: false }).addTo(map); if (!S.area && !centred) map.setView(p, 16, { animate: false }); centred = true; }
    meL.setLatLng(p); meL.getElement().style.setProperty('--c', c); accL.setLatLng(p).setRadius(sim && !sim.following() ? 1 : pos ? pos.acc : 1).setStyle({ fillColor: c });
  }
  function drawLive() {
    if (!map || !S) return; live.clearLayers();
    if (S.phase === 'seeking' && S.me.role === 'seeker') mates.forEach(p => L.marker(p, { icon: tag(p.name, 'seeker', '#8c1f10'), interactive: false }).addTo(live));
    if (S.phase === 'seeking') near.forEach(p => L.marker(p, { icon: tag(p.name, 'in sight', p.seeker ? RED : BLUE), interactive: false }).addTo(live));
  }
  function drawIntel() {
    intelL.clearLayers(); const i = S.intel; if (!i && !S.strays.length) return;
    const ago = t => { const s = Math.max(0, Math.round((now() - t) / 1000)); return s < 5 ? 'just now' : s < 60 ? s + 's ago' : Math.floor(s / 60) + 'm ago'; };
    if (i && (!i.until || now() < i.until)) for (const p of i.list) {
      if (S.me.role === 'seeker') { if (!S.strays.some(s => s.id === p.id)) L.marker(p, { icon: tag(p.name, ago(i.at - (p.age > 20 ? p.age * 1000 : 0)) + (p.age > 20 ? ', weak signal' : ''), BLUE), interactive: false }).addTo(intelL); }
      else { L.circle(p, { radius: p.r, color: RED, weight: 3, fillColor: RED, fillOpacity: .25, interactive: false }).addTo(intelL); L.marker(p, { icon: tag(p.name, 'was near here', RED), interactive: false }).addTo(intelL); }
    }
    for (const p of S.strays) L.marker(p, { icon: tag(p.name, 'out of area, ' + ago(p.at), '#7a2bb0'), interactive: false }).addTo(intelL);
  }

  /* ---- screens ---- */
  function screen(s) {
    document.documentElement.style.removeProperty('--dock');
    body.dataset.screen = s; $('home').hidden = s !== 'home'; $('play').hidden = s === 'home'; $('lobby').hidden = s !== 'lobby'; $('hud').hidden = s !== 'game'; $('over').hidden = true;
    if (s === 'home') { $('pocket').hidden = true; for (const d of ['menu', 'invite']) if ($(d).open) $(d).close(); }
  }
  function phase(was) {
    screen(S.phase === 'lobby' ? 'lobby' : 'game'); initMap(); map.invalidateSize(); dockKey = '';
    if (!was) { startGps(); if (S.area && S.area.type === 'poly' && isHost()) { mode = 'poly'; pts = S.area.pts.slice(); } }
    awake(); if (S.phase === 'ended' || S.phase === 'lobby') { $('pocket').hidden = true; if ($('menu').open) $('menu').close(); } else if ($('invite').open) $('invite').close();
    if (S.phase === 'hiding' && sim) toast((S.me.role === 'seeker' ? 'You are the seeker. Wait for the count. ' : 'You are hiding. ') + (sim.real ? 'Walk for real, or tap the map to pretend.' : 'Tap the map to walk.'), 6000);
  }
  function render() {
    if (!S) return; drawArea(); drawMe();
    if (S.phase === 'lobby') lobby(); else if (S.phase === 'ended') ended(); else { drawIntel(); hud(); } drawLive();
  }
  const sec = l => l.map(n => [n, n < 60 ? n + ' seconds' : n % 3600 === 0 ? n / 3600 + (n === 3600 ? ' hour' : ' hours') : n / 60 + (n === 60 ? ' minute' : ' minutes')]);
  const SETS = [
    ['seekers', 'Seekers', () => Array.from({ length: Math.max(1, Math.min(20, S.players.length - 1), S.settings.seekers) }, (_, i) => [i + 1, i + 1])],
    ['pingSec', 'Ping every', () => sec([...(sim ? [20] : []), 30, 60, 120, 180, 300, 600, 900])],
    ['hideSec', 'Time to hide', () => sec([...(sim ? [15] : []), 30, 60, 120, 180, 300, 600])],
    ['gameSec', 'Game length', () => sec([300, 600, 900, 1200, 1800, 2700, 3600, 5400, 7200])],
    ['showSec', 'Seekers see hiders for', () => [[0, 'Until next ping'], ...sec([15, 30, 60, 120])]],
    ['hintSec', 'Hiders see seeker for', () => sec([5, 8, 10, 20, 30, 60])],
    ['fuzz', 'Hiders see seeker', () => [[0, 'Exactly'], [30, 'Within 30 m'], [60, 'Within 60 m'], [75, 'Within 75 m'], [150, 'Within 150 m'], [300, 'Within 300 m']]],
    ['range', 'Code pops up within', () => [5, 10, 15, 20, 30, 50].map(n => [n, n + ' m'])],
    ['caught', 'When caught', () => [['out', 'Out of the game'], ['join', 'Become a seeker']]]
  ];
  $('sets').innerHTML = SETS.map(([k, l]) => `<label for="s_${k}">${l}<select id="s_${k}"></select></label>`).join('');
  for (const [k] of SETS) $('s_' + k).onchange = e => send({ t: 'settings', set: { [k]: k === 'caught' ? e.target.value : +e.target.value } });
  let selKey = '';
  function lobby() {
    const h = isHost(), n = S.players.length, s = S.settings;
    $('code').textContent = sim ? 'Practice' : S.code; $('share').hidden = !!sim;
    $('areabox').hidden = !h; $('mcircle').setAttribute('aria-pressed', mode === 'circle'); $('mpoly').setAttribute('aria-pressed', mode === 'poly'); $('circlebox').hidden = mode !== 'circle'; $('polybox').hidden = mode !== 'poly';
    if (S.area && S.area.type === 'circle' && document.activeElement !== $('radius')) $('radius').value = 100 * Math.log(S.area.r / 50) / Math.log(60);
    const r = S.area && S.area.type === 'circle' ? S.area.r : R(); $('rlabel').textContent = r >= 1000 ? (r * 2 / 1000).toFixed(1) + ' km across' : r * 2 + ' m across'; $('plabel').textContent = pts.length < 3 ? `${3 - pts.length} more to go.` : pts.length + ' corners.';
    $('phead').textContent = n + (n === 1 ? ' player' : ' players');
    $('people').innerHTML = S.players.map(p => `<li><b>${esc(p.name)}${p.id === S.me.id ? ' (you)' : ''}<small>${[p.id === S.host && 'Host', !p.online ? 'Disconnected' : p.gps ? 'GPS ready' : 'Waiting for GPS'].filter(Boolean).join(', ')}</small></b>${h ? `<button data-pick="${p.id}" class="${p.pick ? 'on' : ''}" aria-pressed="${p.pick}">${p.pick ? 'Seeker' : 'Make seeker'}</button>${p.id !== S.me.id ? `<button data-kick="${p.id}" aria-label="Remove ${esc(p.name)}">Remove</button>` : ''}` : p.pick ? '<button class="on" disabled>Seeker</button>' : ''}</li>`).join('');
    const key = JSON.stringify([s, n, h]); if (key !== selKey) { selKey = key; for (const [k, , o] of SETS) { const el = $('s_' + k), list = o(); if (!list.some(x => x[0] === s[k])) list.push([s[k], String(s[k])]); el.innerHTML = list.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); el.value = s[k]; el.disabled = !h; } }
    const picks = S.players.filter(p => p.pick).length, nog = S.players.filter(p => !p.gps).map(p => p.name);
    $('start').hidden = !h; $('start').disabled = n < 2 || !S.area || s.seekers >= n;
    $('startnote').textContent = posErr || (!h ? 'Waiting for the host to start.' : n < 2 ? 'Invite at least one more player.' : !S.area ? 'Set the play area on the map.' : s.seekers >= n ? 'Too many seekers for this many players.' : nog.length ? 'No GPS yet: ' + nog.join(', ') : picks < s.seekers ? (s.seekers - picks) + (s.seekers - picks === 1 ? ' seeker' : ' seekers') + ' will be picked at random.' : 'Everyone is ready.');
  }
  const alive = () => S.players.filter(p => p.first === 'hider' && !p.caughtAt).length;
  let dockKey = '';
  function hud() {
    const sk = S.me.role === 'seeker', out = S.me.caughtAt && !sk, hiding = S.phase === 'hiding';
    document.documentElement.style.setProperty('--role', sk ? RED : out ? '#4a463c' : BLUE);
    $('role').textContent = out ? "You're caught" : sk ? (hiding ? 'Count!' : 'Seek!') : hiding ? 'Go hide!' : 'Stay hidden';
    const a = alive(); $('sub').textContent = a + (a === 1 ? ' hider left' : ' hiders left') + (S.endsAt ? ', ' + mmss((S.endsAt - now()) / 1000) + ' to go' : '');
    clock();
    const key = [S.me.role, !!S.me.caughtAt, S.phase, S.me.pin].join();
    if (key !== dockKey) {
      dockKey = key;
      const menu = '<button id="menubtn" class="fix menu">Menu</button>';
      $('dock').innerHTML = hiding ? `<div class="row"><p>${sk ? 'Stay put and no peeking. You can move when the timer ends.' : 'Get out of sight, inside the marked area.'}</p>${menu}</div>`
        : sk ? `<div class="row"><p>Tagged someone? Type their catch code.</p>${menu}</div><form id="cform" class="row"><input id="cpin" inputmode="numeric" maxlength="3" autocomplete="off" placeholder="3 digits" aria-label="Catch code"><button class="red">Catch</button></form>`
        : out ? `<div class="row"><p>Good run. Head back to the start and wait for the others.</p>${menu}</div>`
        : (S.me.pin ? `<div class="big" role="alert"><p>Seeker close! If you're tagged, let them type this in.</p><b>${esc(S.me.pin)}</b></div>` : `<p>Your catch code pops up here when a seeker is within ${S.settings.range} m.</p>`) + `<div class="row"><button id="igot" class="blue hold"><i></i><span>Hold if you're caught</span></button>${menu}</div>`;
      $('menubtn').onclick = () => { $('endgame').hidden = !isHost(); $('menu').showModal(); };
      if ($('cform')) $('cform').onsubmit = e => { e.preventDefault(); const v = $('cpin').value.trim(); if (v.length === 3) { send({ t: 'catch', pin: v }); $('cpin').value = ''; $('cpin').blur(); } else toast('Catch codes have 3 digits.'); };
      if ($('igot')) hold($('igot'), () => send({ t: 'caught' }));
      $('dock').parentNode.classList.toggle('alert', !!S.me.pin && !out && !hiding);
      document.documentElement.style.setProperty('--dock', $('dock').parentNode.offsetHeight + 'px');
    }
    const w = posErr || (S.me.outAt && !out ? (sk ? 'You are outside the play area.' : 'You are outside the play area. Get back in or seekers will see you.') : ''); $('warn').textContent = w; $('warn').hidden = !w;
  }
  function clock() {
    if (!S || S.phase !== 'hiding' && S.phase !== 'seeking') return;
    const hiding = S.phase === 'hiding', end = hiding ? S.hideEnds : Math.min(S.nextPing, S.endsAt), left = (end - now()) / 1000, len = hiding ? S.settings.hideSec : S.settings.pingSec;
    const l = hiding ? 'Seekers go in' : S.endsAt <= S.nextPing ? 'Game ends in' : 'Next ping'; $('tl').textContent = l; $('tv').textContent = mmss(left); $('bar').style.width = Math.max(0, Math.min(100, 100 - left / len * 100)) + '%';
    $('pktxt').textContent = l; $('pktime').textContent = mmss(left);
    const a = alive(); $('sub').textContent = a + (a === 1 ? ' hider left' : ' hiders left') + (S.endsAt ? ', ' + mmss((S.endsAt - now()) / 1000) + ' to go' : '');
  }
  setInterval(() => { clock(); if (S && S.phase === 'seeking') drawIntel(); }, 1000); setInterval(() => { if (sim) drawMe(); }, 250);
  function ended() {
    $('over').hidden = false; intelL.clearLayers();
    const mine = S.me && S.players.find(p => p.id === S.me.id), w = S.winner;
    $('ohead').textContent = w === 'seekers' ? 'Seekers win' : w === 'hiders' ? 'Hiders win' : 'Game over';
    $('osub').textContent = w === 'seekers' ? 'Every hider was found.' : w === 'hiders' ? "Time ran out and someone's still out there." : 'The game was stopped early.';
    const t0 = S.seekFrom && S.seekFrom >= (S.hideEnds || 0) ? S.seekFrom : S.endsAt;
    const hs = S.players.filter(p => p.first === 'hider').sort((a, b) => (b.caughtAt || Infinity) - (a.caughtAt || Infinity) || 0);
    $('olist').innerHTML = S.players.filter(p => p.first === 'seeker').map(p => `<li><b>${esc(p.name)}</b><span>Seeker</span></li>`).join('') + hs.map(p => `<li><b>${esc(p.name)}</b><span>${p.caughtAt ? 'Lasted ' + mmss((p.caughtAt - t0) / 1000) + (p.by ? ', caught by ' + esc(p.by) : '') : 'Never caught'}</span></li>`).join('');
    $('again').hidden = !isHost(); if (!isHost()) $('osub').textContent += ' Waiting for the host to open the lobby again.';
  }

  /* ---- controls ---- */
  function hold(el, fn) {
    let t; const stop = () => { clearTimeout(t); el.classList.remove('go'); };
    el.onpointerdown = () => { stop(); el.classList.add('go'); t = setTimeout(() => { stop(); fn(); }, 1200); };
    el.onpointerup = el.onpointerleave = el.onpointercancel = stop; el.oncontextmenu = e => e.preventDefault();
    el.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) el.onpointerdown(); }; el.onkeyup = stop;
  }
  const myName = () => { const n = $('myname').value.trim(); if (!n) { $('homenote').textContent = 'Type your name first.'; $('myname').focus(); } else store.set('name', n); return n; };
  const real = () => { if (window.PRACTICE_ONLY) { $('homenote').textContent = 'Real games need GPS, which only works in the full app. Try the practice game here.'; return false; } return true; };
  $('myname').value = store.get('name') || ''; if (window.PRACTICE_ONLY) $('practice').after($('create'));
  if (window.PRACTICE_ONLY) { $('homenote').textContent = 'This preview uses a made-up park. The full app shows the real map around you.'; $('practice').className = 'main'; $('create').className = ''; }
  // Free hosting naps when nobody is playing, so say so when the first connection is slow.
  const waiting = () => { $('homenote').textContent = 'Connecting…'; setTimeout(() => { if (!S && want) $('homenote').textContent = 'Waking the game server up. This can take a minute.'; }, 4000); };
  const agree = go => { if (store.get('ok')) return go(); $('rules').showModal(); $('agree').onclick = () => { store.set('ok', 1); $('rules').close(); go(); }; $('disagree').onclick = () => $('rules').close(); };
  $('create').onclick = () => { if (!real()) return; const name = myName(); if (name) agree(() => { unlock(); connect({ t: 'create', name }); waiting(); }); };
  const join = () => { if (!real()) return; const name = myName(), code = $('joincode').value.trim().toUpperCase(); if (!name) return; if (code.length !== 5) return $('homenote').textContent = 'Room codes have 5 letters.'; agree(() => { unlock(); connect({ t: 'join', name, code }); waiting(); }); };
  $('join').onclick = join; $('joincode').onkeydown = e => e.key === 'Enter' && join();
  $('practice').onclick = () => { unlock(); const name = $('myname').value.trim() || 'Player'; const go = home => { $('practice').disabled = false; $('homenote').textContent = ''; if (!S && !sim) { sim = Practice.start(name, got, home); if (!home && !window.PRACTICE_ONLY) toast("Couldn't get your location, so this is a made-up park.", 6000); } };
    if (window.PRACTICE_ONLY || !navigator.geolocation || !isSecureContext) return go();
    $('practice').disabled = true; $('homenote').textContent = 'Finding your area…';
    navigator.geolocation.getCurrentPosition(p => go({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => go(), { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
  };
  const link = () => location.origin + '/#' + S.code;
  $('share').onclick = () => { const q = qrcode(0, 'M'); q.addData(link()); q.make(); $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); $('ilink').textContent = link(); $('sendlink').hidden = !navigator.share && !App; $('invite').showModal(); };
  $('sendlink').onclick = () => App ? App.share('Join my hide and seek game. Code ' + S.code + '\n' + link()) : navigator.share({ title: 'Hide and Ping', text: 'Join my hide and seek game. Code ' + S.code, url: link() }).catch(() => {});
  $('copylink').onclick = async () => { try { await navigator.clipboard.writeText(link()); $('copylink').textContent = 'Copied'; } catch { $('copylink').textContent = 'Press and hold the link to copy it'; } setTimeout(() => $('copylink').textContent = 'Copy link', 2500); };
  $('closeinvite').onclick = () => $('invite').close();
  const leave = () => { send({ t: 'leave' }); const a = sim, b = ws; if (S) setTimeout(() => S && sim === a && ws === b && reset(), 400); };
  $('leave1').onclick = $('leave2').onclick = leave; hold($('leavegame'), leave); hold($('endgame'), () => send({ t: 'end' })); $('closemenu').onclick = () => $('menu').close();
  $('people').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.pick) send({ t: 'pick', id: b.dataset.pick }); if (b.dataset.kick) send({ t: 'kick', id: b.dataset.kick }); };
  $('mcircle').onclick = () => { mode = 'circle'; pts = []; const c = map.getCenter(); setCircle({ lat: c.lat, lng: c.lng }); lobby(); };
  $('mpoly').onclick = () => { if (mode === 'poly') return; mode = 'poly'; pts = []; sendPoly(); lobby(); };
  $('radius').oninput = () => { const a = S.area, c = a && a.type === 'circle' ? a : map.getCenter(); clearTimeout(rt); rt = setTimeout(() => setCircle({ lat: c.lat, lng: c.lng }), 80); }; let rt;
  $('radius').onchange = () => $('radius').blur();
  $('undo').onclick = () => { pts.pop(); sendPoly(); lobby(); }; $('clear').onclick = () => { pts = []; sendPoly(); lobby(); }; $('fit').onclick = () => { mode = 'circle'; pts = []; send({ t: 'fit' }); };
  $('start').onclick = () => { unlock(); send({ t: 'start' }); }; $('again').onclick = () => send({ t: 'again' });
  $('follow').onclick = () => { if (sim && sim.real) sim.home(); const p = sim ? sim.where() : pos; p ? map.setView(p, Math.max(map.getZoom(), 17)) : toast('No GPS fix yet.'); }; $('whole').onclick = fitArea;
  $('pocketbtn').onclick = () => { clock(); $('pocket').hidden = false; }; hold($('unpocket'), () => $('pocket').hidden = true);
  addEventListener('resize', () => map && map.invalidateSize());

  if (!window.PRACTICE_ONLY) {
    $('privlink').hidden = false; if (App) $('bgnote').hidden = false, $('locktip').textContent = "You can also lock your phone. The app keeps your GPS going and buzzes when it pings.";
    else { $('getapp').hidden = matchMedia('(display-mode: standalone)').matches; if (!/Android/.test(navigator.userAgent)) $('getapp').textContent = 'Get it on your phone'; }
    if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => {});
    // Pick up new versions by itself, but only on the home screen so it never interrupts a game.
    const fresh = async () => {
      if (S || sim || want || document.hidden || $('rules').open || document.activeElement === $('joincode')) return;
      try { const r = await fetch('version', { cache: 'no-store' }), v = r.ok && (await r.text()).trim(); if (v && window.APP_VERSION && v !== window.APP_VERSION && !S && !sim && !want && store.get('ver') !== v) { store.set('ver', v); location.reload(); } } catch {}
    };
    setInterval(fresh, 60000); document.addEventListener('visibilitychange', fresh); $('myname').addEventListener('input', () => store.set('name', $('myname').value.trim() || null));
    let ask; addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; $('install').hidden = false; });
    $('install').onclick = () => { ask.prompt(); $('install').hidden = true; }; addEventListener('appinstalled', () => $('install').hidden = true);
    addEventListener('hashchange', () => { const h = location.hash.slice(1).toUpperCase(); if (!S && /^[A-Z]{5}$/.test(h)) { $('joincode').value = h; $('homenote').textContent = 'Type your name and tap Join lobby.'; } });
    const c = location.hash.slice(1).toUpperCase(), tok = store.get('tok'), room = store.get('room');
    if (/^[A-Z]{5}$/.test(c)) { $('joincode').value = c; $('homenote').textContent = 'Type your name and tap Join lobby.'; }
    if (tok && room && (!c || c === room)) connect({ t: 'resume', code: room, token: tok });
  }
}
