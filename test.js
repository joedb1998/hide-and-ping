// Runs whole games against the rules with a fake clock.
const assert = require('assert'), { Hub, dist, shift, outside } = require('./public/game.js');
let clock = 1e12; const inbox = {}, c0 = { lat: 53.8, lng: -1.55 };
const hub = new Hub({ now: () => clock, send: (c, m) => (inbox[c] ??= []).push(m) });
const last = (c, t = 'state') => [...(inbox[c] || [])].reverse().find(m => m.t === t);
const run = s => { for (let i = 0; i < s * 2; i++) { clock += 500; hub.tick(); } };
const at = (c, x, y) => hub.handle(c, { t: 'pos', ...shift(c0, x, y), acc: 5 });
hub.handle('a', { t: 'create', name: 'Ann' }); const code = last('a').code;
for (const [c, n] of [['b', 'Bob'], ['c', 'Cat'], ['d', 'Cat']]) hub.handle(c, { t: 'join', name: n, code: code.toLowerCase() });
assert.equal(last('a').players.length, 4); assert.equal(last('d').players[3].name, 'Cat 2');
hub.handle('z', { t: 'join', name: 'Z', code: 'NOPE1' }); assert.equal(last('z', 'error').code, 'nocode');
hub.handle('b', { t: 'start' }); assert.equal(last('a').phase, 'lobby');
hub.handle('a', { t: 'start' }); assert.match(last('a', 'error').text, /play area/);
at('a', 0, 0); at('b', 100, 0); at('c', -100, 0); at('d', 0, 50);
hub.handle('a', { t: 'fit' }); assert.equal(last('a').area.type, 'circle'); assert(last('a').area.r >= 200);
hub.handle('a', { t: 'settings', set: { pingSec: 120, hideSec: 60, gameSec: 600, seekers: 99999 } }); assert.equal(last('a').settings.seekers, 1);
hub.handle('a', { t: 'pick', id: last('b').me.id }); hub.handle('a', { t: 'start' });
assert.equal(last('b').me.role, 'seeker'); assert.equal(last('a').me.role, 'hider'); assert.equal(last('a').phase, 'hiding');
run(61); assert.equal(last('a').phase, 'seeking'); assert.equal(last('b').intel, null);
// Nothing sent before the first ping contains anyone else's position
inbox.b = []; inbox.a = []; run(110); assert(!JSON.stringify([inbox.a, inbox.b]).includes('"list":[{'));
run(11); const s = last('b'), h = last('a');
assert.equal(s.intel.list.length, 3); assert(dist(s.intel.list.find(x => x.name === 'Cat'), shift(c0, -100, 0)) < 1);
assert.equal(h.intel.list.length, 1); assert(dist(h.intel.list[0], shift(c0, 100, 0)) <= 75); assert(h.intel.list[0].lat !== shift(c0, 100, 0).lat);
assert.equal(s.me.pin, null); assert.equal(h.me.pin, null, 'code hidden until a seeker is close');
run(25); hub.close('a'); hub.handle('a2', { t: 'resume', code, token: h.me.token }); assert.equal(last('a2').intel, null, 'seeker hint expires'); assert.equal(last('a2').me.role, 'hider');
at('c', -900, 0); run(5); assert(last('c').me.outAt); assert.equal(last('b').strays.length, 0); run(20); assert.equal(last('b').strays.length, 1);
at('c', -100, 0); run(1); assert.equal(last('b').strays.length, 0);
at('a2', 0, 0); at('b', 40, 0); run(1); assert.equal(last('a2').me.pin, null); at('b', 10, 0); run(1); const pin = last('a2').me.pin; assert(pin); assert.equal(last('d').me.pin, null);
at('b', 100, 0); run(30); assert.equal(last('a2').me.pin, pin, 'code stays up');
hub.handle('b', { t: 'catch', pin: '000' }); assert.match(last('b', 'error').text, /No hider/); hub.handle('b', { t: 'catch', pin }); assert(!last('b').players[0].caughtAt, 'lockout'); run(6);
hub.handle('b', { t: 'catch', pin }); assert.equal(last('b').players[0].by, 'Bob');
hub.handle('c', { t: 'caught' }); hub.handle('d', { t: 'caught' }); assert.equal(last('b').winner, 'seekers');
hub.handle('a2', { t: 'again' }); hub.handle('a2', { t: 'settings', set: { caught: 'join', gameSec: 60 } }); hub.handle('a2', { t: 'start' }); run(61);
const hid = ['a2', 'b', 'c', 'd'].filter(c => last(c).me.role === 'hider'); hub.handle(hid[0], { t: 'caught' }); assert.equal(last(hid[0]).me.role, 'seeker'); run(61); assert.equal(last('b').winner, 'hiders');
// The Android app keeps a player in the game while the page is asleep
const tok = last('b').me.token; hub.handle('b', { t: 'again' }); hub.handle('a2', { t: 'again' });
let r = hub.native({ code, token: tok, seen: -1, ...shift(c0, 7, 0), acc: 4 }); assert.equal(r.on, true); assert.equal(r.notes.length, 0); assert.equal(hub.native({ code, token: 'x' }).on, false);
hub.handle('a2', { t: 'settings', set: { caught: 'out', gameSec: 600, hideSec: 10, pingSec: 30 } }); hub.handle('a2', { t: 'pick', id: last('a2').me.id }); hub.handle('a2', { t: 'start' }); hub.close('b');
for (let i = 0; i < 45; i++) { clock += 1000; hub.tick(); r = hub.native({ code, token: tok, seen: r.i, ...shift(c0, 300, i), acc: 4 }); if (r.notes.some(n => n.title === 'Ping!')) break; }
assert(r.notes.some(n => n.title === 'Ping!')); assert(last('a2').intel.list.some(x => Math.abs(dist(c0, x) - 300) < 5), 'locked phone is still pinged');
hub.handle('b', { t: 'resume', code, token: tok }); hub.handle('a2', { t: 'end' });
const sq = { type: 'poly', pts: [[-100, -100], [100, -100], [100, 100], [-100, 100]].map(p => shift(c0, ...p)) };
assert.equal(outside(sq, c0), 0); assert(Math.abs(outside(sq, shift(c0, 150, 0)) - 50) < 1);
for (const c of ['a2', 'b', 'c', 'd']) hub.handle(c, { t: 'leave' }); assert.equal(hub.rooms.size, 0);
console.log('All rules tests passed');
