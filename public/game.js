/* The rules of the game. Runs on the server for real games and in the browser for practice games.
   Exact positions stay in here: players are only ever sent what their role is allowed to see. */
(function (root) {
  const LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ';
  const OUT_GRACE = 20e3, STRAY_EVERY = 10e3, DROP_LOBBY = 90e3, DROP_ROOM = 30 * 60e3, MAX_PLAYERS = 40;
  const DEFAULTS = { seekers: 1, pingSec: 120, hideSec: 120, gameSec: 1800, fuzz: 75, hintSec: 20, showSec: 0, range: 15, caught: 'out' };
  const LIMITS = { seekers: [1, 20], pingSec: [15, 1800], hideSec: [10, 1800], gameSec: [60, 14400], fuzz: [0, 500], hintSec: [5, 120], showSec: [0, 600], range: [3, 100] };
  const M = 111320, rad = d => d * Math.PI / 180;
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
  const toXY = (o, p) => [(p.lng - o.lng) * M * Math.cos(rad(o.lat)), (p.lat - o.lat) * M];
  const dist = (a, b) => Math.hypot(...toXY(a, b));
  const shift = (p, x, y) => ({ lat: p.lat + y / M, lng: p.lng + x / (M * Math.cos(rad(p.lat))) });

  // Metres outside the area (0 when inside).
  function outside(area, p) {
    if (!area) return 0;
    if (area.type === 'circle') return Math.max(0, dist(area, p) - area.r);
    const q = area.pts.map(a => toXY(p, a));
    let inside = false, best = Infinity;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      const [x1, y1] = q[i], [x2, y2] = q[j];
      if ((y1 > 0) !== (y2 > 0) && 0 < (x2 - x1) * -y1 / (y2 - y1) + x1) inside = !inside;
      const dx = x2 - x1, dy = y2 - y1, k = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(x1 + k * dx, y1 + k * dy));
    }
    return inside ? 0 : best;
  }
  function cleanArea(a) {
    if (!a) return null;
    const ok = p => p && num(p.lat, -85, 85) && num(p.lng, -180, 180);
    if (a.type === 'circle' && ok(a) && num(a.r, 20, 10000)) return { type: 'circle', lat: a.lat, lng: a.lng, r: a.r };
    if (a.type === 'poly' && Array.isArray(a.pts) && a.pts.length >= 3 && a.pts.length <= 40 && a.pts.every(ok))
      return { type: 'poly', pts: a.pts.map(p => ({ lat: p.lat, lng: p.lng })) };
    return null;
  }

  class Hub {
    constructor({ send, now = Date.now, rand = Math.random, defaults = {} }) {
      Object.assign(this, { send, now, rand, defaults, rooms: new Map(), conns: new Map() });
    }
    id(n) { let s = ''; while (s.length < n) s += LETTERS[Math.floor(this.rand() * LETTERS.length)]; return s; }

    handle(conn, m) {
      if (!m || typeof m !== 'object') return;
      const at = this.conns.get(conn);
      if (!at) {
        if (m.t === 'create') return this.create(conn, m);
        if (m.t === 'join') return this.join(conn, m);
        if (m.t === 'resume') return this.resume(conn, m);
        return;
      }
      const { room, p } = at, fn = this['on_' + m.t];
      if (typeof fn === 'function') { fn.call(this, room, p, m); if (room.dirty) this.push(room); }
    }
    // The Android app reports here while the phone is locked, and gets back anything worth buzzing about.
    native(m) {
      const room = this.rooms.get(String(m.code || '')), p = room && typeof m.token === 'string' && [...room.players.values()].find(q => q.token === m.token), now = this.now();
      if (!p) return { on: false };
      p.appAt = now; if (p.offAt) p.offAt = now;
      const age = num(m.age, 0, 864e5) ? m.age : 0;
      if (num(m.lat, -90, 90) && num(m.lng, -180, 180) && (!p.pos || now - age > p.pos.at)) {
        const first = !p.pos; p.pos = { lat: m.lat, lng: m.lng, acc: num(m.acc, 0, 1e5) ? m.acc : 50, at: now - age }; if (first) this.push(room);
      }
      const seen = num(m.seen, 0, 1e9) ? m.seen : p.noteId || 0;
      return { on: true, i: p.noteId || 0, notes: (p.notes || []).filter(n => n.i > seen) };
    }
    err(conn, text, code) { this.send(conn, { t: 'error', text, code }); }
    name(n) { return String(n || '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 16); }

    create(conn, m) {
      const name = this.name(m.name); if (!name) return this.err(conn, 'Type your name first.');
      if (this.rooms.size >= 1000) return this.err(conn, 'The game server is full. Try again later.');
      let code; do code = this.id(5); while (this.rooms.has(code));
      const room = { code, phase: 'lobby', settings: { ...DEFAULTS, ...this.defaults }, area: null, players: new Map(), host: null, born: this.now(), intel: null, strays: {} };
      this.rooms.set(code, room); room.host = this.add(room, conn, name).id; this.push(room);
    }
    join(conn, m) {
      const room = this.rooms.get(String(m.code || '').toUpperCase().trim()), name = this.name(m.name);
      if (!name) return this.err(conn, 'Type your name first.');
      if (!room) return this.err(conn, 'No lobby has that code. Check it with the host.', 'nocode');
      if (room.phase !== 'lobby') return this.err(conn, 'That game has already started. Ask the host to let you in next round.');
      if (room.players.size >= MAX_PLAYERS) return this.err(conn, 'That lobby is full.');
      let n = name, i = 2; while ([...room.players.values()].some(p => p.name.toLowerCase() === n.toLowerCase())) n = name.slice(0, 13) + ' ' + i++;
      this.add(room, conn, n); this.push(room);
    }
    resume(conn, m) {
      const room = this.rooms.get(String(m.code || '')), p = room && [...room.players.values()].find(p => p.token === m.token);
      if (!p) return this.err(conn, 'That game has finished.', 'gone');
      if (p.conn != null) this.conns.delete(p.conn);
      p.conn = conn; p.offAt = null; this.conns.set(conn, { room, p }); this.push(room);
    }
    add(room, conn, name) {
      const p = { id: this.id(6), token: this.id(24), name, conn, pick: false, role: null, first: null, pos: null, caughtAt: null, by: null, pin: null, outAt: null, offAt: null, badPin: 0 };
      room.players.set(p.id, p); this.conns.set(conn, { room, p }); return p;
    }
    close(conn) {
      const at = this.conns.get(conn); if (!at) return;
      this.conns.delete(conn);
      if (at.p.conn === conn) { at.p.conn = null; at.p.offAt = this.now(); this.push(at.room); }
    }
    remove(room, p, why) {
      room.players.delete(p.id); delete room.strays[p.id];
      if (p.conn != null) { this.conns.delete(p.conn); this.send(p.conn, { t: 'left', text: why || '' }); }
      if (!room.players.size) return this.rooms.delete(room.code);
      if (room.host === p.id) this.newHost(room);
      this.checkEnd(room); room.dirty = true;
    }
    newHost(room) {
      const all = [...room.players.values()], h = all.find(p => p.conn != null) || all[0];
      room.host = h.id; this.event(room, 'info', h.name + ' is now the host');
    }

    /* ---- messages from players ---- */
    on_leave(room, p) { this.remove(room, p); }
    on_kick(room, p, m) { const q = room.players.get(m.id); if (p.id === room.host && q && q !== p && room.phase === 'lobby') this.remove(room, q, 'The host removed you from the lobby.'); }
    on_pos(room, p, m) {
      if (!num(m.lat, -90, 90) || !num(m.lng, -180, 180)) return;
      if (!p.pos) room.dirty = true;
      p.pos = { lat: m.lat, lng: m.lng, acc: num(m.acc, 0, 1e5) ? m.acc : 50, at: this.now() };
    }
    on_settings(room, p, m) {
      if (p.id !== room.host || room.phase !== 'lobby' || !m.set) return;
      for (const k in LIMITS) if (num(m.set[k], ...LIMITS[k])) room.settings[k] = Math.round(m.set[k]);
      if (['out', 'join'].includes(m.set.caught)) room.settings.caught = m.set.caught;
      const picks = [...room.players.values()].filter(q => q.pick);
      picks.slice(room.settings.seekers).forEach(q => q.pick = false);
      room.dirty = true;
    }
    on_area(room, p, m) { if (p.id === room.host && room.phase === 'lobby') { room.area = cleanArea(m.area); room.dirty = true; } }
    on_fit(room, p) {
      if (p.id !== room.host || room.phase !== 'lobby') return;
      const ps = [...room.players.values()].filter(q => q.pos).map(q => q.pos);
      if (!ps.length) return this.err(p.conn, 'Nobody has a GPS fix yet. Give it a few seconds outdoors.');
      const c = { lat: ps.reduce((s, q) => s + q.lat, 0) / ps.length, lng: ps.reduce((s, q) => s + q.lng, 0) / ps.length };
      const far = Math.max(...ps.map(q => dist(c, q)));
      room.area = { type: 'circle', ...c, r: Math.min(5000, Math.max(200, Math.ceil((far + 100) / 25) * 25)) };
      room.dirty = true;
    }
    on_pick(room, p, m) {
      const q = room.players.get(m.id); if (p.id !== room.host || room.phase !== 'lobby' || !q) return;
      q.pick = !q.pick;
      room.settings.seekers = Math.max(room.settings.seekers, [...room.players.values()].filter(x => x.pick).length);
      room.dirty = true;
    }
    on_start(room, p) {
      if (p.id !== room.host || room.phase !== 'lobby') return;
      const all = [...room.players.values()], s = room.settings;
      if (all.length < 2) return this.err(p.conn, 'You need at least 2 players.');
      if (s.seekers >= all.length) return this.err(p.conn, 'Too many seekers. Leave at least one hider.');
      if (!room.area) return this.err(p.conn, 'Set the play area on the map first.');
      const order = all.map(q => [q.pick ? -1 : this.rand(), q]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      const pins = new Set();
      order.forEach((q, i) => {
        let pin; do pin = String(Math.floor(this.rand() * 900) + 100); while (pins.has(pin)); pins.add(pin);
        Object.assign(q, { role: i < s.seekers ? 'seeker' : 'hider', caughtAt: null, by: null, pin, close: false, outAt: null, badPin: 0 }); q.first = q.role;
      });
      const now = this.now();
      Object.assign(room, { phase: 'hiding', hideEnds: now + s.hideSec * 1e3, endsAt: null, nextPing: null, intel: null, strays: {}, winner: null, dirty: true });
      this.event(room, 'start', 'Hiders, go and hide!');
    }
    on_caught(room, p) { if (room.phase === 'seeking' && p.role === 'hider' && !p.caughtAt) this.caught(room, p, null); }
    on_catch(room, p, m) {
      if (room.phase !== 'seeking' || p.role !== 'seeker') return;
      const now = this.now(); if (now < p.badPin) return this.err(p.conn, 'Wait a few seconds, then try again.');
      const q = [...room.players.values()].find(q => q.role === 'hider' && !q.caughtAt && q.pin === String(m.pin));
      if (!q) { p.badPin = now + 5e3; return this.err(p.conn, 'No hider has that catch code.'); }
      this.caught(room, q, p);
    }
    on_end(room, p) { if (p.id === room.host && (room.phase === 'hiding' || room.phase === 'seeking')) this.finish(room, 'stopped'); }
    on_again(room, p) {
      if (p.id !== room.host || room.phase !== 'ended') return;
      room.phase = 'lobby'; for (const q of room.players.values()) Object.assign(q, { role: null, first: null, pick: false, caughtAt: null });
      room.dirty = true;
    }

    /* ---- rules ---- */
    caught(room, q, by) {
      q.caughtAt = this.now(); q.by = by ? by.name : null; q.outAt = null; delete room.strays[q.id];
      if (room.settings.caught === 'join') q.role = 'seeker';
      if (room.intel) room.intel.hiders = room.intel.hiders.filter(h => h.id !== q.id);
      room.dirty = true;
      this.event(room, 'caught', q.name + ' was caught' + (by ? ' by ' + by.name : ''));
      this.checkEnd(room);
    }
    checkEnd(room) {
      if (room.phase !== 'hiding' && room.phase !== 'seeking') return;
      const all = [...room.players.values()];
      if (!all.some(p => p.first === 'hider' && !p.caughtAt)) this.finish(room, 'seekers');
      else if (!all.some(p => p.role === 'seeker')) this.finish(room, 'stopped');
    }
    finish(room, winner) {
      room.endsAt = Math.min(room.endsAt || Infinity, this.now()); Object.assign(room, { phase: 'ended', winner, intel: null, strays: {}, dirty: true });
      this.event(room, 'end', winner === 'seekers' ? 'Everyone was found. Seekers win!' : winner === 'hiders' ? "Time's up. Hiders win!" : 'Game stopped');
    }
    ping(room) {
      const now = this.now(), s = room.settings, all = [...room.players.values()], seen = p => p.pos && Math.round((now - p.pos.at) / 1e3);
      const live = all.filter(p => p.role === 'hider' && !p.caughtAt);
      room.intel = {
        at: now,
        hiders: live.filter(p => p.pos).map(p => ({ id: p.id, name: p.name, lat: p.pos.lat, lng: p.pos.lng, age: seen(p) })),
        missing: live.filter(p => !p.pos).map(p => p.name),
        hidersUntil: s.showSec ? now + s.showSec * 1e3 : null,
        // Hiders get a rough circle. The real spot is somewhere inside it, never at a known offset.
        seekers: all.filter(p => p.role === 'seeker' && p.pos).map(p => {
          const a = this.rand() * 2 * Math.PI, d = Math.sqrt(this.rand()) * s.fuzz * .85;
          return { id: p.id, name: p.name, ...shift(p.pos, Math.cos(a) * d, Math.sin(a) * d), r: Math.max(12, s.fuzz) };
        }),
        seekersUntil: now + s.hintSec * 1e3
      };
      room.nextPing = now + s.pingSec * 1e3; room.dirty = true;
      this.event(room, 'ping', '');
    }
    tick() {
      const now = this.now();
      for (const room of this.rooms.values()) {
        const all = [...room.players.values()];
        for (const p of all) if (p.offAt && now - p.offAt > DROP_LOBBY) {
          if (room.phase === 'lobby' || room.phase === 'ended') { this.remove(room, p); }
          else if (p.id === room.host && all.some(q => q.conn != null)) { this.newHost(room); room.dirty = true; }
        }
        if (!this.rooms.has(room.code)) continue;
        if (all.every(p => p.conn == null && now - p.offAt > DROP_ROOM)) { this.rooms.delete(room.code); continue; }
        if (room.phase === 'hiding' && now >= room.hideEnds) {
          Object.assign(room, { phase: 'seeking', endsAt: now + room.settings.gameSec * 1e3, seekFrom: now, nextPing: now + room.settings.pingSec * 1e3, dirty: true });
          this.event(room, 'seek', 'Ready or not, seekers are coming!');
        }
        if (room.phase === 'seeking') {
          if (now >= room.endsAt) this.finish(room, 'hiders');
          else {
            if (now >= room.nextPing) this.ping(room);
            for (const p of all) this.bounds(room, p, now);
            this.closeBy(room, all, now);
            if (now - (room.matesAt || 0) >= 2e3) this.mates(room, now);
          }
        }
        if (room.dirty) this.push(room);
      }
    }
    bounds(room, p, now) {
      if (!p.pos || p.caughtAt && p.role !== 'seeker') return;
      const out = outside(room.area, p.pos) > Math.min(30, p.pos.acc);   // don't punish shaky GPS
      if (out && !p.outAt) { p.outAt = now; room.dirty = true; }
      if (!out && p.outAt) { p.outAt = null; delete room.strays[p.id]; room.dirty = true; }
      const st = room.strays[p.id];
      if (p.role === 'hider' && p.outAt && now - p.outAt > OUT_GRACE && (!st || now - st.at > STRAY_EVERY)) {
        if (!st) this.event(room, 'stray', p.name + ' has left the play area', q => q.role === 'seeker');
        room.strays[p.id] = { id: p.id, name: p.name, lat: p.pos.lat, lng: p.pos.lng, at: now }; room.dirty = true;
      }
    }
    // A hider's catch code appears once a seeker is in range, then stays until they're caught.
    closeBy(room, all, now) {
      const fresh = p => p.pos && now - p.pos.at < 20e3, sk = all.filter(p => p.role === 'seeker' && fresh(p));
      for (const p of all) if (p.role === 'hider' && !p.caughtAt && !p.close && fresh(p) && sk.some(q => dist(p.pos, q.pos) <= room.settings.range)) {
        p.close = true; room.dirty = true; this.event(room, 'close', '', q => q === p);
      }
    }
    mates(room, now) {
      room.matesAt = now; const sk = [...room.players.values()].filter(p => p.role === 'seeker'); if (sk.length < 2) return;
      for (const p of sk) if (p.conn != null) this.send(p.conn, { t: 'mates', list: sk.filter(q => q !== p && q.pos).map(q => ({ id: q.id, name: q.name, lat: q.pos.lat, lng: q.pos.lng })) });
    }
    event(room, kind, text, who) {
      for (const p of room.players.values()) if (!who || who(p)) {
        if (p.conn != null) this.send(p.conn, { t: 'event', kind, text });
        const note = kind === 'ping' ? ['Ping!', p.role === 'seeker' ? 'Hiders are on the map. Open it to see them.' : 'Open the map to see roughly where the seeker was.']
          : kind === 'close' ? ['Seeker close! Your code is ' + p.pin, "If you're tagged, let them type it in."] : text && ['Hide and Ping', text];
        if (note) { p.noteId = (p.noteId || 0) + 1; p.notes = [...(p.notes || []), { i: p.noteId, kind, title: note[0], text: note[1] }].slice(-5); }
      }
    }

    push(room) {
      room.dirty = false; const now = this.now(), i = room.intel;
      const players = [...room.players.values()].map(p => ({
        id: p.id, name: p.name, online: p.conn != null || now - (p.appAt || 0) < 20e3, pick: p.pick, role: p.role, first: p.first,
        gps: room.phase === 'lobby' ? !!p.pos : undefined, caughtAt: p.caughtAt, by: p.by
      }));
      for (const p of room.players.values()) {
        if (p.conn == null) continue;
        const seeker = p.role === 'seeker';
        this.send(p.conn, {
          t: 'state', now, code: room.code, phase: room.phase, host: room.host, settings: room.settings, area: room.area, players,
          hideEnds: room.hideEnds, seekFrom: room.seekFrom, endsAt: room.endsAt, nextPing: room.nextPing, winner: room.winner,
          me: { id: p.id, token: p.token, role: p.role, caughtAt: p.caughtAt, pin: p.role === 'hider' && p.close ? p.pin : null, outAt: p.outAt },
          intel: !i || room.phase !== 'seeking' ? null : seeker
            ? (!i.hidersUntil || now < i.hidersUntil ? { at: i.at, list: i.hiders, missing: i.missing, until: i.hidersUntil } : null)
            : (now < i.seekersUntil ? { at: i.at, list: i.seekers, until: i.seekersUntil } : null),
          strays: seeker ? Object.values(room.strays) : []
        });
      }
    }
  }
  const api = { Hub, outside, dist, shift, DEFAULTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Game = api;
})(typeof self !== 'undefined' ? self : this);
