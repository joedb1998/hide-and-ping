/* Practice game: the same rules, run in this browser, with bots on the streets around you,
   or in a made-up park when there is no GPS. */
window.Practice = (() => {
  let O = { lat: 0, lng: 0 }; const W = 1300, { Hub, shift, dist } = Game;
  const xy = p => [(p.lng - O.lng) * 111320 * Math.cos(O.lat * Math.PI / 180), (p.lat - O.lat) * 111320];
  const parkSVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1300 -1300 2600 2600"><rect x="-1300" y="-1300" width="2600" height="2600" fill="#cfe3b4"/>
  <path d="M-1300-1300H-60Q-20-700-120-450C-100-320-160-280-230-250S-380-190-450-130Q-800 0-1300-60Z" fill="#8fbf7f"/><path d="M1300 1300V160Q700 60 450 120C360 100 300 130 260 200S140 330 120 450Q90 900 60 1300Z" fill="#8fbf7f"/>
  ${Array.from({ length: 90 }, (_, i) => { const a = i * 97 % 300, b = i * 53 % 260, s = i % 2; return `<circle cx="${s ? -440 + a * .95 : 430 - a * .8}" cy="${s ? -440 + b * (1 - a / 420) : 440 - b * (1 - a / 420)}" r="${10 + i % 7}" fill="${i % 3 ? '#5f9f58' : '#74b069'}"/>` }).join('')}
  <path d="M90-250C190-330 330-260 310-160S150-60 90-120 30-200 90-250Z" fill="#8cc8e8" stroke="#6fb0d4" stroke-width="5"/>
  <g fill="none" stroke="#fff8e2" stroke-width="13" stroke-linecap="round"><path d="M-1300 160C-900 200-650 80-450 40C-250 0-120 60 0 0S260 20 450-30S900-120 1300-90"/><path d="M40 1300C80 900 30 700 0 450C-30 250 40 150 0 0S-90-220-40-450S60-900 20-1300"/><path d="M-420 1300C-460 900-360 700-330 450C-300 300-200 250-150 40"/><path d="M0 0C120 120 180 60 340 5"/></g>
  <rect x="-390" y="150" width="150" height="95" rx="6" fill="#79b56b" stroke="#fff" stroke-width="4"/><path d="M-315 150V245" stroke="#fff" stroke-width="3"/><circle cx="-315" cy="197" r="16" fill="none" stroke="#fff" stroke-width="3"/>
  <rect x="60" y="190" width="100" height="75" rx="14" fill="#f0c58c"/><circle cx="90" cy="220" r="13" fill="#e5361f"/><rect x="115" y="208" width="30" height="36" fill="#1b56e0"/>
  <g fill="#d9a07c" stroke="#b87b57" stroke-width="4"><rect x="-120" y="-60" width="70" height="44"/><rect x="-250" y="300" width="60" height="50"/><rect x="330" y="50" width="56" height="42"/></g>
  <g font-family="Rubik,sans-serif" font-size="21" font-weight="500" fill="#3d4a30" text-anchor="middle"><text x="200" y="-175" fill="#1f5672">Duck pond</text><text x="-330" y="-330">North wood</text><text x="300" y="330">Old wood</text><text x="-315" y="272">Pitch</text><text x="110" y="288">Playground</text><text x="-85" y="-72">Café</text><text x="358" y="116">Boat shed</text></g></svg>`;

  function start(name, onMsg, home) {
    O = home || { lat: 0, lng: 0 };
    const bots = ['Maya', 'Leo', 'Priya', 'Tom'].map((n, i) => ({ n, conn: 'bot' + i, x: (i - 2) * 14, y: 18, tx: 0, ty: 0 }));
    const me = { x: 0, y: 0, tx: 0, ty: 0 }; let code, my, dead = false, hinted = {};
    const hub = new Hub({
      defaults: { pingSec: 20, hideSec: 15, gameSec: 300, hintSec: 8, fuzz: 60 },
      send(c, m) {
        if (c === 'me') { if (m.t === 'state') { my = m; code = m.code; } return setTimeout(() => dead || onMsg(m)); }
        const b = bots.find(b => b.conn === c); if (m.t === 'state') b.s = m;
        if (m.t === 'event' && m.kind === 'ping' && Math.random() < .5) b.move = true;
      }
    });
    const spot = b => { const a = my.area; for (let i = 0; i < 40; i++) { const x = (Math.random() - .5) * 840, y = (Math.random() - .5) * 840; if (!Game.outside(a, shift(O, x, y))) { b.tx = x; b.ty = y; return; } } b.tx = b.ty = 0; };
    const pos = () => { for (const [c, p] of [['me', me], ...bots.map(b => [b.conn, b])]) hub.handle(c, { t: 'pos', ...shift(O, p.x, p.y), acc: 4 }); };
    const step = (p, v) => { const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), k = d ? Math.min(1, v / d) : 0; p.x += dx * k; p.y += dy * k; return d < 3; };
    hub.handle('me', { t: 'create', name }); for (const b of bots) hub.handle(b.conn, { t: 'join', code, name: b.n });
    pos(); hub.handle('me', { t: 'area', area: { type: 'circle', ...O, r: 330 } });
    let last = '';
    const loop = setInterval(() => {
      if (!my) return;
      if (my.phase !== last) { last = my.phase; hinted = {}; me.tag = 0; bots.forEach(b => b.tag = 0); bots.forEach(b => { if (last === 'hiding') spot(b); if (last === 'lobby' || last === 'ended') { b.tx = b.x; b.ty = b.y; } }); }
      const playing = my.phase === 'hiding' || my.phase === 'seeking', near = [];
      if (my.phase !== 'hiding' || my.me.role !== 'seeker') step(me, 2.6);
      for (const b of bots) {
        const r = b.s && b.s.me; if (!playing || !r || r.role === null) continue;
        if (r.role === 'hider' && !r.caughtAt) {
          if (b.move) { b.move = false; spot(b); }
          step(b, 1.7);
          if (my.phase === 'seeking' && my.me.role === 'seeker') { const d = Math.hypot(b.x - me.x, b.y - me.y); if (d < 45) { near.push({ name: b.n, ...shift(O, b.x, b.y) }); if (r.pin && !hinted[b.n]) { hinted[b.n] = 1; onMsg({ t: 'event', kind: 'info', text: `You found ${b.n}! Their phone shows ${r.pin}. Type it in.`, long: true }); } } }
        } else if (r.role === 'seeker' && my.phase === 'seeking') {
          const list = b.s.intel && b.s.intel.list || [];
          const t = list.length && list.reduce((a, c) => dist(c, shift(O, b.x, b.y)) < dist(a, shift(O, b.x, b.y)) ? c : a);
          if (t && b.seen !== b.s.intel.at) { b.seen = b.s.intel.at;[b.tx, b.ty] = xy(t); }
          if (step(b, 1.9)) spot(b);
          for (const [p, s] of [[me, my], ...bots.map(q => [q, q.s])]) if (s.me.pin && !s.me.caughtAt) {
            const d = Math.hypot(p.x - b.x, p.y - b.y);   // bots take a moment to type the code
            if (d < 9 && !p.tag) p.tag = Date.now(); else if (d > 25) p.tag = 0;
            if (p.tag && Date.now() - p.tag > 3000) { p.tag = 0; hub.handle(b.conn, { t: 'catch', pin: s.me.pin }); }
          }
          if (my.me.role === 'hider') { const d = Math.hypot(b.x - me.x, b.y - me.y); if (d < 45) near.push({ name: b.n, seeker: true, ...shift(O, b.x, b.y) }); }
        }
      }
      pos(); hub.tick(); onMsg({ t: 'near', list: near });
    }, 250);
    return {
      real: !!home, origin: O,
      send(m) { if (m.t !== 'pos') hub.handle('me', m); }, stop() { dead = true; clearInterval(loop); },
      walk(p) { [me.tx, me.ty] = xy(p); }, where: () => shift(O, me.x, me.y),
      layer: map => { const d = document.createElement('div'); d.innerHTML = parkSVG; return L.svgOverlay(d.firstChild, [[-W / 111320, -W / 111320], [W / 111320, W / 111320]]).addTo(map); }
    };
  }
  return { start };
})();
