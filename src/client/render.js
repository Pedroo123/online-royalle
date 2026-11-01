import { WEAPONS, WEAPON_ORDER, PLAYER, VEST_MAX, DROP, BOX } from '../game/config.js';

export const SQUAD_COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6'];
const GUN_COLORS = { pistol: '#ddd', shotgun: '#c98', smg: '#9cf', m4a1: '#333' };
const LOOT_COLORS = { gun: '#ffd23f', ammo: '#d9d9d9', vest: '#4fc3f7', grenade: '#8bc34a', wood: '#8d5a2b' };

export function createRenderer(canvas, map, WORLD) {
  const ctx = canvas.getContext('2d');
  const disp = new Map();
  const fx = [];
  const feed = [];
  const punch = new Map();
  const zombieDisp = new Map();
  const zombiePunch = new Map();
  let banner = null;
  let cam = { x: WORLD.w / 2, y: WORLD.h / 2 };
  let lastDraw = performance.now();
  let lastSnap = null;
  let snapAt = performance.now();

  const nameOf = (s, id) => (s.players.find((p) => p.id === id) || {}).name || 'Someone';

  function onSnapshot(s) {
    lastSnap = s;
    snapAt = performance.now();
    const zombieIds = new Set((s.zombies || []).map((z) => z.id));
    for (const id of zombieDisp.keys()) if (!zombieIds.has(id)) zombieDisp.delete(id);
    for (const id of zombiePunch.keys()) if (!zombieIds.has(id)) zombiePunch.delete(id);

    for (const p of s.players) {
      const r = punch.get(p.id);
      if (!r) punch.set(p.id, { n: p.punches, t0: -1e9 });
      else if (r.n !== p.punches) { r.n = p.punches; r.t0 = snapAt; }
    }
    for (const z of s.zombies || []) {
      const r = zombiePunch.get(z.id);
      if (!r) zombiePunch.set(z.id, { n: z.punches, t0: -1e9 });
      else if (r.n !== z.punches) { r.n = z.punches; r.t0 = snapAt; }
    }

    for (const e of s.events) {
      if (e.type === 'explosion') fx.push({ x: e.x, y: e.y, r: e.r, t0: snapAt });
      else if (e.type === 'kill') feed.push({ text: e.killer ? `${nameOf(s, e.killer)} eliminated ${nameOf(s, e.victim)}` : `${nameOf(s, e.victim)} died`, t0: snapAt });
      else if (e.type === 'drop') banner = { text: 'Supply drop incoming!', t0: snapAt };
      else if (e.type === 'horde') banner = { text: e.boss ? `HORDE ${e.horde} — BOSS INCOMING` : `HORDE ${e.horde} INCOMING`, t0: snapAt };
      else if (e.type === 'zombie-kill' && e.boss) feed.push({ text: 'Boss zombie defeated!', t0: snapAt });
    }
  }

  // The drone follows you while alive, then a living teammate, then anyone alive.
  function followTarget(s, meId) {
    const me = s.players.find((p) => p.id === meId);
    if (me && me.alive) return me;
    const mate = me && s.players.find((p) => p.alive && p.squad === me.squad);
    return mate || s.players.find((p) => p.alive) || me;
  }

  function draw(meId, uiNote) {
    const s = lastSnap;
    if (!s) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastDraw) / 1000);
    lastDraw = now;
    const W = (canvas.width = canvas.clientWidth * devicePixelRatio);
    const H = (canvas.height = canvas.clientHeight * devicePixelRatio);
    const scale = Math.min(W, H) / (s.mode === 'zombies' ? 700 : 900);
    const me = s.players.find((p) => p.id === meId);
    const k = 1 - Math.exp(-dt * 25);
    for (const p of s.players) {
      const d = disp.get(p.id) || { x: p.x, y: p.y, a: p.a };
      d.x += (p.x - d.x) * k; d.y += (p.y - d.y) * k;
      let da = p.a - d.a; da = Math.atan2(Math.sin(da), Math.cos(da)); d.a += da * k;
      disp.set(p.id, d);
    }
    for (const z of s.zombies || []) {
      const d = zombieDisp.get(z.id) || { x: z.x, y: z.y };
      d.x += (z.x - d.x) * k; d.y += (z.y - d.y) * k;
      zombieDisp.set(z.id, d);
    }
    const target = followTarget(s, meId);
    if (target) { const d = disp.get(target.id); cam.x += (d.x - cam.x) * (1 - Math.exp(-dt * 8)); cam.y += (d.y - cam.y) * (1 - Math.exp(-dt * 8)); }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(scale, 0, 0, scale, W / 2 - cam.x * scale, H / 2 - cam.y * scale);

    ctx.fillStyle = '#5a8f4e';
    ctx.fillRect(0, 0, WORLD.w, WORLD.h);
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= WORLD.w; x += 200) { ctx.moveTo(x, 0); ctx.lineTo(x, WORLD.h); }
    for (let y = 0; y <= WORLD.h; y += 200) { ctx.moveTo(0, y); ctx.lineTo(WORLD.w, y); }
    ctx.stroke();

    ctx.fillStyle = '#c9b896';
    for (const h of map.houses) ctx.fillRect(h.x, h.y, h.w, h.h);

    const broken = new Set(s.broken);
    const looted = new Set(s.looted);
    for (const b of map.bushes) {
      ctx.fillStyle = looted.has(b.id) ? 'rgba(46,100,46,0.5)' : '#2e7d32';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill();
    }
    for (const o of map.obstacles) {
      if (broken.has(o.id)) continue;
      ctx.fillStyle = o.kind === 'wall' ? '#4a4a4a' : o.kind === 'barrel' ? '#a1452c' : ['#8d5a2b', '#6d4c41', '#a1887f'][o.variant || 0];
      ctx.fillRect(o.x, o.y, o.w, o.h);
      if (o.kind !== 'wall') { ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2; ctx.strokeRect(o.x, o.y, o.w, o.h); }
    }
    for (const box of s.playerBoxes || []) {
      if (broken.has(box.id)) continue;
      ctx.fillStyle = '#808080';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = '#424242'; ctx.lineWidth = 2;
      ctx.strokeRect(box.x, box.y, box.w, box.h);
      ctx.fillStyle = '#111';
      ctx.fillRect(box.x, box.y - 7, box.w, 4);
      ctx.fillStyle = '#d6d6d6';
      ctx.fillRect(box.x, box.y - 7, box.w * box.hp / BOX.hp, 4);
    }

    for (const l of s.loot) {
      ctx.fillStyle = LOOT_COLORS[l.kind] || '#fff';
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(l.x, l.y, 8, 0, 7); ctx.fill(); ctx.stroke();
      if (l.kind === 'gun' || l.kind === 'ammo') { ctx.fillStyle = '#000'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.fillText((l.weapon || '')[0].toUpperCase(), l.x, l.y + 3); }
    }
    if (s.drop) {
      const fall = Math.max(0, (s.drop.landAt - s.t) / DROP.fall);
      const y = s.drop.y - fall * 500;
      ctx.fillStyle = s.drop.landed ? '#8d6e63' : '#fff';
      ctx.strokeStyle = '#d32f2f'; ctx.lineWidth = 4;
      ctx.fillRect(s.drop.x - 18, y - 18, 36, 36); ctx.strokeRect(s.drop.x - 18, y - 18, 36, 36);
      if (!s.drop.landed) { ctx.beginPath(); ctx.arc(s.drop.x, s.drop.y, 30, 0, 7); ctx.stroke(); }
    }

    for (const z of s.zombies || []) {
      const d = zombieDisp.get(z.id);
      const radius = z.radius;
      const punchState = zombiePunch.get(z.id);
      const punchPhase = punchState ? (now - punchState.t0) / 250 : 1;
      const punchExtension = punchPhase < 1 ? Math.sin(punchPhase * Math.PI) * radius : 0;
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(z.a || 0);
      ctx.fillStyle = z.boss ? '#6c8d42' : '#73945d';
      ctx.beginPath();
      ctx.arc(radius * 0.65 + punchExtension, -radius * 0.6, radius * 0.3, 0, Math.PI * 2);
      ctx.arc(radius * 0.65 + punchExtension, radius * 0.6, radius * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = z.boss ? '#316d36' : '#4b9b50';
      ctx.strokeStyle = z.boss ? '#b7f36b' : '#a6e88a';
      ctx.lineWidth = z.boss ? 4 : 3;
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#172b19';
      ctx.beginPath();
      ctx.arc(-radius * 0.35, -radius * 0.18, 2.5, 0, Math.PI * 2);
      ctx.arc(radius * 0.35, -radius * 0.18, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      const barWidth = z.boss ? 48 : 34;
      const barY = d.y - radius - 10;
      ctx.fillStyle = '#101510';
      ctx.fillRect(d.x - barWidth / 2, barY, barWidth, 4);
      ctx.fillStyle = z.boss ? '#c1f56b' : '#71d46b';
      ctx.fillRect(d.x - barWidth / 2, barY, barWidth * Math.max(0, z.hp) / z.maxHp, 4);
      if (z.boss) {
        ctx.textAlign = 'center'; ctx.font = 'bold 10px sans-serif'; ctx.fillStyle = '#d7ff90';
        ctx.fillText('BOSS', d.x, barY - 4);
      }
    }

    for (const p of s.players) {
      if (!p.alive) continue;
      const d = disp.get(p.id);
      const col = SQUAD_COLORS[p.squad % SQUAD_COLORS.length];
      ctx.save();
      ctx.translate(d.x, d.y); ctx.rotate(d.a);
      if (p.cur === 'fists') {
        const r = punch.get(p.id);
        const ph = r ? (now - r.t0) / 250 : 1;
        const ext = ph < 1 ? Math.sin(ph * Math.PI) * 22 : 0;
        const right = r && r.n % 2 === 0;
        ctx.fillStyle = '#f1c27d';
        ctx.beginPath();
        ctx.arc(14 + (right ? 0 : ext), -9, 5, 0, 7);
        ctx.arc(14 + (right ? ext : 0), 9, 5, 0, 7);
        ctx.fill();
      } else {
        ctx.fillStyle = GUN_COLORS[p.cur] || '#ccc';
        ctx.fillRect(6, -3, p.cur === 'pistol' ? 18 : 28, 6);
      }
      ctx.fillStyle = col; ctx.strokeStyle = p.id === meId ? '#fff' : '#000'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, PLAYER.radius, 0, 7); ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.textAlign = 'center'; ctx.font = '12px sans-serif'; ctx.fillStyle = '#fff';
      ctx.fillText(p.name, d.x, d.y - 24);
      if (me && p.squad === me.squad) {
        ctx.fillStyle = '#000'; ctx.fillRect(d.x - 16, d.y - 21, 32, 4);
        ctx.fillStyle = '#4caf50'; ctx.fillRect(d.x - 16, d.y - 21, 32 * Math.max(0, p.hp) / PLAYER.hp, 4);
      }
    }

    const age = (now - snapAt) / 1000;
    ctx.fillStyle = '#ffeb3b';
    for (const b of s.bullets) { ctx.beginPath(); ctx.arc(b.x + b.vx * Math.min(age, 0.1), b.y + b.vy * Math.min(age, 0.1), 3, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#222';
    for (const g of s.grenades) { ctx.beginPath(); ctx.arc(g.x, g.y, 7, 0, 7); ctx.fill(); }
    for (let i = fx.length - 1; i >= 0; i--) {
      const e = fx[i], a = (now - e.t0) / 400;
      if (a >= 1) { fx.splice(i, 1); continue; }
      ctx.fillStyle = `rgba(255,${Math.round(180 - 120 * a)},40,${0.7 * (1 - a)})`;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (0.4 + 0.6 * a), 0, 7); ctx.fill();
    }

    const z = s.zone;
    if (s.mode !== 'zombies') {
      ctx.fillStyle = 'rgba(200,30,30,0.35)';
      ctx.beginPath();
      ctx.rect(-5000, -5000, WORLD.w + 10000, WORLD.h + 10000);
      if (!z.full && z.r > 0) ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
      if (!z.full && z.r > 0) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, 7); ctx.stroke(); }
    }

    drawHud(s, me, target, W, H, now, uiNote);
  }

  function drawHud(s, me, target, W, H, now, uiNote) {
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    const w = W / devicePixelRatio, h = H / devicePixelRatio;
    ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = 'bold 16px sans-serif';
    const mm = Math.floor(s.t / 60), ss = String(Math.floor(s.t % 60)).padStart(2, '0');
    const z = s.zone;
    const zoneText = z.full ? 'ALL CONTAMINATED' : z.closing ? 'Zone closing!' : z.nextShrink != null ? `Zone closes in ${Math.max(0, Math.ceil(z.nextShrink - s.t))}s` : '';
    const modeText = s.mode === 'zombies'
      ? `Horde ${s.horde}   Zombies: ${s.zombies.length}${s.zombies.length === 0 && s.nextHordeAt !== null ? `   Next: ${Math.max(0, Math.ceil(s.nextHordeAt - s.t))}s` : ''}`
      : zoneText;
    ctx.shadowColor = '#000'; ctx.shadowBlur = 4;
    ctx.fillText(`${mm}:${ss}   Alive: ${s.alive}   ${modeText}`, 14, 24);
    if (target && me && target.id !== me.id) ctx.fillText(`Spectating ${target.name}`, 14, 46);
    if (uiNote) ctx.fillText(uiNote, 14, 68);
    ctx.shadowBlur = 0;

    for (let i = feed.length - 1; i >= 0; i--) if (now - feed[i].t0 > 6000) feed.splice(i, 1);
    ctx.textAlign = 'right';
    feed.slice(-5).forEach((f, i) => { ctx.fillStyle = '#fff'; ctx.fillText(f.text, w - 14, 24 + i * 20); });
    if (banner && now - banner.t0 < 5000) { ctx.textAlign = 'center'; ctx.font = 'bold 22px sans-serif'; ctx.fillStyle = '#ffeb3b'; ctx.fillText(banner.text, w / 2, 60); }

    if (me && me.alive) {
      const bx = 14, by = h - 70;
      ctx.fillStyle = '#000a'; ctx.fillRect(bx, by, 220, 14); ctx.fillRect(bx, by + 18, 220, 8);
      ctx.fillStyle = '#e53935'; ctx.fillRect(bx, by, 220 * Math.max(0, me.hp) / PLAYER.hp, 14);
      ctx.fillStyle = '#4fc3f7'; ctx.fillRect(bx, by + 18, 220 * me.vest / VEST_MAX, 8);
      ctx.textAlign = 'left'; ctx.font = 'bold 14px sans-serif'; ctx.fillStyle = '#fff';
      const wp = WEAPONS[me.cur];
      const ammo = me.mag === null ? '' : `  ${me.reloading ? 'reloading…' : `${me.mag} / ${me.reserve}`}`;
      ctx.fillText(`HP ${me.hp}  Vest ${me.vest}/${VEST_MAX}  Grenades ${me.gren}/2${s.mode === 'zombies' ? `  Wood ${me.wood}${me.boxSelected ? '  Box selected — click to place' : ''}` : ''}`, bx, by - 8);
      ctx.fillText(wp.name + ammo, bx, by + 46);
      ctx.fillText(WEAPON_ORDER.map((k, i) => (k === 'fists' || me.guns.includes(k) ? `[${i + 1}]${k === me.cur ? '*' : ''}${WEAPONS[k].name}` : '')).filter(Boolean).join('  '), bx, by + 64);
    }

    // minimap
    const ms = 140, mx = w - ms - 14, my = h - ms - 14, f = ms / WORLD.w;
    ctx.fillStyle = '#000a'; ctx.fillRect(mx, my, ms, ms);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
    if (s.mode !== 'zombies' && !z.full && z.r > 0) { ctx.beginPath(); ctx.arc(mx + z.x * f, my + z.y * f, z.r * f, 0, 7); ctx.stroke(); }
    for (const p of s.players) {
      if (!p.alive || !me || p.squad !== me.squad) continue;
      ctx.fillStyle = p.id === me.id ? '#fff' : SQUAD_COLORS[p.squad % SQUAD_COLORS.length];
      ctx.beginPath(); ctx.arc(mx + p.x * f, my + p.y * f, 3, 0, 7); ctx.fill();
    }
    if (s.mode === 'zombies') {
      ctx.fillStyle = '#8eea70';
      for (const zombie of s.zombies) {
        ctx.fillRect(mx + zombie.x * f - 1, my + zombie.y * f - 1, zombie.boss ? 5 : 3, zombie.boss ? 5 : 3);
      }
    }
    if (s.drop && !s.drop.landed) { ctx.fillStyle = '#ffeb3b'; ctx.fillRect(mx + s.drop.x * f - 2, my + s.drop.y * f - 2, 4, 4); }
  }

  function isBoxSelected(meId) {
    return !!lastSnap?.players.find((player) => player.id === meId)?.boxSelected;
  }

  return { onSnapshot, draw, followTarget, isBoxSelected };
}
