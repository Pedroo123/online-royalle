export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WALL = 12;
const DOOR = 80;
const hits = (a, b, m = 0) => 
    a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;

// Deterministic map generation: host and clients build the same map from the seed.
// Obstacles: walls (indestructible), furniture and barrels (destructible, hold loot).
export function generateMap(seed, WORLD) {
  const scale = (WORLD.w * WORLD.h) / (3200 * 3200);
  const maxHouses = Math.round(16 * scale);
  const maxBarrels = Math.round(60 * scale);
  const maxBushes = Math.round(70 * scale);

  const rnd = mulberry32(seed);
  const between = (a, b) => a + rnd() * (b - a);
  const obstacles = [];
  const houses = [];
  const add = (kind, x, y, w, h, hp, extra = {}) => obstacles.push({ id: obstacles.length, kind, x, y, w, h, hp, ...extra });

  for (let tries = 0; tries < 400 && houses.length < maxHouses; tries++) {
    const w = Math.round(between(220, 320));
    const h = Math.round(between(220, 320));
    const house = { x: Math.round(between(150, WORLD.w - 150 - w)), y: Math.round(between(150, WORLD.h - 150 - h)), w, h };
    if (houses.some((o) => hits(house, o, 80))) continue;
    houses.push(house);
    const { x, y } = house;
    // Each side is split by a door gap on exactly one side.
    const doorSide = Math.floor(rnd() * 4);
    for (let side = 0; side < 4; side++) {
      const horizontal = side < 2;
      const len = horizontal ? w : h;
      const fixed = horizontal ? (side === 0 ? y : y + h - WALL) : side === 2 ? x : x + w - WALL;
      const seg = (from, to) => {
        if (to - from < 1) return;
        if (horizontal) add('wall', x + from, fixed, to - from, WALL, Infinity);
        else add('wall', fixed, y + from, WALL, to - from, Infinity);
      };
      if (side === doorSide) {
        const start = between(WALL + 10, len - WALL - DOOR - 10);
        seg(0, start);
        seg(start + DOOR, len);
      } else seg(0, len);
    }
    const count = 3 + Math.floor(rnd() * 4);
    for (let i = 0; i < count; i++) {
      const fw = Math.round(between(28, 46));
      const fh = Math.round(between(28, 46));
      add('furniture', Math.round(x + between(WALL + 36, w - WALL - 36 - fw)), Math.round(y + between(WALL + 36, h - WALL - 36 - fh)), fw, fh, 40, { variant: Math.floor(rnd() * 3) });
    }
  }

  const free = (r, margin) => !houses.some((o) => hits(r, o, margin));
  for (let i = 0, tries = 0; i < maxBarrels && tries < 1000 * scale; tries++) {
    const b = { x: Math.round(between(40, WORLD.w - 70)), y: Math.round(between(40, WORLD.h - 70)), w: 30, h: 30 };
    if (!free(b, 30)) continue;
    add('barrel', b.x, b.y, b.w, b.h, 30);
    i++;
  }
  const bushes = [];
  for (let i = 0, tries = 0; i < maxBushes && tries < 1000 * scale; tries++) {
    const x = Math.round(between(40, WORLD.w - 40));
    const y = Math.round(between(40, WORLD.h - 40));
    if (!free({ x: x - 26, y: y - 26, w: 52, h: 52 }, 10)) continue;
    bushes.push({ id: bushes.length, x, y, r: 26 });
    i++;
  }
  return { obstacles, bushes, houses };
}
