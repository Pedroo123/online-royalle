import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, assignSquads, zoneAt } from '../src/game/game.js';
import { WEAPONS, DROP, GRENADE, BOX, ZOMBIE, zoneFor } from '../src/game/config.js';

const mk = (n = 2, seed = 1) => new Game({ seed, players: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })) });
const mkZombies = (n = 1, seed = 1) => new Game({ seed, mode: 'zombies', players: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })) });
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

test('zone stays safe before closing and fully contaminates after its final interval', () => {
  const zone = zoneFor({ w: 3200, h: 3200 });
  assert.equal(zoneAt(0, zone).r, zone.radii[0]);
  assert.equal(zoneAt(zone.interval - zone.closeTime - 1, zone).r, zone.radii[0]);
  assert.ok(zoneAt(zone.interval - 1, zone).r < zone.radii[0]);
  assert.equal(zoneAt(zone.interval, zone).r, zone.radii[1]);
  assert.equal(zoneAt(zone.interval * (zone.radii.length - 1) - 1, zone).full, false);
  assert.equal(zoneAt(zone.interval * (zone.radii.length - 1), zone).full, true);
});

test('outside the safe zone costs 5 hp per second', () => {
  const g = mk(); open(g);
  g.players[0].x = 20; g.players[0].y = 20;
  g.t = g.zoneCfg.interval - 1;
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

test('zombie mode is cooperative and restricted to four players', () => {
  const g = mkZombies(4);
  assert.deepEqual(g.players.map((p) => p.squad), [0, 0, 0, 0]);
  assert.throws(() => mkZombies(5), new RegExp(`1-${ZOMBIE.maxPlayers} players`));
});

test('zombie mode continues while any teammate is alive', () => {
  const g = mkZombies(2);
  g._die(g.players[1], null);
  g._checkEnd();
  assert.equal(g.over, false);
  g._die(g.players[0], null);
  g._checkEnd();
  assert.equal(g.over, true);
});

test('zombie hordes scale and bosses spawn on the tenth and every tenth horde after', () => {
  const g = mkZombies();
  const advance = () => {
    g.zombies.length = 0;
    g.nextHordeAt = g.t;
    g.step(0);
  };

  assert.equal(g.horde, 1);
  assert.equal(g.zombies.length, 7);
  assert.ok(g.zombies.every((z) => z.hp === 50));
  assert.ok(g.zombies.every((z) => z.damage === 5));
  advance();
  assert.equal(g.horde, 2);
  assert.equal(g.zombies.length, 14);
  assert.ok(g.zombies.every((z) => z.hp === 100));
  for (let horde = 3; horde <= 9; horde++) advance();
  assert.equal(g.zombies.length, 63);
  advance();
  assert.equal(g.horde, 10);
  assert.equal(g.zombies.length, 1);
  assert.equal(g.zombies[0].hp, 700);
  assert.equal(g.zombies[0].damage, 35);
  advance();
  assert.equal(g.horde, 11);
  assert.equal(g.zombies.length, 77);
  assert.ok(g.zombies.every((z) => z.damage === 5.015));
  for (let horde = 12; horde <= 20; horde++) advance();
  assert.equal(g.zombies.length, 141);
  assert.equal(g.zombies.filter((z) => z.boss).length, 1);
});

test('zombies do not spawn or move on top of each other', () => {
  const g = mkZombies();
  const hasOverlap = () => g.zombies.some((zombie, i) => g.zombies.slice(0, i).some((other) =>
    Math.hypot(zombie.x - other.x, zombie.y - other.y) < zombie.radius + other.radius + ZOMBIE.separation));
  assert.equal(hasOverlap(), false);
  assert.ok(g.zombies.every((zombie) =>
    zombie.x >= ZOMBIE.spawnMargin &&
    zombie.x <= g.world.w - ZOMBIE.spawnMargin &&
    zombie.y >= ZOMBIE.spawnMargin &&
    zombie.y <= g.world.h - ZOMBIE.spawnMargin &&
    !g.obs.some((obstacle) => g._rectDist(obstacle, zombie.x, zombie.y) < zombie.radius + 2)));
  assert.ok(Math.max(...g.zombies.map((zombie) => zombie.x)) - Math.min(...g.zombies.map((zombie) => zombie.x)) <= ZOMBIE.formationSpacing * 2);
  assert.ok(Math.max(...g.zombies.map((zombie) => zombie.y)) - Math.min(...g.zombies.map((zombie) => zombie.y)) <= ZOMBIE.formationSpacing * 2);

  g.zombies = g.zombies.slice(0, 2);
  g.zombies[0].x = g.zombies[1].x = 1000;
  g.zombies[0].y = g.zombies[1].y = 1000;
  g._separateZombies();
  assert.equal(hasOverlap(), false);
});

test('zombie waves wait 30 seconds and spawn opposite the team', () => {
  const g = mkZombies(2); open(g);
  const [a, b] = g.players;
  a.x = 2000; a.y = 1200; b.x = 2100; b.y = 1200;
  g.zombies.length = 0;
  g._advanceHorde();
  assert.equal(g.nextHordeAt, g.t + 30);
  run(g, 29);
  assert.equal(g.horde, 1);
  run(g, 1.1);
  assert.equal(g.horde, 2);
  assert.ok(g.zombies.every((z) => z.x < g.world.w / 2));
});

test('zombie barricades use wood, take fist or zombie damage, and return wood', () => {
  const g = mkZombies(); open(g);
  const [player] = g.players;
  player.x = 1000; player.y = 1000; player.a = 0; player.wood = BOX.wood;
  g.setInput(player.id, { selectBox: true });
  g.step(0);
  assert.equal(player.boxSelected, true);
  g.setInput(player.id, { place: true });
  g.step(0);
  const box = g.playerBoxes[0];
  assert.ok(box);
  assert.equal(player.wood, 0);
  assert.equal(player.boxSelected, false);

  player.guns.pistol = { mag: 9, reserve: 0 }; player.cur = 'pistol';
  g._damageObstacle(box, 100, player);
  assert.equal(g.hp[box.id], BOX.hp);
  player.cur = 'fists';
  g._damageObstacle(box, BOX.hp, player);
  assert.ok(g.broken.has(box.id));
  assert.equal(g.loot.filter((item) => item.kind === 'wood').length, BOX.wood);

  player.wood = BOX.wood;
  g._placeBox(player);
  const zombieBox = g.playerBoxes[0];
  g._damageObstacle(zombieBox, BOX.hp, { zombie: true });
  assert.ok(g.broken.has(zombieBox.id));
});

test('zombies attack environment boxes blocking their path', () => {
  const g = mkZombies(); open(g);
  const [player] = g.players;
  player.x = 1200; player.y = 1000;
  const box = { id: g.obs.length, kind: 'furniture', x: 1100, y: 980, w: 40, h: 40, hp: 20 };
  g.obs.push(box); g.hp[box.id] = box.hp;
  g.zombies = [{ id: 999, x: 1000, y: 1000, hp: 50, maxHp: 50, radius: 13, alive: true, boss: false, speed: 72, damage: 10, attackCd: 0 }];
  g._stepZombies(0.1);
  assert.equal(g.hp[box.id], box.hp);
  for (let i = 0; i < 4; i++) g._stepZombies(1);
  assert.ok(g.broken.has(box.id));
  assert.equal(g.loot.filter((item) => item.kind === 'wood').length, BOX.wood);
});

test('zombies steer around house walls instead of attacking them', () => {
  const g = mkZombies(); open(g);
  const [player] = g.players;
  player.x = 1300; player.y = 1000;
  const wall = { id: g.obs.length, kind: 'wall', x: 1120, y: 800, w: 12, h: 400, hp: Infinity };
  g.obs.push(wall); g.hp[wall.id] = Infinity;
  const zombie = { id: 999, x: 1000, y: 1000, hp: 50, maxHp: 50, radius: 13, alive: true, boss: false, speed: 72, damage: 5, attackCd: 99 };
  g.zombies = [zombie];
  for (let i = 0; i < 300; i++) g._stepZombies(1 / 30);
  assert.ok(zombie.x > wall.x + wall.w + zombie.radius);
  assert.equal(g.hp[wall.id], Infinity);
});

test('zombies take player damage and their punches hurt players', () => {
  const g = mkZombies(2); open(g);
  const [a, b] = g.players;
  a.x = 1000; a.y = 1000; b.x = 1100; b.y = 1000;
  const zombie = { id: 999, x: 1040, y: 1000, hp: 50, maxHp: 50, radius: 13, alive: true, boss: false, speed: 72, damage: 10, attackCd: 99 };
  g.zombies = [zombie];
  g._fire(a);
  assert.equal(zombie.hp, 44);
  assert.equal(a.damage, 6);

  zombie.x = 1025;
  zombie.attackCd = 0;
  g._stepZombies(1 / 30);
  assert.equal(a.hp, 90);

  zombie.boss = true;
  zombie.damage = 35;
  zombie.attackCd = 0;
  g._stepZombies(1 / 30);
  assert.equal(a.hp, 55);
});

test('player bullets can hit zombies', () => {
  const g = mkZombies(); open(g);
  const [player] = g.players;
  player.x = 1000; player.y = 1000; player.cur = 'pistol';
  player.guns.pistol = { mag: 9, reserve: 0 };
  g.zombies = [{ id: 999, x: 1100, y: 1000, hp: 100, maxHp: 100, radius: 13, alive: true, boss: false, speed: 72, damage: 10, attackCd: 99 }];
  g.setInput(player.id, { aim: 0, fire: true });
  run(g, 0.1);
  assert.equal(g.zombies[0].hp, 80);
});

test('zombies have independent ammo and vest drop chances', () => {
  const g = mkZombies(); open(g);
  const [player] = g.players;
  const zombie = { id: 999, x: 1600, y: 1600, hp: 1, maxHp: 1, radius: 13, alive: true, boss: false };
  g.zombies = [zombie];
  g.rng = () => 0.05;
  g._damageZombie(zombie, 1, player);
  assert.ok(g.loot.some((item) => item.kind === 'ammo'));
  assert.ok(g.loot.some((item) => item.kind === 'vest'));

  const noDropGame = mkZombies(); open(noDropGame);
  const noDropZombie = { id: 999, x: 1600, y: 1600, hp: 1, maxHp: 1, radius: 13, alive: true, boss: false };
  noDropGame.zombies = [noDropZombie];
  noDropGame.rng = () => 0.5;
  noDropGame._damageZombie(noDropZombie, 1, noDropGame.players[0]);
  assert.equal(noDropGame.loot.length, 0);
});
