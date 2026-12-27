'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game, KEY, T, GROUND, HANGAR } = require('../game');

const run = (g, seconds, each) => { for (let i = 0; i < seconds * 60; i++) { each?.(); g.step(1 / 60); } };
function match() {
  const g = new Game();
  g.addPlayer(0, 'RED'); g.addPlayer(1, 'BLUE');
  run(g, T.countdown + 0.1);
  assert.equal(g.phase, 'playing');
  return g;
}
const airborne = (g, slot, props) => Object.assign(g.players[slot],
  { grounded: false, shield: 0, y: 100, speed: 80, throttle: 1 }, props);

test('both planes can take off and clear the hangar', () => {
  for (const slot of [0, 1]) {
    const g = match(), up = slot ? KEY.RIGHT : KEY.LEFT;
    g.setKeys(slot, KEY.UP);
    run(g, 5, () => {
      const p = g.players[slot];
      const climb = -Math.sin(p.angle);
      g.setKeys(slot, KEY.UP | (climb < 0.5 ? up : 0));
    });
    assert.equal(g.players[slot].mode, 'plane');
    assert.equal(g.players[slot].grounded, false);
    assert.ok(g.players[slot].y < HANGAR.top, `y=${g.players[slot].y}`);
    assert.equal(g.players[1 - slot].score, 0);
  }
});

test('climbing vertically stalls, and the plane recovers if high enough', () => {
  const g = match();
  const p = airborne(g, 0, { x: 60, y: 90, angle: -Math.PI / 2 });
  let stalled = false, recovered = false;
  run(g, 4, () => { stalled ||= p.stalled; if (stalled && !p.stalled) recovered = true; });
  assert.ok(stalled && recovered);
});

test('shallow touchdown lands and repairs; steep one crashes', () => {
  let g = match();
  let p = airborne(g, 0, { x: 200, y: 215, angle: 0.2, speed: 60, throttle: 0, hp: 1 });
  run(g, 6);
  assert.equal(p.mode, 'plane'); assert.ok(p.grounded); assert.equal(p.hp, T.hp);
  g = match();
  airborne(g, 0, { x: 60, y: 200, angle: 1.2 });
  run(g, 1);
  assert.equal(g.players[0].mode, 'dead'); assert.equal(g.players[1].score, 1);
});

test('three hits shoot a plane down for one point', () => {
  const g = match();
  airborne(g, 0, { x: 60, angle: 0 });
  g.setKeys(0, KEY.FIRE);
  run(g, 1.2, () => { if (g.players[1].mode === 'plane') airborne(g, 1, { x: 110, y: g.players[0].y, angle: 0 }); g.players[0].x = 60; });
  assert.equal(g.players[1].mode, 'dead'); assert.equal(g.players[0].score, 1);
});

test('ejecting, parachuting and walking home costs nothing', () => {
  const g = match();
  const p = airborne(g, 0, { x: 90, angle: 0, speed: 40 });
  g.setKeys(0, KEY.EJECT); g.step(1 / 60);
  assert.equal(p.mode, 'pilot');
  run(g, 15, () => g.setKeys(0, p.mode === 'pilot' ? KEY.UP | (p.x < HANGAR.x ? KEY.RIGHT : KEY.LEFT) : 0));
  assert.equal(p.mode, 'plane'); assert.equal(p.hp, T.hp); assert.equal(g.players[1].score, 0);
});

test('falling without a parachute is fatal', () => {
  const g = match();
  airborne(g, 0, { x: 90, angle: 0 });
  g.setKeys(0, KEY.EJECT);
  run(g, 3);
  assert.equal(g.players[1].score, 1);
});

test('collision scores for both; a tie at the target plays on; rematch resets', () => {
  const g = match(), [a, b] = g.players;
  a.score = b.score = T.winScore - 1;
  airborne(g, 0, { x: 60, angle: 0 }); airborne(g, 1, { x: 64, angle: 0 });
  g.step(1 / 60);
  assert.deepEqual([a.score, b.score, g.phase], [10, 10, 'playing']);
  a.score++; g.step(1 / 60);
  assert.equal(g.phase, 'over'); assert.equal(g.winner, 0);
  run(g, 2.1);
  g.setKeys(0, KEY.FIRE); g.setKeys(1, KEY.FIRE); g.step(1 / 60);
  assert.equal(g.phase, 'countdown'); assert.equal(a.score, 0);
});

test('random input never produces invalid state', () => {
  const g = match();
  for (let i = 0; i < 100000; i++) {
    if (i % 7 === 0) g.setKeys(i % 2, Math.floor(Math.random() * 64));
    g.step(1 / 60);
    for (const p of g.players) {
      assert.ok([p.x, p.y, p.angle, p.speed].every(Number.isFinite));
      assert.ok(p.x >= 0 && p.x <= 320 && p.y <= GROUND + 5);
    }
  }
});
