'use strict';
// The whole simulation. No networking here: feed it inputs, call step(), read snapshot().
// Units are pixels and seconds; y points down; angle 0 = right, positive = clockwise.

const W = 320;            // the world wraps horizontally
const GROUND = 226;
const CEILING = 8;
const HANGAR = { x: 160, halfW: 20, top: GROUND - 26 };

const KEY = { LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, FIRE: 16, EJECT: 32 };

const T = {
  thrust: 50, drag: 0.6, gravity: 45, maxSpeed: 130, throttleRate: 2,
  turnRate: 2.7, takeoffSpeed: 42, stallSpeed: 26, recoverSpeed: 46, brake: 35,
  landingAngle: 0.45, landingSpeed: 105, wheelHeight: 5,
  hp: 3, repairTime: 1.5, spawnShield: 2, respawn: 2,
  bulletSpeed: 200, bulletLife: 0.9, reload: 0.28, planeRadius: 7,
  pilotGravity: 130, chuteFall: 24, safeFall: 80, walk: 38,
  winScore: 10, countdown: 3,
};

const wrap = x => ((x % W) + W) % W;
const dx = (a, b) => { const d = wrap(a - b); return d > W / 2 ? d - W : d; };
const normAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const inHangar = (x, y, r) => Math.abs(x - HANGAR.x) < HANGAR.halfW + r && y > HANGAR.top - r;

class Game {
  constructor() {
    this.time = 0;
    this.players = [null, null];
    this.bullets = [];
    this.wrecks = [];
    this.events = [];
    this.nextId = 1;
    this.phase = 'waiting'; // waiting (solo practice) | countdown | playing | over
    this.timer = 0;
    this.winner = -1;
  }

  addPlayer(slot, name) {
    this.players[slot] = { name, score: 0, keys: 0, pressed: 0, ready: false };
    this.spawn(slot);
    if (this.players[0] && this.players[1]) this.startMatch();
  }

  removePlayer(slot) {
    this.players[slot] = null;
    this.bullets = [];
    this.phase = 'waiting';
    this.winner = -1;
    const other = this.players[1 - slot];
    if (other) other.score = 0;
  }

  startMatch() {
    this.phase = 'countdown';
    this.timer = T.countdown;
    this.winner = -1;
    this.bullets = [];
    this.wrecks = [];
    this.players.forEach((p, i) => { p.score = 0; p.ready = false; this.spawn(i); });
  }

  setKeys(slot, keys) {
    const p = this.players[slot];
    if (!p) return;
    p.pressed |= keys & ~p.keys; // latched so a tap shorter than a tick still counts
    p.keys = keys;
  }

  spawn(slot) {
    Object.assign(this.players[slot], {
      mode: 'plane', x: slot ? W - 36 : 36, y: GROUND - T.wheelHeight,
      angle: slot ? Math.PI : 0, speed: 0, throttle: 0, sink: 0,
      grounded: true, stalled: false, hp: T.hp, repair: 0,
      reload: 0, shield: T.spawnShield, respawn: 0,
      vx: 0, vy: 0, chute: false,
    });
  }

  emit(type, x, y) { this.events.push([type, Math.round(x), Math.round(y)]); }

  award(slot, points) {
    if (this.phase === 'playing' && this.players[slot]) this.players[slot].score += points;
  }

  // The pilot is lost, with or without the plane; the opponent scores.
  kill(slot, points) {
    const p = this.players[slot];
    if (p.mode === 'dead') return;
    this.emit(p.mode === 'plane' ? 'boom' : 'splat', p.x, p.y);
    p.mode = 'dead';
    p.respawn = T.respawn;
    this.award(1 - slot, points);
  }

  step(dt) {
    this.time += dt;
    if (this.phase === 'countdown') {
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = 'playing'; this.emit('go', W / 2, 60); }
    } else {
      this.players.forEach((p, i) => { if (p) this.stepPlayer(p, i, dt); });
      this.stepBullets(dt);
      this.stepWrecks(dt);
      this.checkCollision();
    }
    if (this.phase === 'playing') this.checkWin();
    else if (this.phase === 'over') this.checkRematch(dt);
    for (const p of this.players) if (p) p.pressed = 0;
  }

  checkWin() {
    const [a, b] = this.players;
    // On a tie at or above the target, play on until someone leads.
    if (Math.max(a.score, b.score) >= T.winScore && a.score !== b.score) {
      this.phase = 'over';
      this.timer = 2; // ignore fire briefly so nobody skips the result by accident
      this.winner = a.score > b.score ? 0 : 1;
      this.emit('win', W / 2, 60);
    }
  }

  checkRematch(dt) {
    this.timer -= dt;
    if (this.timer > 0) return;
    for (const p of this.players) if (p.pressed & KEY.FIRE) p.ready = true;
    if (this.players.every(p => p.ready)) this.startMatch();
  }

  stepPlayer(p, slot, dt) {
    if (p.mode === 'plane') this.stepPlane(p, slot, dt);
    else if (p.mode === 'pilot') this.stepPilot(p, slot, dt);
    else if ((p.respawn -= dt) <= 0) this.spawn(slot);
  }

  stepPlane(p, slot, dt) {
    const k = p.keys | p.pressed;
    p.shield = Math.max(0, p.shield - dt);
    p.reload = Math.max(0, p.reload - dt);
    if (k & KEY.UP) p.throttle = Math.min(1, p.throttle + T.throttleRate * dt);
    if (k & KEY.DOWN) p.throttle = Math.max(0, p.throttle - T.throttleRate * dt);
    const turn = (k & KEY.RIGHT ? 1 : 0) - (k & KEY.LEFT ? 1 : 0);

    if (p.grounded) this.taxi(p, turn, k, dt);
    else this.fly(p, turn, dt);

    p.x = wrap(p.x + Math.cos(p.angle) * p.speed * dt);
    if (!p.grounded) p.y += (Math.sin(p.angle) * p.speed + p.sink) * dt;
    if (p.y < CEILING) p.y = CEILING;

    if (inHangar(p.x, p.y, 4)) return this.kill(slot, 1);
    if (!p.grounded && p.y >= GROUND - T.wheelHeight) {
      p.y = GROUND - T.wheelHeight;
      if (!this.canLand(p)) return this.kill(slot, 1);
      p.grounded = true;
      p.angle = Math.cos(p.angle) < 0 ? Math.PI : 0;
      p.repair = 0;
      this.emit('land', p.x, p.y);
    }

    if (p.pressed & KEY.EJECT && !p.grounded) return this.eject(p);
    if (k & KEY.FIRE && p.reload === 0 && !p.grounded) this.fire(p, slot);
  }

  canLand(p) {
    const tilt = Math.asin(Math.abs(Math.sin(p.angle)));
    return !p.stalled && tilt < T.landingAngle && p.speed < T.landingSpeed;
  }

  taxi(p, turn, k, dt) {
    const facing = Math.cos(p.angle) < 0 ? -1 : 1;
    p.speed += (T.thrust * p.throttle - T.drag * p.speed) * dt;
    if (k & KEY.DOWN || p.throttle === 0) p.speed -= T.brake * dt;
    p.speed = Math.max(0, p.speed);

    const noseUp = turn === -facing;
    if (noseUp && p.speed > T.takeoffSpeed) {
      p.grounded = false;
      p.shield = Math.min(p.shield, 1);
      p.angle -= facing * 0.12;
      p.y -= 1;
    } else if (turn === facing && p.speed < 12 && p.pressed & (KEY.LEFT | KEY.RIGHT)) {
      p.angle = facing > 0 ? Math.PI : 0; // turn round on the spot
      p.speed = 0;
    }

    // Parked planes get patched up by the ground crew.
    if (p.speed < 1 && p.hp < T.hp) {
      p.repair += dt;
      if (p.repair >= T.repairTime) { p.repair = 0; p.hp++; this.emit('fix', p.x, p.y); }
    }
  }

  fly(p, turn, dt) {
    if (p.stalled) {
      // Nose falls through until there is enough airspeed to fly again.
      const toDown = normAngle(Math.PI / 2 - p.angle);
      p.angle += clamp(toDown, -2.2 * dt, 2.2 * dt) + turn * 0.7 * dt;
      p.sink = Math.min(45, p.sink + 60 * dt);
      if (p.speed > T.recoverSpeed) p.stalled = false;
    } else {
      p.angle += turn * T.turnRate * dt;
      p.sink = Math.max(0, p.sink - 60 * dt);
      if (p.speed < T.stallSpeed) { p.stalled = true; this.emit('stall', p.x, p.y); }
    }
    p.angle = normAngle(p.angle);
    const power = p.hp === 1 ? 0.85 : 1; // a badly shot-up engine is a little weaker
    p.speed += (T.thrust * power * p.throttle - T.drag * p.speed + T.gravity * Math.sin(p.angle)) * dt;
    p.speed = clamp(p.speed, 0, T.maxSpeed);
  }

  fire(p, slot) {
    p.reload = T.reload;
    p.shield = 0;
    const c = Math.cos(p.angle), s = Math.sin(p.angle);
    const v = T.bulletSpeed + p.speed * 0.5;
    this.bullets.push({
      id: this.nextId++, owner: slot, life: T.bulletLife,
      x: wrap(p.x + c * 10), y: p.y + s * 10, vx: c * v, vy: s * v,
    });
    this.emit('shot', p.x, p.y);
  }

  eject(p) {
    const vx = Math.cos(p.angle) * p.speed, vy = Math.sin(p.angle) * p.speed;
    this.wrecks.push({ id: this.nextId++, x: p.x, y: p.y, vx, vy, angle: p.angle });
    Object.assign(p, { mode: 'pilot', vx: vx * 0.4, vy: -85, chute: false, grounded: false, y: p.y - 4 });
    this.emit('eject', p.x, p.y);
  }

  stepPilot(p, slot, dt) {
    const k = p.keys | p.pressed;
    const turn = (k & KEY.RIGHT ? 1 : 0) - (k & KEY.LEFT ? 1 : 0);
    if (p.grounded) {
      p.vx = turn * T.walk;
    } else {
      if (k & KEY.UP && !p.chute && p.vy > 0) { p.chute = true; this.emit('chute', p.x, p.y); }
      p.vy += T.pilotGravity * dt;
      if (p.chute) {
        p.vy = Math.min(p.vy, T.chuteFall);
        p.vx += (turn * 26 - p.vx) * 3 * dt;
      } else {
        p.vx *= 1 - 0.5 * dt;
      }
      p.y = Math.max(CEILING, p.y + p.vy * dt);
    }
    p.x = wrap(p.x + p.vx * dt);

    const hitsHangar = inHangar(p.x, p.y, 0);
    if (!p.grounded && (hitsHangar || p.y >= GROUND - 4)) {
      if (p.vy > T.safeFall) return this.kill(slot, 1);
      p.grounded = true;
      p.chute = false;
      p.y = GROUND - 4;
      p.vy = 0;
    }
    if (hitsHangar) { this.spawn(slot); this.emit('home', p.x, p.y); }
  }

  stepBullets(dt) {
    this.bullets = this.bullets.filter(b => {
      b.x = wrap(b.x + b.vx * dt);
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.y < -5 || b.y > GROUND || inHangar(b.x, b.y, 0)) return false;
      return !this.bulletHits(b);
    });
  }

  bulletHits(b) {
    const slot = 1 - b.owner, p = this.players[slot];
    if (!p || p.mode === 'dead') return false;
    const ox = Math.abs(dx(b.x, p.x)), oy = b.y - p.y;
    if (p.mode === 'plane') {
      if (Math.hypot(ox, oy) > T.planeRadius) return false;
      if (p.shield > 0) return true;
      if (--p.hp <= 0) this.kill(slot, 1);
      else this.emit('hit', p.x, p.y);
      return true;
    }
    if (ox < 4 && Math.abs(oy) < 6) { this.kill(slot, 2); return true; }
    if (p.chute && ox < 8 && oy < -5 && oy > -17) { // holed parachute: long way down
      p.chute = false;
      p.vy = Math.max(p.vy, 30);
      this.emit('hit', p.x, p.y - 10);
      return true;
    }
    return false;
  }

  stepWrecks(dt) {
    this.wrecks = this.wrecks.filter(w => {
      w.vy += 70 * dt;
      w.x = wrap(w.x + w.vx * dt);
      w.y += w.vy * dt;
      w.angle = Math.atan2(w.vy, w.vx);
      if (w.y < GROUND - 4 && !inHangar(w.x, w.y, 4)) return true;
      this.emit('boom', w.x, w.y);
      return false;
    });
  }

  checkCollision() {
    const [a, b] = this.players;
    if (!a || !b || a.mode !== 'plane' || b.mode !== 'plane' || a.shield > 0 || b.shield > 0) return;
    if (Math.hypot(dx(a.x, b.x), a.y - b.y) < 10) { this.kill(0, 1); this.kill(1, 1); }
  }

  // Compact state for the clients. Drains the event queue.
  snapshot() {
    const r = v => Math.round(v * 10) / 10;
    const events = this.events;
    this.events = [];
    return {
      t: 'state', time: Math.round(this.time * 1000), phase: this.phase,
      timer: Math.ceil(this.timer), winner: this.winner, events,
      players: this.players.map(p => p && {
        name: p.name, score: p.score, ready: p.ready, mode: p.mode,
        x: r(p.x), y: r(p.y), a: Math.round(p.angle * 100) / 100, hp: p.hp,
        speed: Math.round(p.speed), thr: r(p.throttle), stalled: p.stalled,
        ground: p.grounded, shield: p.shield > 0, chute: p.chute, vx: r(p.vx),
      }),
      bullets: this.bullets.map(b => [b.id, r(b.x), r(b.y)]),
      wrecks: this.wrecks.map(w => [w.id, r(w.x), r(w.y), Math.round(w.angle * 100) / 100]),
    };
  }
}

module.exports = { Game, KEY, T, W, GROUND, HANGAR };
