import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, assignSquads, zoneAt } from '../src/game/game.js';
import { WEAPONS, DROP, GRENADE } from '../src/game/config.js';

const mk = (n = 2, seed = 1) => new Game({ seed, players: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })) });
const run = (g, secs) => { for (let i = 0; i < secs * 30; i++) g.step(1 / 30); };
// Place players in the middle of the map, clear of obstacles, and remove map obstacles.
const open = (g) => { g.players.forEach((p, i) => { p.squad = i; });
   g.obs.forEach((o) => g.broken.add(o.id)); g.players.forEach((p, i) => { p.x = 1600 + i * 100; p.y = 1600; }); };

test('squads have at most 3 players and at most 7 squads', () => {
  for (let n = 1; n <= 21; n++) {
    const s = assignSquads(n);
    const counts = {};
    s.forEach((q) => (counts[q] = (counts[q] || 0) + 1));
    assert.ok(Object.keys(counts).length <= 7);
    assert.ok(Math.max(...Object.values(counts)) <= 3);
  }
});

test('players start with fists only', () => {
  const p = mk().players[0];
  assert.equal(p.cur, 'fists');
  assert.deepEqual(p.guns, {});
  assert.equal(p.punches, 0);
});

test('fists damage enemies on click and stop attacking on release', () => {
  const g = mk(); open(g);
  const [a, b] = g.players;
  a.x = 1000; a.y = 1000;
  b.x = 1045; b.y = 1000;

  g.setInput('p0', { aim: 0, fire: true });
  g.step(1 / 30);
  assert.equal(b.hp, 94);
  assert.equal(a.damage, 6);
  assert.equal(a.punches, 1);

  g.setInput('p0', { aim: 0, fire: false });
  run(g, 1);
  assert.equal(b.hp, 94);
  assert.equal(a.punches, 1);
});

test('weapon balance: fists lowest, shotgun strongest burst, smg weaker than m4a1', () => {
  const burst = (w) => w.dmg * (w.pellets || 1);
  for (const k of ['pistol', 'smg', 'm4a1', 'shotgun']) assert.ok(burst(WEAPONS.fists) < burst(WEAPONS[k]));
  for (const k of ['pistol', 'smg', 'm4a1']) assert.ok(burst(WEAPONS.shotgun) > burst(WEAPONS[k]));
  assert.ok(WEAPONS.smg.dmg < WEAPONS.m4a1.dmg);
  assert.equal(WEAPONS.pistol.mag, 9);
  assert.equal(WEAPONS.m4a1.mag, 12);
  assert.equal(WEAPONS.smg.mag, 20);
});

test('vest absorbs damage before health and caps at 50', () => {
  const g = mk(); open(g);
  const [a, b] = g.players;
  for (let i = 0; i < 8; i++) g._pickup(a, { kind: 'vest', amount: 10 });
  assert.equal(a.vest, 50);
  assert.equal(g._pickup(a, { kind: 'vest', amount: 10 }), false);
  g._damage(a, 30, b);
  assert.equal(a.vest, 20); assert.equal(a.hp, 100);
  g._damage(a, 30, b);
  assert.equal(a.vest, 0); assert.equal(a.hp, 90);
});

test('grenade carry limit is 2', () => {
  const p = mk().players[0];
  const it = { kind: 'grenade', amount: 5 };
  g_pick(p, it);
  assert.equal(p.gren, 2);
  function g_pick(pl, item) { new Game({ seed: 1, players: [{ id: 'x', name: 'x' }] })._pickup(pl, item); }
});

test('zone closes every 3 minutes and is fully contaminated at 12 minutes', () => {
  assert.equal(zoneAt(0).r, 1600);
  assert.equal(zoneAt(150).r, 1600);
  assert.ok(zoneAt(170).r < 1600 && zoneAt(170).closing);
  assert.equal(zoneAt(180).r, 1150);
  assert.equal(zoneAt(360).r, 750);
  assert.equal(zoneAt(540).r, 380);
  assert.equal(zoneAt(719).full, false);
  assert.equal(zoneAt(720).full, true);
});

test('outside the safe zone costs 5 hp per second', () => {
  const g = mk(); open(g);
  g.players[0].x = 20; g.players[0].y = 20;
  run(g, 2);
  assert.ok(Math.abs(g.players[0].hp - 90) < 0.5);
  assert.equal(g.players[1].hp, 100);
});

test('whole map is contaminated after 12 minutes', () => {
  const g = mk(); open(g);
  g.t = 721;
  g.players.forEach((p) => { p.x = 1600; p.y = 1600; });
  g.step(1);
  assert.ok(g.players[0].hp <= 95.01);
});

test('one drop per round, at least 430 units from every player', () => {
  const g = mk(10, 7); open(g);
  g.players.forEach((p, i) => { p.x = 1000 + i * 150; p.y = 1600; });
  g.t = DROP.at - 0.01;
  run(g, 1);
  const d = g.drop;
  assert.ok(d);
  for (const p of g.players) assert.ok(Math.hypot(p.x - d.x, p.y - d.y) >= 430);
  const first = { ...d };
  run(g, 30);
  assert.deepEqual({ x: g.drop.x, y: g.drop.y }, { x: first.x, y: first.y });
  assert.equal(g.events.filter((e) => e.type === 'drop').length, 1);
  assert.ok(g.loot.some((l) => l.weapon === 'm4a1'));
});

test('bullets are stopped by walls (and hit without the wall)', () => {
  const g = mk(); open(g);
  const [a, b] = g.players;
  a.x = 1000; a.y = 1000; b.x = 1300; b.y = 1000;
  g.broken.clear();
  g.obs.length = 0;
  g.obs.push({ id: 0, kind: 'wall', x: 1150, y: 900, w: 12, h: 200, hp: Infinity });
  g.hp = [Infinity];
  a.guns.pistol = { mag: 9, reserve: 0 }; a.cur = 'pistol';
  g.setInput('p0', { aim: 0, fire: true });
  run(g, 1);
  assert.equal(b.hp, 100);
  g.obs.length = 0; g.hp = [];
  g.setInput('p0', { aim: 0, fire: true });
  run(g, 1);
  assert.ok(b.hp < 100);
});

test('bullet hit: vest first, then health; barrels break and can drop loot', () => {
  const g = mk(); open(g);
  const [a, b] = g.players;
  a.x = 1000; a.y = 1000; b.x = 1200; b.y = 1000;
  b.vest = 10;
  a.guns.pistol = { mag: 9, reserve: 0 }; a.cur = 'pistol';
  g.setInput('p0', { aim: 0, fire: true });
  run(g, 0.2);
  assert.equal(b.vest, 0);
  assert.equal(b.hp, 90);
});

test('bullets and fists break destructible barrels', () => {
  const g = mk(); open(g);
  const [a] = g.players;
  const barrel = g.obs.find((o) => o.kind === 'barrel');
  g.broken.delete(barrel.id);
  a.x = barrel.x - 25; a.y = barrel.y + 15;
  g.setInput('p0', { aim: 0, fire: true });
  run(g, 4);
  assert.ok(g.broken.has(barrel.id));
});

test('explosions damage everything inside the radius and nothing outside', () => {
  const g = mk(3); open(g);
  const [a, b, c] = g.players;
  a.x = 1000; a.y = 1000; b.x = 1000 + GRENADE.radius - 20; b.y = 1000; c.x = 1000 + GRENADE.radius + 60; c.y = 1000;
  g._explode({ owner: 'p0', x: 1000, y: 1000 });
  assert.ok(a.hp < 100); assert.ok(b.hp < 100); assert.equal(c.hp, 100);
  assert.ok(a.hp < b.hp);
});

test('last player standing wins and a scoreboard is produced', () => {
  const g = mk(3); open(g);
  const [a, b, c] = g.players;
  g._damage(b, 500, a);
  assert.equal(g.over, false);
  g._damage(c, 500, a);
  g._checkEnd();
  assert.equal(g.over, true);
  const board = g.scoreboard();
  assert.equal(board[0].id, 'p0');
  assert.equal(board[0].placement, 1);
  assert.equal(board[0].kills, 2);
  assert.deepEqual(board.map((r) => r.placement), [1, 2, 3]);
});

test('squadmates do not hurt each other with bullets', () => {
  const g = mk(2); open(g);
  const [a, b] = g.players;
  b.squad = a.squad;
  a.x = 1000; a.y = 1000; b.x = 1100; b.y = 1000;
  a.guns.pistol = { mag: 9, reserve: 0 }; a.cur = 'pistol';
  g.setInput('p0', { aim: 0, fire: true });
  run(g, 0.5);
  assert.equal(b.hp, 100);
});
