import { TICK, PLAYER, WEAPONS, GRENADE, GRENADE_MAX, VEST_MAX, VEST_PER_PICKUP, DROP, BOX, ZOMBIE, SQUAD_SIZE, MAX_SQUADS, worldFor, zoneFor } from './config.js';
import { generateMap, mulberry32 } from './map.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round1 = (v) => Math.round(v * 10) / 10;
const PICKUP_RADIUS = 26;
const ZOMBIE_STEER_OFFSETS = [0, 0.7, -0.7, 1.4, -1.4, Math.PI / 2, -Math.PI / 2, 2.3, -2.3, Math.PI];

// Assigns at least 2 squads whenever there are 2+ players.
// So, they wouldnt be stuck on the same team.
export function assignSquads(count) {
  const squads = count < 2 ? 1 : Math.min(MAX_SQUADS, Math.max(2, Math.ceil(count / SQUAD_SIZE)));
  return Array.from({ length: count }, (_, i) => i % squads);
}

export function zoneAt(t, zone = zoneFor({ w: 3200, h: 3200 })) {
  const { radii, interval, closeTime, maxTime, center } = zone;
  let r = radii[0];
  let nextShrink = interval - closeTime;
  let closing = false;
  for (let k = 1; k < radii.length; k++) {
    const end = interval * k;
    const start = end - closeTime;
    if (t < start) { nextShrink = start; break; }
    if (t < end) { r = radii[k - 1] + (radii[k] - radii[k - 1]) * ((t - start) / closeTime); closing = true; nextShrink = end; break; }
    r = radii[k];
    nextShrink = null;
  }
  return { x: center.x, y: center.y, r, closing, nextShrink, full: t >= interval * (radii.length - 1) || t >= maxTime };
}

function pushOut(p, r, rect) {
  const cx = clamp(p.x, rect.x, rect.x + rect.w);
  const cy = clamp(p.y, rect.y, rect.y + rect.h);
  const dx = p.x - cx;
  const dy = p.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return;
  if (d2 > 1e-6) {
    const d = Math.sqrt(d2);
    p.x += (dx / d) * (r - d);
    p.y += (dy / d) * (r - d);
  } else {
    const left = p.x - rect.x, right = rect.x + rect.w - p.x, up = p.y - rect.y, down = rect.y + rect.h - p.y;
    const m = Math.min(left, right, up, down);
    if (m === left) p.x = rect.x - r; else if (m === right) p.x = rect.x + rect.w + r;
    else if (m === up) p.y = rect.y - r; else p.y = rect.y + rect.h + r;
  }
}

function segRect(x1, y1, x2, y2, rc) {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[x1, x2 - x1, rc.x, rc.x + rc.w], [y1, y2 - y1, rc.y, rc.y + rc.h]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return null; continue; }
    let ta = (lo - p) / d, tb = (hi - p) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}

function segCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1, fx = x1 - cx, fy = y1 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-9) return fx * fx + fy * fy <= r * r ? 0 : null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t1 = (-b - s) / (2 * a), t2 = (-b + s) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  if (t1 < 0 && t2 >= 0) return 0;
  return null;
}

export class Game {
  constructor({ seed, players, mode = 'battle-royale' }) {
    if (mode === 'zombies' && (players.length < 1 || players.length > ZOMBIE.maxPlayers)) {
      throw new RangeError(`Zombie mode supports 1-${ZOMBIE.maxPlayers} players.`);
    }
    this.mode = mode === 'zombies' ? 'zombies' : 'battle-royale';
    this.world = worldFor(players.length);
    this.zoneCfg = zoneFor(this.world);
    this.rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
    this.seed = seed;
    this.map = generateMap(seed, this.world);
    this.obs = this.map.obstacles;
    this.hp = this.obs.map((o) => o.hp);
    this.playerBoxes = [];
    this.nextObstacleId = this.obs.length;
    this.broken = new Set();
    this.looted = new Set();
    this.t = 0;
    this.over = false;
    this.nextId = 1;
    this.bullets = [];
    this.grenades = [];
    this.loot = [];
    this.drop = null;
    this.nextDropAt = DROP.at;
    this.events = [];
    this.zombies = [];
    this.horde = 0;
    this.nextHordeAt = null;
    this.initialCount = players.length;
    const squads = this.mode === 'zombies' ? players.map(() => 0) : assignSquads(players.length);
    const nSquads = Math.max(...squads, 0) + 1;
    this.players = players.map((pl, i) => ({
      id: pl.id, name: pl.name, squad: squads[i], x: 0, y: 0, a: 0,
      hp: PLAYER.hp, vest: 0, alive: true, cur: 'fists', guns: {}, gren: 0,
      cd: 0, reload: 0, throwCd: 0, kills: 0, damage: 0, punches: 0, wood: 0, boxSelected: false, placement: 0, diedAt: 0,
      in: { mx: 0, my: 0, aim: 0, fire: false, reload: false, slot: null, grenade: false, selectBox: false, place: false },
    }));
    const spawnAngle = this.rng() * Math.PI * 2;
    for (const [i, p] of this.players.entries()) {
      const base = this.mode === 'zombies'
        ? spawnAngle + (i / this.players.length) * Math.PI * 2
        : spawnAngle + (p.squad / nSquads) * Math.PI * 2;
      for (let tries = 0; tries < 60; tries++) {
        const ang = base + (this.rng() - 0.5) * 0.15;
        const rad = 1100 + (this.rng() - 0.5) * 100;
        p.x = this.zoneCfg.center.x + Math.cos(ang) * rad + (this.rng() - 0.5) * 80;
        p.y = this.zoneCfg.center.y + Math.sin(ang) * rad + (this.rng() - 0.5) * 80;
        if (!this.obs.some((o) => this._rectDist(o, p.x, p.y) < PLAYER.radius + 20)) break;
      }
    }
    if (this.mode === 'zombies') this._spawnHorde();
  }

  _rectDist(o, x, y) {
    return Math.hypot(x - clamp(x, o.x, o.x + o.w), y - clamp(y, o.y, o.y + o.h));
  }

  _spawnHorde() {
    this.horde++;
    const boss = this.horde >= ZOMBIE.bossEvery && this.horde % ZOMBIE.bossEvery === 0;
    const count = this.horde === ZOMBIE.bossEvery
      ? 0
      : this.horde === 1 ? ZOMBIE.firstHordeCount : this.horde * ZOMBIE.hordeCountMultiplier;
    const positions = this._findZombieSpawnPositions(count + Number(boss));
    for (let i = 0; i < count; i++) this._spawnZombie(false, positions[i]);
    if (boss) this._spawnZombie(true, positions[count]);
    this.nextHordeAt = null;
    this.events.push({ type: 'horde', horde: this.horde, count: this.zombies.length, boss });
  }

  _findZombieSpawnPositions(count) {
    const living = this.players.filter((p) => p.alive);
    if (!living.length || !count) return [];
    const center = living.reduce((sum, p) => ({ x: sum.x + p.x, y: sum.y + p.y }), { x: 0, y: 0 });
    center.x /= living.length;
    center.y /= living.length;
    const worldCenter = { x: this.world.w / 2, y: this.world.h / 2 };
    let awayX = center.x - worldCenter.x, awayY = center.y - worldCenter.y;
    let awayLength = Math.hypot(awayX, awayY);
    if (awayLength < 1) {
      const angle = this.rng() * Math.PI * 2;
      awayX = Math.cos(angle);
      awayY = Math.sin(angle);
      awayLength = 1;
    }
    const columns = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / columns);
    const formationWidth = (columns - 1) * ZOMBIE.formationSpacing;
    const formationHeight = (rows - 1) * ZOMBIE.formationSpacing;
    const formation = Array.from({ length: count }, (_, index) => ({
      x: (index % columns - (columns - 1) / 2) * ZOMBIE.formationSpacing,
      y: (Math.floor(index / columns) - (rows - 1) / 2) * ZOMBIE.formationSpacing,
    }));
    const margin = ZOMBIE.spawnMargin;
    const distance = Math.min(Math.min(this.world.w, this.world.h) * 0.32, Math.max(300, awayLength));
    const oppositeX = -awayX / awayLength;
    const oppositeY = -awayY / awayLength;
    const desired = {
      x: worldCenter.x + oppositeX * distance,
      y: worldCenter.y + oppositeY * distance,
    };
    const lateralRange = Math.max(440, Math.min(this.world.w, this.world.h) - margin * 2 - Math.max(formationWidth, formationHeight));
    const validFormation = (anchor) => formation.map((offset) => ({ x: anchor.x + offset.x, y: anchor.y + offset.y }))
      .every((point) =>
        point.x >= margin &&
        point.x <= this.world.w - margin &&
        point.y >= margin &&
        point.y <= this.world.h - margin &&
        !this.obs.some((o) => !this.broken.has(o.id) && this._rectDist(o, point.x, point.y) < 22));

    for (let tries = 0; tries < 1000; tries++) {
      const angle = Math.atan2(oppositeY, oppositeX) + Math.PI / 2;
      const lateral = (this.rng() - 0.5) * lateralRange;
      const depth = (this.rng() - 0.5) * 180;
      const anchor = {
        x: desired.x + Math.cos(angle) * lateral + oppositeX * depth,
        y: desired.y + Math.sin(angle) * lateral + oppositeY * depth,
      };
      if (validFormation(anchor)) return formation.map((offset) => ({ x: anchor.x + offset.x, y: anchor.y + offset.y }));
    }
    return [];
  }

  _spawnZombie(boss, position) {
    if (!position) return;
    const radius = boss ? 20 : 13;
    const hp = boss ? ZOMBIE.bossHp : this.horde === 1 ? ZOMBIE.firstHordeHp : ZOMBIE.normalHp;
    const damageScale = 1 + Math.max(0, this.horde - 10) * ZOMBIE.normalDamageScalePerWave;
    this.zombies.push({
      id: this.nextId++, x: position.x, y: position.y, hp, maxHp: hp, radius, boss, alive: true,
      speed: boss ? ZOMBIE.bossSpeed : ZOMBIE.normalSpeed,
      damage: boss ? ZOMBIE.bossDamage : ZOMBIE.normalDamage * damageScale,
      a: 0, punches: 0,
      attackCd: 0.4 + this.rng() * 0.7,
    });
  }

  _advanceHorde() {
    if (this.zombies.length > 0) return;
    if (this.nextHordeAt === null) this.nextHordeAt = this.t + ZOMBIE.hordeDelay;
    else if (this.t >= this.nextHordeAt) this._spawnHorde();
  }

  _stepZombies(dt) {
    const living = this.players.filter((p) => p.alive);
    if (living.length === 0) return;
    for (const z of this.zombies) {
      z.attackCd = Math.max(0, z.attackCd - dt);
      const target = living.reduce((nearest, p) =>
        Math.hypot(p.x - z.x, p.y - z.y) < Math.hypot(nearest.x - z.x, nearest.y - z.y) ? p : nearest);
      let dx = target.x - z.x, dy = target.y - z.y;
      let distance = Math.hypot(dx, dy);
      const attackRange = z.radius + PLAYER.radius + 8;
      const visible = () => !this.obs.some((o) =>
        !this.broken.has(o.id) && segRect(z.x, z.y, target.x, target.y, o) !== null);
      const blockingObstacle = this.obs
        .filter((o) => !this.broken.has(o.id))
        .map((o) => ({ o, t: segRect(z.x, z.y, target.x, target.y, o) }))
        .filter((hit) => hit.t !== null)
        .sort((a, b) => a.t - b.t)[0]?.o;
      if (blockingObstacle && this._isZombieBreakable(blockingObstacle)) {
        const boxDistance = this._rectDist(blockingObstacle, z.x, z.y);
        if (boxDistance <= z.radius + 1) {
          if (z.attackCd <= 0) {
            this._damageObstacle(blockingObstacle, z.damage, { zombie: true });
            z.attackCd = z.boss ? 1.25 : 1;
            this.events.push({ type: 'zombie-box-hit', box: blockingObstacle.id, boss: z.boss });
          }
          continue;
        }
        const stepToBox = Math.min(z.speed * dt, boxDistance - z.radius - 1);
        const angle = Math.atan2(dy, dx);
        z.x = clamp(z.x + Math.cos(angle) * stepToBox, z.radius, this.world.w - z.radius);
        z.y = clamp(z.y + Math.sin(angle) * stepToBox, z.radius, this.world.h - z.radius);
        continue;
      }
      if (blockingObstacle) {
        const clearance = z.radius + 20;
        let waypoint = z.route?.obstacleId === blockingObstacle.id ? z.route : null;
        if (!waypoint) {
          const corners = [
            { x: blockingObstacle.x - clearance, y: blockingObstacle.y - clearance },
            { x: blockingObstacle.x + blockingObstacle.w + clearance, y: blockingObstacle.y - clearance },
            { x: blockingObstacle.x - clearance, y: blockingObstacle.y + blockingObstacle.h + clearance },
            { x: blockingObstacle.x + blockingObstacle.w + clearance, y: blockingObstacle.y + blockingObstacle.h + clearance },
          ];
          const reachableCorners = corners.filter((point) => segRect(z.x, z.y, point.x, point.y, blockingObstacle) === null);
          const cornerOptions = (reachableCorners.length ? reachableCorners : corners)
            .filter((point) => Math.hypot(z.x - point.x, z.y - point.y) > 1);
          waypoint = (cornerOptions.length ? cornerOptions : reachableCorners.length ? reachableCorners : corners).reduce((best, point) =>
            Math.hypot(z.x - point.x, z.y - point.y) + Math.hypot(target.x - point.x, target.y - point.y) <
            Math.hypot(z.x - best.x, z.y - best.y) + Math.hypot(target.x - best.x, target.y - best.y) ? point : best);
          z.route = { ...waypoint, obstacleId: blockingObstacle.id };
        }
        const waypointDistance = Math.hypot(waypoint.x - z.x, waypoint.y - z.y);
        const step = Math.min(z.speed * dt, waypointDistance);
        if (waypointDistance > 0) {
          z.x = clamp(z.x + (waypoint.x - z.x) / waypointDistance * step, z.radius, this.world.w - z.radius);
          z.y = clamp(z.y + (waypoint.y - z.y) / waypointDistance * step, z.radius, this.world.h - z.radius);
        }
        if (waypointDistance <= z.speed * dt) z.route = null;
        continue;
      }
      z.route = null;
      if (distance > attackRange || !visible()) {
        const step = distance > attackRange ? Math.min(z.speed * dt, distance - attackRange) : z.speed * dt;
        const angle = Math.atan2(dy, dx);
        let best = null;
        let bestScore = Infinity;
        for (const offset of ZOMBIE_STEER_OFFSETS) {
          const a = angle + offset;
          const x = clamp(z.x + Math.cos(a) * step, z.radius, this.world.w - z.radius);
          const y = clamp(z.y + Math.sin(a) * step, z.radius, this.world.h - z.radius);
          if (this.obs.some((o) => !this.broken.has(o.id) && this._rectDist(o, x, y) < z.radius)) continue;
          const score = Math.hypot(target.x - x, target.y - y) + Math.abs(offset) * 8;
          if (score < bestScore) { best = { x, y }; bestScore = score; }
        }
        if (best) { z.x = best.x; z.y = best.y; }
        dx = target.x - z.x; dy = target.y - z.y;
        distance = Math.hypot(dx, dy);
      }
      if (distance <= attackRange && z.attackCd <= 0 && visible()) {
        z.a = Math.atan2(dy, dx);
        this._damage(target, z.damage, null);
        z.punches++;
        z.attackCd = z.boss ? 1.25 : 1;
        this.events.push({ type: 'zombie-hit', player: target.id, boss: z.boss });
      }
    }
    this._separateZombies();
  }

  _separateZombies() {
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.zombies.length; i++) {
        const a = this.zombies[i];
        for (let j = 0; j < i; j++) {
          const b = this.zombies[j];
          const minDistance = a.radius + b.radius + ZOMBIE.separation;
          let dx = a.x - b.x, dy = a.y - b.y;
          let distance = Math.hypot(dx, dy);
          if (distance >= minDistance) continue;
          if (distance < 1e-6) {
            const angle = (a.id * 2.399963229728653) % (Math.PI * 2);
            dx = Math.cos(angle); dy = Math.sin(angle); distance = 1;
          }
          const shift = (minDistance - distance + 0.01) / 2;
          const x = dx / distance * shift, y = dy / distance * shift;
          a.x = clamp(a.x + x, a.radius, this.world.w - a.radius);
          a.y = clamp(a.y + y, a.radius, this.world.h - a.radius);
          b.x = clamp(b.x - x, b.radius, this.world.w - b.radius);
          b.y = clamp(b.y - y, b.radius, this.world.h - b.radius);
        }
      }
    }
  }

  get zone() { return zoneAt(this.t, this.zoneCfg); }
  get aliveCount() { return this.players.filter((p) => p.alive).length; }
  player(id) { return this.players.find((p) => p.id === id); }

  setInput(id, input) {
    const p = this.player(id);
    if (!p || !p.alive) return;
    const i = p.in;
    i.mx = clamp(+input.mx || 0, -1, 1);
    i.my = clamp(+input.my || 0, -1, 1);
    if (Number.isFinite(input.aim)) i.aim = input.aim;
    i.fire = !!input.fire;
    if (input.reload) i.reload = true;
    if (input.grenade) i.grenade = true;
    if (input.selectBox) i.selectBox = true;
    if (input.place) i.place = true;
    if (typeof input.slot === 'string') i.slot = input.slot;
  }

  removePlayer(id) {
    const p = this.player(id);
    if (p && p.alive) this._die(p, null);
    this._checkEnd();
  }

  step(dt = 1 / TICK) {
    if (this.over) return;
    this.t += dt;
    for (const p of this.players) if (p.alive) this._stepPlayer(p, dt);
    if (this.mode === 'zombies') this._stepZombies(dt);
    this._stepBullets(dt);
    this._stepGrenades(dt);
    if (this.mode === 'zombies') this._advanceHorde();
    else this._stepDrop();
    this._checkEnd();
  }

  // ---- players ----
  _stepPlayer(p, dt) {
    const i = p.in;
    p.a = i.aim;
    const len = Math.hypot(i.mx, i.my);
    if (len > 0) {
      p.x += (i.mx / Math.max(1, len)) * PLAYER.speed * dt;
      p.y += (i.my / Math.max(1, len)) * PLAYER.speed * dt;
    }
    p.x = clamp(p.x, PLAYER.radius, this.world.w - PLAYER.radius);
    p.y = clamp(p.y, PLAYER.radius, this.world.h - PLAYER.radius);
    for (const o of this.obs) if (!this.broken.has(o.id)) pushOut(p, PLAYER.radius, o);

    if (i.slot && i.slot !== p.cur && (i.slot === 'fists' || p.guns[i.slot])) {
      p.cur = i.slot; p.reload = 0;
    }

    i.slot = null;
    p.cd = Math.max(0, p.cd - dt);
    p.throwCd = Math.max(0, p.throwCd - dt);
    if (p.reload > 0) {
      p.reload -= dt;
      if (p.reload <= 0) {
        p.reload = 0;
        const w = WEAPONS[p.cur], g = p.guns[p.cur];
        if (g) { const n = Math.min(w.mag - g.mag, g.reserve); g.mag += n; g.reserve -= n; }
      }
    }
    if (i.reload) { this._startReload(p); i.reload = false; }
    if (i.grenade) {
      i.grenade = false;
      if (p.gren > 0 && p.throwCd <= 0) {
        p.gren--; p.throwCd = GRENADE.cooldown;
        this.grenades.push({ id: this.nextId++, owner: p.id, x: p.x, y: p.y, vx: Math.cos(p.a) * GRENADE.speed, vy: Math.sin(p.a) * GRENADE.speed, fuse: GRENADE.fuse });
      }
    }
    if (i.selectBox) {
      p.boxSelected = this.mode === 'zombies' && p.wood >= BOX.wood;
      i.selectBox = false;
    }
    if (i.place) {
      i.place = false;
      if (p.boxSelected && this._placeBox(p)) p.boxSelected = false;
    }
    if (i.fire) this._fire(p);

    for (let k = this.loot.length - 1; k >= 0; k--) {
      const it = this.loot[k];
      if (Math.hypot(it.x - p.x, it.y - p.y) < PICKUP_RADIUS && this._pickup(p, it)) this.loot.splice(k, 1);
    }
    for (const b of this.map.bushes) {
      if (!this.looted.has(b.id) && Math.hypot(b.x - p.x, b.y - p.y) < b.r) {
        this.looted.add(b.id);
        if (this.rng() < 0.7) this._spawnLoot(b.x, b.y);
      }
    }
    if (this.mode !== 'zombies') {
      const z = this.zone;
      if (z.full || Math.hypot(p.x - z.x, p.y - z.y) > z.r) {
        p.hp -= this.zoneCfg.dps * dt;
        if (p.hp <= 0) this._die(p, null);
      }
    }
  }

  _startReload(p) {
    const w = WEAPONS[p.cur], g = p.guns[p.cur];
    if (!g || p.reload > 0 || g.mag >= w.mag || g.reserve <= 0) return;
    p.reload = w.reload;
  }

  _fire(p) {
    const w = WEAPONS[p.cur];
    if (p.cd > 0 || p.reload > 0) return;
    const dx = Math.cos(p.a), dy = Math.sin(p.a);
    if (w.melee) {
      p.cd = 1 / w.rate;
      p.punches++;
      const hit = this._cast(p.x, p.y, p.x + dx * (w.range + PLAYER.radius), p.y + dy * (w.range + PLAYER.radius), p);
      if (hit) this._applyHit(hit, w.dmg, p);
      return;
    }
    const g = p.guns[p.cur];
    if (g.mag <= 0) { this._startReload(p); return; }
    g.mag--;
    p.cd = 1 / w.rate;
    for (let n = 0; n < w.pellets; n++) {
      const ang = p.a + (this.rng() - 0.5) * w.spread;
      this.bullets.push({ id: this.nextId++, owner: p.id, squad: p.squad, x: p.x, y: p.y, vx: Math.cos(ang) * w.speed, vy: Math.sin(ang) * w.speed, dmg: w.dmg, left: w.range});
    }
    if (g.mag === 0) this._startReload(p);
  }

  // Nearest thing hit by a segment: walls/furniture/barrels, or any living player not on the shooter's squad.
  _cast(x1, y1, x2, y2, shooter, obstaclesOnly = false) {
    let best = null;
    for (const o of this.obs) {
      if (this.broken.has(o.id)) continue;
      const t = segRect(x1, y1, x2, y2, o);
      if (t !== null && (!best || t < best.t)) best = { t, obs: o };
    }
    if (!obstaclesOnly) {
      for (const q of this.players) {
        if (!q.alive || q === shooter || (shooter && q.squad === shooter.squad)) continue;
        const t = segCircle(x1, y1, x2, y2, q.x, q.y, PLAYER.radius);
        if (t !== null && (!best || t < best.t)) best = { t, player: q };
      }
      for (const z of this.zombies) {
        if (!z.alive) continue;
        const t = segCircle(x1, y1, x2, y2, z.x, z.y, z.radius);
        if (t !== null && (!best || t < best.t)) best = { t, zombie: z };
      }
    }
    return best;
  }

  _applyHit(hit, dmg, source) {
    if (hit.player) this._damage(hit.player, dmg, source);
    else if (hit.zombie) this._damageZombie(hit.zombie, dmg, source);
    else this._damageObstacle(hit.obs, dmg, source);
  }

  _damageZombie(z, amount, source) {
    if (!z.alive) return;
    z.hp = Math.max(0, z.hp - amount);
    if (source) source.damage += amount;
    if (z.hp > 0) return;
    z.alive = false;
    if (source) source.kills++;
    this.events.push({ type: 'zombie-kill', id: z.id, boss: z.boss, killer: source?.id || null });
    const index = this.zombies.indexOf(z);
    if (index !== -1) this.zombies.splice(index, 1);
    if (this.rng() < 0.1) {
      const weapons = ['pistol', 'shotgun', 'smg', 'm4a1'];
      const weapon = weapons[Math.floor(this.rng() * weapons.length)];
      this._addLoot({ kind: 'ammo', weapon, amount: WEAPONS[weapon].mag }, z.x, z.y);
    }
    if (this.rng() < 0.08) this._addLoot({ kind: 'vest', amount: VEST_PER_PICKUP }, z.x, z.y);
  }

  // Vest absorbs damage first; the remainder hurts the player.
  _damage(p, amount, source) {
    if (!p.alive) return;
    const absorbed = Math.min(p.vest, amount);
    p.vest -= absorbed;
    const toHp = amount - absorbed;
    p.hp -= toHp;
    if (source && source !== p) source.damage += amount;
    if (p.hp <= 0) this._die(p, source);
  }

  _isZombieBreakable(o) {
    return o.kind === 'furniture' || o.kind === 'barrel' || o.kind === 'player-box';
  }

  _damageObstacle(o, dmg, source = null) {
    if (o.hp === Infinity || this.broken.has(o.id)) return;
    if (o.kind === 'player-box' && !source?.zombie && source?.cur !== 'fists') return;
    this.hp[o.id] -= dmg;
    if (this.hp[o.id] <= 0) {
      this.broken.add(o.id);
      if (o.kind === 'player-box') {
        this.playerBoxes = this.playerBoxes.filter((box) => box.id !== o.id);
        for (let k = 0; k < BOX.wood; k++) this._addLoot({ kind: 'wood', amount: 1 }, o.x + o.w / 2, o.y + o.h / 2);
        return;
      }
      const n = o.kind === 'furniture' ? 1 + Math.floor(this.rng() * 2) : 1;
      if (this.rng() < (o.kind === 'furniture' ? 0.85 : 0.65)) for (let k = 0; k < n; k++) this._spawnLoot(o.x + o.w / 2, o.y + o.h / 2);
      if (this.mode === 'zombies' && this._isZombieBreakable(o)) {
        for (let k = 0; k < BOX.wood; k++) this._addLoot({ kind: 'wood', amount: 1 }, o.x + o.w / 2, o.y + o.h / 2);
      }
    }
  }

  _placeBox(p) {
    if (this.mode !== 'zombies' || p.wood < BOX.wood) return false;
    const half = BOX.size / 2;
    const x = clamp(p.x + Math.cos(p.a) * BOX.placementRange - half, 0, this.world.w - BOX.size);
    const y = clamp(p.y + Math.sin(p.a) * BOX.placementRange - half, 0, this.world.h - BOX.size);
    const box = { id: this.nextObstacleId++, kind: 'player-box', x, y, w: BOX.size, h: BOX.size, hp: BOX.hp, owner: p.id };
    if (this.obs.some((o) => !this.broken.has(o.id) && !(x + box.w <= o.x || x >= o.x + o.w || y + box.h <= o.y || y >= o.y + o.h))) return false;
    if (this.players.some((player) => player.alive && this._rectDist(box, player.x, player.y) < PLAYER.radius)) return false;
    p.wood -= BOX.wood;
    this.obs.push(box);
    this.hp[box.id] = BOX.hp;
    this.playerBoxes.push(box);
    this.events.push({ type: 'box-placed', owner: p.id });
    return true;
  }

  _die(p, killer) {
    p.placement = this.aliveCount;
    p.alive = false;
    p.hp = 0;
    p.diedAt = this.t;
    if (killer && killer !== p) killer.kills++;
    this.events.push({ type: 'kill', victim: p.id, killer: killer && killer !== p ? killer.id : null });
    if (p.vest > 0) this._addLoot({ kind: 'vest', amount: Math.ceil(p.vest) }, p.x, p.y);
    for (const [w, g] of Object.entries(p.guns)) {
      this._addLoot({ kind: 'gun', weapon: w }, p.x, p.y);
      if (g.reserve > 0) this._addLoot({ kind: 'ammo', weapon: w, amount: g.reserve }, p.x, p.y);
    }
    if (p.gren > 0) this._addLoot({ kind: 'grenade', amount: p.gren }, p.x, p.y);
    p.vest = 0; p.guns = {}; p.gren = 0; p.cur = 'fists';
  }

  // ---- loot ----
  _addLoot(item, x, y) {
    const a = this.rng() * Math.PI * 2, d = 8 + this.rng() * 22;
    this.loot.push({ id: this.nextId++, x: clamp(x + Math.cos(a) * d, 10, this.world.w - 10), y: clamp(y + Math.sin(a) * d, 10, this.world.h - 10), ...item });
  }

  _spawnLoot(x, y) {
    const table = [['ammo', 35], ['vest', 15], ['pistol', 15], ['shotgun', 8], ['smg', 10], ['m4a1', 7], ['grenade', 10]];
    let r = this.rng() * table.reduce((s, e) => s + e[1], 0);
    let pick = table[0][0];
    for (const [k, w] of table) { if ((r -= w) < 0) { pick = k; break; } }
    if (pick === 'ammo') {
      const w = ['pistol', 'shotgun', 'smg', 'm4a1'][Math.floor(this.rng() * 4)];
      this._addLoot({ kind: 'ammo', weapon: w, amount: WEAPONS[w].mag }, x, y);
    } else if (pick === 'vest') this._addLoot({ kind: 'vest', amount: VEST_PER_PICKUP }, x, y);
    else if (pick === 'grenade') this._addLoot({ kind: 'grenade', amount: 1 }, x, y);
    else this._addLoot({ kind: 'gun', weapon: pick }, x, y);
  }

  _pickup(p, it) {
    if (it.kind === 'gun') {
      const w = WEAPONS[it.weapon];
      if (p.guns[it.weapon]) p.guns[it.weapon].reserve += w.mag;
      else { p.guns[it.weapon] = { mag: w.mag, reserve: 0 }; if (p.cur === 'fists') p.cur = it.weapon; }
      return true;
    }
    if (it.kind === 'ammo') {
      if (!p.guns[it.weapon]) p.guns[it.weapon] = { mag: 0, reserve: 0 };
      p.guns[it.weapon].reserve += it.amount;
      if (p.cur === 'fists') p.cur = it.weapon;
      return true;
    }
    if (it.kind === 'vest') {
      const take = Math.min(it.amount, VEST_MAX - p.vest);
      if (take <= 0) return false;
      p.vest += take; it.amount -= take;
      return it.amount <= 0;
    }
    if (it.kind === 'grenade') {
      const take = Math.min(it.amount, GRENADE_MAX - p.gren);
      if (take <= 0) return false;
      p.gren += take; it.amount -= take;
      return it.amount <= 0;
    }
    if (it.kind === 'wood' && this.mode === 'zombies') {
      p.wood += it.amount;
      return true;
    }
    return false;
  }

  _stepDrop() {
    if (this.t >= this.nextDropAt) {
      this.nextDropAt += DROP.interval;
      const z = this.zone;
      const a = this.rng() * Math.PI * 2, r = Math.sqrt(this.rng()) * Math.max(0, z.r - 120);
      const x = clamp(z.x + Math.cos(a) * r, 60, this.world.w - 60);
      const y = clamp(z.y + Math.sin(a) * r, 60, this.world.h - 60);
      this.drop = { x: Math.round(x), y: Math.round(y), landAt: this.t + DROP.fall, landed: false };
      this.events.push({ type: 'drop', x: this.drop.x, y: this.drop.y });
    }
    if (this.drop && !this.drop.landed && this.t >= this.drop.landAt) {
      this.drop.landed = true;
      const { x, y } = this.drop;
      for (const w of ['m4a1', 'shotgun', 'smg']) {
        this._addLoot({ kind: 'gun', weapon: w }, x, y);
        this._addLoot({ kind: 'ammo', weapon: w, amount: WEAPONS[w].mag * 2 }, x, y);
      }
      for (let k = 0; k < 3; k++) this._addLoot({ kind: 'vest', amount: VEST_PER_PICKUP }, x, y);
      this._addLoot({ kind: 'grenade', amount: 2 }, x, y);
    }
  }

  // ---- projectiles ----
  _stepBullets(dt) {
    for (let k = this.bullets.length - 1; k >= 0; k--) {
      const b = this.bullets[k];
      const speed = Math.hypot(b.vx, b.vy);
      const dist = Math.min(speed * dt, b.left);
      const nx = b.x + (b.vx / speed) * dist, ny = b.y + (b.vy / speed) * dist;
      const hit = this._cast(b.x, b.y, nx, ny, { squad: b.squad, id: b.owner, alive: false });
      if (hit) {
        this._applyHit(hit, b.dmg, this.player(b.owner) || null);
        this.bullets.splice(k, 1);
        continue;
      }
      b.x = nx; b.y = ny; b.left -= dist;
      if (b.left <= 0) this.bullets.splice(k, 1);
    }
  }

  _stepGrenades(dt) {
    for (let k = this.grenades.length - 1; k >= 0; k--) {
      const g = this.grenades[k];
      const nx = g.x + g.vx * dt, ny = g.y + g.vy * dt;
      const hit = this._cast(g.x, g.y, nx, ny, null, true);
      if (hit) { g.x += (nx - g.x) * hit.t * 0.9; g.y += (ny - g.y) * hit.t * 0.9; g.vx = g.vy = 0; }
      else { g.x = clamp(nx, 0, this.world.w); g.y = clamp(ny, 0, this.world.h); }
      const f = Math.pow(0.05, dt);
      g.vx *= f; g.vy *= f;
      g.fuse -= dt;
      if (g.fuse <= 0) { this.grenades.splice(k, 1); this._explode(g); }
    }
  }

  _explode(g) {
    const R = GRENADE.radius;
    const owner = this.player(g.owner) || null;
    this.events.push({ type: 'explosion', x: round1(g.x), y: round1(g.y), r: R });
    const dmgAt = (d) => GRENADE.dmg * (1 - 0.7 * Math.min(1, d / R));
    for (const p of this.players) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - g.x, p.y - g.y);
      if (d < R + PLAYER.radius) this._damage(p, dmgAt(Math.max(0, d - PLAYER.radius)), owner);
    }
    for (const z of [...this.zombies]) {
      const d = Math.hypot(z.x - g.x, z.y - g.y);
      if (d < R + z.radius) this._damageZombie(z, dmgAt(Math.max(0, d - z.radius)), owner);
    }
    for (const o of this.obs) {
      if (this.broken.has(o.id)) continue;
      const d = this._rectDist(o, g.x, g.y);
      if (d < R && o.kind !== 'player-box') this._damageObstacle(o, dmgAt(d));
    }
  }

  // ---- end of match ----
  _checkEnd() {
    if (this.over) return;
    const alive = this.players.filter((p) => p.alive);
    if (this.mode === 'zombies') {
      if (alive.length > 0) return;
    } else if (alive.length > 1 || (alive.length === 1 && this.initialCount === 1)) return;
    this.over = true;
    for (const p of alive) { p.placement = 1; p.diedAt = this.t; }
    this.events.push({ type: 'over' });
  }

  scoreboard() {
    return this.players
      .map((p) => ({ id: p.id, name: p.name, squad: p.squad, placement: p.placement || this.aliveCount, kills: p.kills, damage: Math.round(p.damage), time: Math.round(p.alive ? this.t : p.diedAt) }))
      .sort((a, b) => a.placement - b.placement || b.kills - a.kills);
  }

  snapshot() {
    const events = this.events;
    this.events = [];
    return {
      t: round1(this.t), over: this.over, mode: this.mode, horde: this.horde,
      nextHordeAt: this.nextHordeAt === null ? null : round1(this.nextHordeAt),
      zone: this.zone, drop: this.drop,
      players: this.players.map((p) => {
        const g = p.guns[p.cur];
        return { id: p.id, name: p.name, squad: p.squad, x: round1(p.x), y: round1(p.y), a: Math.round(p.a * 100) / 100, hp: Math.ceil(p.hp), vest: Math.ceil(p.vest), alive: p.alive, cur: p.cur, mag: g ? g.mag : null, reserve: g ? g.reserve : null, gren: p.gren, wood: p.wood, boxSelected: p.boxSelected, reloading: p.reload > 0, kills: p.kills, punches: p.punches, guns: Object.keys(p.guns) };
      }),
      playerBoxes: this.playerBoxes.map((box) => ({ id: box.id, x: round1(box.x), y: round1(box.y), w: box.w, h: box.h, hp: Math.max(0, Math.ceil(this.hp[box.id])) })),
      zombies: this.zombies.map((z) => ({ id: z.id, x: round1(z.x), y: round1(z.y), a: Math.round((z.a || 0) * 100) / 100, hp: Math.ceil(z.hp), maxHp: z.maxHp, radius: z.radius, boss: z.boss, alive: z.alive, punches: z.punches || 0 })),
      bullets: this.bullets.map((b) => ({ x: round1(b.x), y: round1(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy) })),
      grenades: this.grenades.map((g) => ({ x: round1(g.x), y: round1(g.y) })),
      loot: this.loot.map((l) => ({ id: l.id, x: round1(l.x), y: round1(l.y), kind: l.kind, weapon: l.weapon })),
      broken: [...this.broken], looted: [...this.looted],
      alive: this.aliveCount, events,
      board: this.over ? this.scoreboard() : null,
    };
  }
}
