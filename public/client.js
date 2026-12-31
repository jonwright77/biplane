'use strict';
const W = 320, H = 256, GROUND = 226, MAX_HP = 3, STALL_WARN = 32;
const KEY = { LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, FIRE: 16, EJECT: 32 };
const DELAY = 60; // ms of interpolation, enough to hide ordinary wifi jitter
const TEAM = ['#ee3322', '#3355ee'];
const canvas = document.getElementById('game'), ctx = canvas.getContext('2d');
const form = document.getElementById('login'), nameInput = document.getElementById('name');
const errorBox = document.getElementById('error'), root = document.documentElement;

/* ---------- pixel font (3x5, one octal digit per row) ---------- */
const FONT = { A: '25755', B: '65656', C: '34443', D: '65556', E: '74647', F: '74644', G: '34553', H: '55755',
  I: '72227', J: '11152', K: '55655', L: '44447', M: '57755', N: '75555', O: '75557', P: '75744', Q: '25563',
  R: '65655', S: '34216', T: '72222', U: '55557', V: '55552', W: '55775', X: '55255', Y: '55222', Z: '71247',
  0: '75557', 1: '26227', 2: '71747', 3: '71317', 4: '55711', 5: '74717', 6: '74757', 7: '71122', 8: '75757',
  9: '75717', '-': '00700', '.': '00002', '!': '22202', ':': '02020', '+': '02720' };

function text(str, x, y, color, size = 1, align = 'left') {
  const width = (str.length * 4 - 1) * size;
  if (align === 'center') x -= width / 2;
  if (align === 'right') x -= width;
  x = Math.round(x);
  ctx.fillStyle = color;
  for (const ch of str) {
    const glyph = FONT[ch];
    if (glyph) for (let row = 0; row < 5; row++) for (let col = 0; col < 3; col++) {
      if (glyph[row] & (4 >> col)) ctx.fillRect(x + col * size, y + row * size, size, size);
    }
    x += 4 * size;
  }
}
function banner(str, y, color, size) {
  text(str, W / 2 + 1, y + 1, '#000', size, 'center');
  text(str, W / 2, y, color, size, 'center');
}

/* ---------- plane sprites, prerendered at 32 headings ---------- */
const PLANE = [
  '....wwwwwwww....',
  '.....k....k.....',
  'b....k.sl.k.....',
  'bb...k.ll.k..b..',
  'bbbbbbbbbbbbbbe.',
  'dbbbbbbbbbbbbbe.',
  '..ddddddddddd...',
  '....wwwwwwww....',
  '......k..k......',
  '......oo.oo.....',
];
function planeSprites(body, dark) {
  const colors = { b: body, d: dark, w: '#f4e8c8', k: '#332211', s: '#ffcc99', l: '#664422', e: '#999999', o: '#111111' };
  const frames = [];
  for (let i = 0; i < 32; i++) {
    const angle = i * Math.PI / 16, flip = Math.cos(angle) < -0.01 ? -1 : 1;
    const c = Math.cos(angle), s = Math.sin(angle);
    const frame = document.createElement('canvas');
    frame.width = frame.height = 22;
    const g = frame.getContext('2d');
    for (let y = 0; y < 22; y++) for (let x = 0; x < 22; x++) {
      const px = x - 10.5, py = y - 10.5;
      // Planes heading left are mirrored so the pilot stays the right way up.
      const u = Math.floor(px * c + py * s + 8), v = Math.floor((py * c - px * s) * flip + 5);
      const color = colors[PLANE[v]?.[u]];
      if (color) { g.fillStyle = color; g.fillRect(x, y, 1, 1); }
    }
    frames.push(frame);
  }
  return frames;
}
const SPRITES = [planeSprites('#ee3322', '#991111'), planeSprites('#3355ee', '#112299')];
const WRECK = planeSprites('#444444', '#222222');

// Everything in the world is drawn twice near an edge, because the sky wraps round.
function wrapped(x, margin, draw) {
  draw(x);
  if (x < margin) draw(x + W);
  if (x > W - margin) draw(x - W);
}
function drawPlane(sprites, x, y, a, spin) {
  const frame = sprites[((Math.round(a / (Math.PI / 16)) % 32) + 32) % 32];
  wrapped(Math.round(x), 14, px => {
    ctx.drawImage(frame, px - 11, Math.round(y) - 11);
    if (spin && Math.floor(performance.now() / 40) % 2) {
      const nx = px + Math.cos(a) * 8, ny = Math.round(y) + Math.sin(a) * 8;
      ctx.fillStyle = '#ddd';
      for (let i = -4; i <= 4; i++) ctx.fillRect(Math.round(nx - Math.sin(a) * i), Math.round(ny + Math.cos(a) * i), 1, 1);
    }
  });
}
function drawPilot(p, team) {
  const y = Math.round(p.y);
  wrapped(Math.round(p.x), 12, x => {
    if (p.chute) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - 4, y - 16, 8, 1); ctx.fillRect(x - 6, y - 15, 12, 2); ctx.fillRect(x - 7, y - 13, 14, 2);
      ctx.fillStyle = TEAM[team];
      ctx.fillRect(x - 2, y - 16, 4, 5);
      ctx.fillStyle = '#eee';
      for (let i = 0; i < 6; i++) { ctx.fillRect(x - 6 + i, y - 11 + i, 1, 1); ctx.fillRect(x + 5 - i, y - 11 + i, 1, 1); }
    }
    ctx.fillStyle = '#ffcc99'; ctx.fillRect(x - 1, y - 4, 2, 2);
    ctx.fillStyle = TEAM[team]; ctx.fillRect(x - 2, y - 2, 4, 3);
    ctx.fillStyle = '#222';
    const stride = p.ground && p.vx && Math.floor(performance.now() / 100) % 2;
    ctx.fillRect(x - (stride ? 2 : 1), y + 1, 1, 3); ctx.fillRect(x + (stride ? 1 : 0), y + 1, 1, 3);
  });
}

/* ---------- scenery ---------- */
const backdrop = document.createElement('canvas');
backdrop.width = W; backdrop.height = H;
(function paintBackdrop() {
  const g = backdrop.getContext('2d'), rect = (c, ...r) => { g.fillStyle = c; g.fillRect(...r); };
  // Copper-list style sky: flat bands in 12-bit colours.
  const sky = ['#26a', '#27b', '#38b', '#48c', '#59c', '#6ac', '#7bd', '#8bd', '#9cd', '#acd', '#bdd', '#cdc', '#ddc'];
  sky.forEach((c, i) => rect(c, 0, Math.floor(i * GROUND / sky.length), W, 20));
  for (let x = 0; x < W; x++) {
    const a = 2 * Math.PI * x / W; // whole periods only, so the hills join up at the wrap
    const far = 18 + 7 * Math.sin(a * 2 + 1) + 4 * Math.sin(a * 5);
    const near = 8 + 4 * Math.sin(a * 3) + 2 * Math.sin(a * 7 + 2);
    rect('#79a', x, GROUND - Math.round(far), 1, 40);
    rect('#586', x, GROUND - Math.round(near), 1, 40);
  }
  rect('#4a3', 0, GROUND, W, 2); rect('#382', 0, GROUND + 2, W, 4);
  for (const x of [14, 204]) rect('#998', x, GROUND + 1, 102, 2);
  // Hangar
  rect('#a43', 141, GROUND - 17, 38, 17);
  for (let i = 0; i < 9; i++) rect('#555', 140 + i * 2, GROUND - 17 - i, 40 - i * 4, 1);
  rect('#777', 140, GROUND - 17, 40, 1);
  rect('#311', 149, GROUND - 13, 22, 13); rect('#c65', 159, GROUND - 13, 2, 13);
  rect('#eee', 156, GROUND - 23, 8, 4); rect('#c22', 158, GROUND - 22, 4, 2);
})();

function drawCloud(cx, y, s) {
  wrapped(Math.round(cx), 40, x => {
    for (const [c, oy] of [['#bcd', 2], ['#fff', 0]]) {
      ctx.fillStyle = c;
      ctx.fillRect(x - 16 * s, y + oy, 32 * s, 6 * s);
      ctx.fillRect(x - 11 * s, y - 4 * s + oy, 13 * s, 5 * s);
      ctx.fillRect(x - 3 * s, y - 7 * s + oy, 13 * s, 8 * s);
    }
  });
}

/* ---------- particles (purely cosmetic, so client-side only) ---------- */
let particles = [];
function burst(x, y, n, speed, colors, life) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = Math.random() * speed;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.5 + Math.random() / 2),
      color: colors[i % colors.length], size: 1 + Math.floor(Math.random() * 3) });
  }
}
const FIRE = ['#ff0', '#f80', '#f30', '#fff', '#444'];

/* ---------- sound ---------- */
let audio = null, muted = false, engine = null;
function startAudio() {
  if (audio) { audio.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audio = new AC();
  const osc = audio.createOscillator(), filter = audio.createBiquadFilter(), gain = audio.createGain();
  osc.type = 'sawtooth'; filter.type = 'lowpass'; filter.frequency.value = 300; gain.gain.value = 0;
  osc.connect(filter).connect(gain).connect(audio.destination);
  osc.start();
  engine = { osc, gain };
}
function noise(duration, frequency, volume) {
  if (!audio || muted) return;
  const buffer = audio.createBuffer(1, audio.sampleRate * duration, audio.sampleRate), d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
  src.buffer = buffer; filter.type = 'lowpass'; filter.frequency.value = frequency; gain.gain.value = volume;
  src.connect(filter).connect(gain).connect(audio.destination);
  src.start();
}
function tone(from, to, duration, volume = 0.06, delay = 0) {
  if (!audio || muted) return;
  const t = audio.currentTime + delay, osc = audio.createOscillator(), gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(from, t); osc.frequency.linearRampToValueAtTime(to, t + duration);
  gain.gain.setValueAtTime(volume, t); gain.gain.linearRampToValueAtTime(0, t + duration);
  osc.connect(gain).connect(audio.destination);
  osc.start(t); osc.stop(t + duration);
}
const EVENTS = {
  shot: () => noise(0.09, 2500, 0.25),
  hit: (x, y) => { noise(0.15, 900, 0.4); burst(x, y, 8, 40, ['#ff0', '#888'], 0.4); },
  boom: (x, y) => { noise(0.9, 500, 0.8); burst(x, y, 45, 70, FIRE, 1.1); },
  splat: (x, y) => { tone(500, 90, 0.4); burst(x, y, 12, 35, ['#c22', '#fff'], 0.6); },
  stall: () => tone(420, 160, 0.35, 0.04),
  eject: () => tone(200, 800, 0.2),
  chute: () => noise(0.2, 1200, 0.3),
  land: (x, y) => { noise(0.1, 700, 0.2); burst(x, y + 5, 5, 15, ['#ba8'], 0.4); },
  fix: () => tone(600, 900, 0.1),
  home: () => { tone(520, 520, 0.09); tone(780, 780, 0.12, 0.06, 0.1); },
  go: () => tone(880, 880, 0.3),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.16, 0.07, i * 0.15)),
};

/* ---------- networking ---------- */
let socket = null, callsign = null, slot = -1, snaps = [], clockOffset = Infinity, connected = false;

function connect() {
  const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'login', name: callsign }));
  ws.onmessage = e => {
    const msg = JSON.parse(e.data);
    if (msg.t === 'state') onState(msg);
    else if (msg.t === 'welcome') {
      slot = msg.slot; connected = true; form.hidden = true; nameInput.blur();
      root.classList.add('flying');
      sendKeys(true);
    } else if (msg.t === 'error') {
      callsign = null; errorBox.textContent = msg.message; form.hidden = false;
      root.classList.remove('flying'); ws.close();
    }
  };
  ws.onclose = () => {
    if (ws !== socket) return;
    const wasFlying = connected;
    connected = false; slot = -1; snaps = []; clockOffset = Infinity;
    if (!callsign) return;
    if (wasFlying || form.hidden) setTimeout(connect, 1500);
    else { callsign = null; errorBox.textContent = 'Cannot reach the server. Is it running?'; }
  };
}
function onState(s) {
  const now = performance.now();
  // The fastest delivery seen is the best clock estimate; let it creep to follow drift.
  clockOffset = Math.min(clockOffset + 0.05, now - s.time);
  snaps.push(s);
  if (snaps.length > 20) snaps.shift();
  for (const [type, x, y] of s.events) EVENTS[type]?.(x, y);
}
form.addEventListener('submit', e => {
  e.preventDefault();
  if (callsign) return;
  errorBox.textContent = '';
  callsign = nameInput.value.trim();
  if (!callsign) return;
  try { localStorage.setItem('callsign', callsign); } catch { /* private mode */ }
  startAudio();
  nameInput.blur(); // puts the on-screen keyboard away
  connect();
});
try { nameInput.value = localStorage.getItem('callsign') || ''; } catch { /* private mode */ }
if (!matchMedia('(pointer: coarse)').matches) nameInput.focus();

/* ---------- input ---------- */
const BINDINGS = { ArrowLeft: 1, KeyA: 1, ArrowRight: 2, KeyD: 2, ArrowUp: 4, KeyW: 4, ArrowDown: 8, KeyS: 8,
  Space: 16, Enter: 16, KeyE: 32, KeyX: 32 };
const held = new Set();
let sentKeys = 0;
function sendKeys(force) {
  let k = 0;
  for (const h of held) k |= h.bit;
  if (!connected || (k === sentKeys && !force)) return;
  sentKeys = k;
  socket.send(JSON.stringify({ t: 'keys', k }));
}
const heldKeys = {};
addEventListener('keydown', e => {
  if (!form.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  startAudio();
  if (e.code === 'KeyM' && !e.repeat) toggleSound();
  const bit = BINDINGS[e.code];
  if (!bit) return;
  e.preventDefault();
  held.add(heldKeys[e.code] ??= { bit });
  sendKeys();
});
addEventListener('keyup', e => { held.delete(heldKeys[e.code]); sendKeys(); });
addEventListener('blur', () => { held.clear(); fingers.clear(); showFingers(); });

/* ---------- touch ---------- */
let touchMode = false;
const ejectButton = document.getElementById('eject'), soundButton = document.getElementById('sound');
const fullscreenButton = document.getElementById('fullscreen');
function enableTouch() { touchMode = true; root.classList.add('touch'); }
if (matchMedia('(pointer: coarse)').matches) enableTouch();
// Touchscreen laptops report a mouse as the main pointer, so also switch on first touch.
addEventListener('pointerdown', e => { if (e.pointerType === 'touch') enableTouch(); });

// Each finger owns whichever button is under it, so a thumb can slide between turns.
const fingers = new Map();
function moveFinger(e) {
  const old = fingers.get(e.pointerId);
  const button = document.elementFromPoint(e.clientX, e.clientY)?.closest('button[data-k]') || null;
  if (old && old.button === button) return;
  if (old) held.delete(old);
  const finger = { button, bit: button ? Number(button.dataset.k) : 0 };
  fingers.set(e.pointerId, finger);
  if (button) held.add(finger);
  showFingers();
}
function liftFinger(e) {
  if (!fingers.has(e.pointerId)) return;
  held.delete(fingers.get(e.pointerId));
  fingers.delete(e.pointerId);
  showFingers();
}
function showFingers() {
  const down = new Set([...fingers.values()].map(f => f.button));
  for (const b of document.querySelectorAll('button[data-k]')) b.classList.toggle('pressed', down.has(b));
  sendKeys();
}
for (const pad of document.querySelectorAll('.pad')) {
  pad.addEventListener('pointerdown', e => {
    e.preventDefault();
    startAudio();
    moveFinger(e);
  });
  pad.addEventListener('contextmenu', e => e.preventDefault());
}
addEventListener('pointermove', e => { if (fingers.has(e.pointerId)) moveFinger(e); });
addEventListener('pointerup', e => { if (e.pointerType === 'touch') startAudio(); liftFinger(e); });
addEventListener('pointercancel', liftFinger);

function toggleSound() {
  muted = !muted;
  soundButton.classList.toggle('off', muted);
  soundButton.setAttribute('aria-pressed', String(muted));
}
soundButton.addEventListener('click', toggleSound);
fullscreenButton.hidden = !document.fullscreenEnabled; // iPhones don't offer it to web pages
fullscreenButton.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) return await document.exitFullscreen();
    await root.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch { /* not every browser can lock the orientation */ }
});

/* ---------- interpolation ---------- */
const mix = (a, b, f) => a + (b - a) * f;
const mixX = (a, b, f) => { let d = b - a; if (d > W / 2) d -= W; if (d < -W / 2) d += W; return (a + d * f + W) % W; };
const mixA = (a, b, f) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f;

function view(now) {
  if (!snaps.length) return null;
  const time = now - clockOffset - DELAY;
  let i = snaps.length - 1;
  while (i > 0 && snaps[i - 1].time > time) i--;
  const b = snaps[i], a = snaps[i - 1] || b;
  const f = b === a ? 1 : Math.max(0, Math.min(1, (time - a.time) / (b.time - a.time)));
  const blend = (listA, listB) => listB.map(q => {
    const p = listA.find(o => o[0] === q[0]) || q;
    return [q[0], mixX(p[1], q[1], f), mix(p[2], q[2], f), q[3]];
  });
  const players = b.players.map((q, n) => {
    const p = a.players[n];
    // Don't slide across the map on respawn or when changing between plane and pilot.
    if (!q || !p || p.mode !== q.mode || (q.shield && !p.shield)) return q;
    return { ...q, x: mixX(p.x, q.x, f), y: mix(p.y, q.y, f), a: mixA(p.a, q.a, f) };
  });
  return { ...b, players, bullets: blend(a.bullets, b.bullets), wrecks: blend(a.wrecks, b.wrecks) };
}

/* ---------- drawing ---------- */
function drawHud(s) {
  ctx.fillStyle = '#000'; ctx.fillRect(0, GROUND + 6, W, H - GROUND - 6);
  s.players.forEach((p, i) => {
    const right = i === 1, edge = right ? W - 6 : 6, align = right ? 'right' : 'left';
    if (!p) { text('NO PILOT', edge, 241, '#777', 1, align); return; }
    text(p.name, edge, 236, i === slot ? '#ff0' : '#fff', 1, align);
    text(String(p.score), right ? 178 : 142, 238, TEAM[i] === '#3355ee' ? '#79f' : '#f64', 3, right ? 'left' : 'right');
    const bar = (y, fraction, color) => {
      const w = Math.round(50 * fraction);
      ctx.fillStyle = '#333'; ctx.fillRect(right ? edge - 50 : edge, y, 50, 3);
      ctx.fillStyle = color; ctx.fillRect(right ? edge - w : edge, y, w, 3);
    };
    const flying = p.mode === 'plane';
    bar(244, flying ? p.hp / MAX_HP : 0, p.hp > 1 ? '#3c3' : '#f33');
    bar(249, flying ? p.thr : 0, '#fa0');
    if (flying && p.stalled) text('STALL', right ? edge - 54 : edge + 54, 244, '#f33', 1, align);
  });
  text('-', W / 2, 238, '#777', 3, 'center');
}
function drawMessages(s) {
  const me = s.players[slot], small = touchMode ? 2 : 1; // phone screens need bigger lettering
  if (s.phase === 'waiting') {
    banner('WAITING FOR AN OPPONENT', 50, '#ff0', 2);
    banner('PRACTISE WHILE YOU WAIT', 66, '#fff', small);
  } else if (s.phase === 'countdown') {
    banner(String(s.timer), 60, '#ff0', 8);
    banner('FIRST TO 10', 110, '#fff', 2);
  } else if (s.phase === 'over') {
    banner(`${s.players[s.winner].name} WINS!`, 60, '#ff0', 3);
    if (me) banner(me.ready ? 'WAITING FOR THE OTHER PILOT' : 'PRESS FIRE FOR A REMATCH', 86, '#fff', small);
  }
  if (slot < 0) banner('SPECTATING - YOU ARE NEXT IN LINE', 6, '#fff', small);
  else if (me && s.phase !== 'over') {
    let hint = '', color = '#fff';
    if (me.mode === 'pilot') hint = me.ground ? 'WALK TO THE HANGAR' : me.chute ? '' : touchMode ? 'TAP CHUTE!' : 'UP: OPEN PARACHUTE';
    else if (me.mode === 'plane' && me.ground && s.phase !== 'countdown') {
      hint = me.speed <= 42 ? (touchMode ? 'HOLD + THROTTLE' : 'UP: THROTTLE') : Math.cos(me.a) > 0 ? 'LEFT: LIFT OFF' : 'RIGHT: LIFT OFF';
    } else if (me.mode === 'plane' && !me.ground) {
      if (me.stalled) {
        hint = 'STALL - NOSE DOWN TO RECOVER';
        color = Math.floor(performance.now() / 220) % 2 ? '#f44' : '#fff';
      } else if (me.speed < STALL_WARN) { hint = 'LOW SPEED'; color = '#ff0'; }
    }
    if (hint) banner(hint, 150, color, small);
  }
}

let lastFrame = performance.now(), smokeTimer = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const s = view(now);
  ctx.drawImage(backdrop, 0, 0);

  if (s) {
    for (const [, x, y, a] of s.wrecks) drawPlane(WRECK, x, y, a, false);
    smokeTimer += dt;
    const puff = smokeTimer > 0.05;
    if (puff) smokeTimer = 0;
    s.players.forEach((p, i) => {
      if (!p || p.mode === 'dead') return;
      if (p.mode === 'pilot') return drawPilot(p, i);
      if (puff && p.hp < MAX_HP) {
        particles.push({ x: p.x - Math.cos(p.a) * 7, y: p.y - Math.sin(p.a) * 7, vx: 0, vy: -8, life: 0.8,
          color: p.hp === 1 ? ['#222', '#f60', '#444'][Math.floor(Math.random() * 3)] : '#999', size: 2 });
      }
      if (p.shield && s.phase !== 'countdown' && Math.floor(now / 80) % 2) return;
      drawPlane(SPRITES[i], p.x, p.y, p.a, p.thr > 0);
    });
    for (const [, x, y] of s.bullets) {
      ctx.fillStyle = '#000'; ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      ctx.fillStyle = '#ff0'; ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  } else {
    drawPlane(SPRITES[0], (now / 25) % W, 40 + 8 * Math.sin(now / 900), 0, true);
    drawPlane(SPRITES[1], W - (now / 25 + 90) % W, 95 + 8 * Math.sin(now / 700), Math.PI, true);
  }

  particles = particles.filter(p => {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.life <= 0 || p.y > GROUND) return false;
    ctx.fillStyle = p.color; ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    return true;
  });

  // Clouds go on top: they are there to hide in. Server time keeps both screens identical.
  const t = s ? s.time / 1000 : now / 1000;
  drawCloud((70 + t * 5) % W, 62, 1);
  drawCloud((230 + t * 3) % W, 112, 1);

  // Once you have bailed out, the eject button opens the parachute instead.
  const bailedOut = s?.players[slot]?.mode === 'pilot';
  if (bailedOut !== (ejectButton.dataset.k === String(KEY.UP))) {
    ejectButton.dataset.k = bailedOut ? KEY.UP : KEY.EJECT;
    ejectButton.textContent = bailedOut ? 'Chute' : 'Eject';
  }

  if (s) { drawHud(s); drawMessages(s); }
  else {
    ctx.fillStyle = '#000'; ctx.fillRect(0, GROUND + 6, W, H);
    banner('BIPLANE DUEL', 62, '#ff0', 5);
    if (callsign) banner('CONNECTING...', 130, '#fff', 2);
  }
  if (engine) {
    const me = s?.players[slot], on = me && me.mode === 'plane' && me.thr > 0 && !muted;
    engine.gain.gain.setTargetAtTime(on ? 0.05 : 0, audio.currentTime, 0.05);
    if (on) engine.osc.frequency.setTargetAtTime(35 + 30 * me.thr + me.speed / 5, audio.currentTime, 0.05);
  }
}
requestAnimationFrame(frame);
