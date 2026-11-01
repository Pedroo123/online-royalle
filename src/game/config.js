/**
 * Exported constants for the game configuration
 * These constants are used throughout the game to ensure consistent behavior and easy adjustments.
 * We have some functions here, only include stuff that are global nature.
 */

// ** Constants **
export const TICK = 30; // simulation ticks per second
export const SNAP_RATE = 20; // snapshots per second sent to clients
export const SQUAD_SIZE = 3;
export const MAX_SQUADS = 7;
export const MAX_PLAYERS = SQUAD_SIZE * MAX_SQUADS;
export const PLAYER = { radius: 14, speed: 190, hp: 100 };
export const VEST_PER_PICKUP = 10;
export const VEST_MAX = 50;
export const GRENADE_MAX = 2;

// Weapons. `mag` is the magazine size, `dmg` is the damage per bullet,
// `rate` is shots per second, `spread` is the total cone angle in radians.
export const WEAPONS = {
  fists: { name: 'Fists', melee: true, dmg: 6, rate: 2, range: 40 },
  pistol: { name: 'Pistol 9mm', dmg: 20, mag: 9, rate: 2.5, speed: 1100, range: 700, spread: 0.03, pellets: 1, reload: 1.2 },
  shotgun: { name: 'Shotgun', dmg: 11, mag: 6, rate: 1, speed: 1000, range: 380, spread: 0.35, pellets: 8, reload: 2.4 },
  smg: { name: 'SMG', dmg: 8, mag: 20, rate: 9, speed: 1000, range: 560, spread: 0.12, pellets: 1, reload: 1.6 },
  m4a1: { name: 'M4A1', dmg: 15, mag: 12, rate: 6, speed: 1300, range: 900, spread: 0.04, pellets: 1, reload: 2 },
};
export const WEAPON_ORDER = ['fists', 'pistol', 'shotgun', 'm4a1', 'smg'];

export const GRENADE = { fuse: 2, radius: 130, dmg: 90, speed: 900, cooldown: 0.5 };

export const ZOMBIE = {
  maxPlayers: 4,
  firstHordeCount: 7,
  firstHordeHp: 50,
  hordeCountMultiplier: 7,
  normalHp: 100,
  normalDamage: 5,
  normalDamageScalePerWave: 0.003,
  normalSpeed: 72,
  separation: 2,
  spawnMargin: 120,
  formationSpacing: 30,
  bossHp: 700,
  bossDamage: 35,
  bossSpeed: 55,
  bossEvery: 10,
  hordeDelay: 30,
};

// Safe zone: the match starts fully safe, then closes every `interval` seconds
// (taking `closeTime` seconds to shrink). 
// Outside the zone: `dps` hp/s.
export const ZONE = {
  interval: 120,
  closeTime: 20,
  dps: 5
};

// One supply drop every `interval` seconds, at a random point inside the safe zone.
export const DROP = { at: 300, interval: 300, fall: 15 };

export const BOX = { wood: 2, hp: 20, size: 42, placementRange: 54 };

// ** Functions **
export function worldFor(players) {
  const side = Math.min(5600, 2000 + 200 * players);
  return { w: side, h: side };
}

export function zoneFor(world) {
  const { w, h } = world;

  return {
    ...ZONE,
    center: { x: w / 2, y: h / 2 },
    radii: [Math.hypot(w, h) / 2, w * 0.36, w * 0.24, w * 0.12, 0]
  }
}