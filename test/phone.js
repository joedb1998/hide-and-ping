// Plays a real game against the app on a virtual phone, locks the phone, moves it, and checks the game still sees it.
const { execSync } = require('child_process'), fs = require('fs'), WebSocket = require('ws'), { shift, dist } = require('../public/game.js');
const kind = process.argv[2], OUT = process.env.OUT || 'out', sh = c => execSync(c, { encoding: 'utf8', maxBuffer: 1e8 }), wait = ms => new Promise(r => setTimeout(r, ms));
const c0 = { lat: 53.7997, lng: -1.5492 }; let here = c0, state, app;
const joinJs = code => `(()=>{const $=i=>document.getElementById(i);if(!document.getElementById('home').hidden){$('myname').value='Phone';$('joincode').value='${code}';$('join').click();setTimeout(()=>$('rules').open&&$('agree').click(),500)}})()`;
const phones = {
  android: {
    id: 'com.hideandping.app.test',
    place: p => sh(`adb emu geo fix ${p.lng} ${p.lat}`), shot: f => sh(`adb exec-out screencap -p > ${OUT}/${f}.png`),
    async start(code) {
      sh('adb reverse tcp:3000 tcp:3000'); for (const p of ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS']) sh(`adb shell pm grant ${this.id} android.permission.${p}`);
      sh(`adb shell am start -n ${this.id}/com.hideandping.app.MainActivity`); await wait(15000); this.shot('android-home');
      const pid = sh(`adb shell pidof ${this.id}`).trim(); sh(`adb forward tcp:9333 localabstract:webview_devtools_remote_${pid}`);
      const page = (await (await fetch('http://localhost:9333/json')).json()).find(t => t.type === 'page'), d = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => d.on('open', r));
      this.eval = js => new Promise(r => { d.once('message', m => r(String(m))); d.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: js, returnByValue: true } })); });
      await this.eval(joinJs(code));
    },
    lock: () => sh('adb shell input keyevent 223'), notes: () => sh('adb shell dumpsys notification --noredact'),
    async wake() { sh('adb shell input keyevent 224'); await wait(1500); this.shot('android-locked-screen'); sh('adb shell wm dismiss-keyguard'); await wait(6000); this.shot('android-after-lock'); console.log('page after waking:', await this.eval("document.getElementById('dock').innerText+' | '+document.getElementById('net').hidden")); }
  },
  ios: {
    id: 'com.hideandping.app',
    place: p => sh(`xcrun simctl location booted set ${p.lat},${p.lng}`), shot: f => sh(`xcrun simctl io booted screenshot ${OUT}/${f}.png`),
    async start(code) { sh(`xcrun simctl privacy booted grant location ${this.id}`); execSync(`xcrun simctl launch booted ${this.id}`, { env: { ...process.env, SIMCTL_CHILD_HP_HOME: 'http://localhost:3000/', SIMCTL_CHILD_HP_JS: joinJs(code) } }); await wait(12000); this.shot('ios-start'); },
    lock: () => sh('xcrun simctl launch booted com.apple.Preferences'), notes: () => null,
    async wake() { this.shot('ios-in-background'); sh(`xcrun simctl launch booted ${this.id}`); await wait(5000); this.shot('ios-after-lock'); }
  }
};
(async () => {
  fs.mkdirSync(OUT, { recursive: true }); await require('../server.js'); app = phones[kind];
  const w = new WebSocket('ws://localhost:3000/ws'), say = m => w.send(JSON.stringify(m)); await new Promise(r => w.on('open', r));
  w.on('message', d => { const m = JSON.parse(d); if (m.t === 'state') state = m; if (m.t === 'error') console.log('server says', m.text); });
  const until = async (what, f, s = 60) => { for (let i = 0; i < s * 2; i++) { const v = f(); if (v) { console.log('OK', what); return v; } await wait(500); } throw Error('Timed out: ' + what); };
  say({ t: 'create', name: 'Host' }); await until('lobby made', () => state);
  let mine = c0; const me = setInterval(() => say({ t: 'pos', ...mine, acc: 4 }), 2000), it = setInterval(() => { try { app.place(shift(here, (Math.random() - .5), 0)); } catch (e) { console.log('place failed', e.message); } }, 2000);
  say({ t: 'area', area: { type: 'circle', ...c0, r: 1500 } }); say({ t: 'pick', id: state.me.id }); say({ t: 'settings', set: { hideSec: 10, pingSec: 20, gameSec: 900 } });
  mine = shift(c0, 0, -400);
  await app.start(state.code);
  await until('the phone joined', () => state.players.length === 2, 90); await until('the phone has GPS', () => state.players.find(p => p.name === 'Phone').gps, 60); app.shot(kind + '-lobby');
  say({ t: 'start' }); await until('seeking', () => state.phase === 'seeking'); await wait(3000); app.shot(kind + '-game');
  app.lock(); await wait(45000); here = shift(c0, 250, 0); const moved = Date.now(); console.log('locked, then moved 250 m');
  await until('a ping shows the locked phone at its new spot', () => { const h = state.intel && state.intel.list.find(p => p.name === 'Phone'); return h && dist(h, here) < 30 && h.age < 20 && state.intel.at > moved; }, 90);
  mine = shift(here, 5, 0);
  if (app.notes() != null) await until('the locked phone buzzes with its code', () => /Seeker close! Your code is \d{3}/.test(app.notes()), 40); else await wait(9000);
  await app.wake(); console.log('ALL PASSED'); clearInterval(me); clearInterval(it); process.exit(0);
})().catch(e => { console.log('FAILED', e.message, JSON.stringify(state && { phase: state.phase, players: state.players, intel: state.intel })); try { app.shot(kind + '-failed'); } catch {} process.exit(1); });
