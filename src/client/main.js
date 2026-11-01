import { generateMap } from '../game/map.js';
import { createHost, joinServer } from './net.js';
import { createRenderer, SQUAD_COLORS } from './render.js';
import { WEAPON_ORDER, MAX_PLAYERS, worldFor } from '../game/config.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
let sess = null;
let renderer = null;
let map = null;
let started = false;

const show = (id) => ['menu', 'lobby', 'results'].forEach((p) => $(p).classList.toggle('hidden', p !== id));
const hideAll = () => show(null);
const hostMode = $('hostMode');
const hostMax = $('hostMax');

hostMode.addEventListener('change', () => {
  const zombies = hostMode.value === 'zombies';
  const max = zombies ? 4 : MAX_PLAYERS;
  hostMax.max = String(max);
  $('hostMaxLabel').firstChild.textContent = `Max players (1-${max}) `;
  if (+hostMax.value > max) hostMax.value = String(max);
  $('modeHint').textContent = zombies
    ? 'Survive endless hordes together. 1–4 players; a boss appears on horde 10 and every 10 hordes after.'
    : 'Last player standing wins. Up to 21 players.';
});

function fail(msg) {
  if (started) { alert(msg); location.reload(); return; }
  $('menuError').textContent = $('lobbyError').textContent = msg;
  if (sess) { sess.close(); sess = null; }
  show('menu');
}

function renderLobby(l, isHost) {
  show('lobby');
  const modeName = l.mode === 'zombies' ? 'Zombie Survival' : 'Battle Royale';
  $('lobbyTitle').textContent = `${modeName} · "${l.server}" — ${l.players.length}/${l.max} players`;
  $('lobbyList').innerHTML = '';
  for (const p of l.players) { const li = document.createElement('li'); li.textContent = p.name; $('lobbyList').appendChild(li); }
  $('startBtn').classList.toggle('hidden', !isHost);
  $('lobbyNote').textContent = isHost ? 'Share the server name with your friends, then start the match.' : 'Waiting for the host to start…';
}

const callbacks = (isHost) => ({
  onLobby: (l) => renderLobby(l, isHost),
  onStart: ({ seed, count }) => beginMatch(seed, count),
  onSnapshot: (s) => { renderer && renderer.onSnapshot(s); if (s.over && s.board) showBoard(s.board); },
  onError: fail,
  onClose: () => fail('Disconnected from the server.'),
});

$('createBtn').onclick = () => {
  const serverName = $('hostName').value.trim();
  if (!serverName || !/[a-z0-9]/i.test(serverName)) return fail('Enter a server name (letters or numbers).');
  if (typeof window.Peer !== 'function') return fail('Could not load PeerJS. Check your internet connection and reload the page.');
  $('menuError').textContent = '';
  const mode = hostMode.value;
  try {
    sess = createHost({ ...callbacks(true), serverName, maxPlayers: +hostMax.value || MAX_PLAYERS, playerName: $('playerName').value, mode });
  } catch (error) {
    fail(`Could not create the server: ${error.message}`);
  }
};
$('joinBtn').onclick = () => {
  const serverName = $('joinName').value.trim();
  if (!serverName || !/[a-z0-9]/i.test(serverName)) return fail('Enter the server name to join.');
  if (typeof window.Peer !== 'function') return fail('Could not load PeerJS. Check your internet connection and reload the page.');
  $('menuError').textContent = '';
  try {
    sess = joinServer({ ...callbacks(false), serverName, playerName: $('playerName').value });
  } catch (error) {
    fail(`Could not join the server: ${error.message}`);
  }
};
$('startBtn').onclick = () => sess && sess.start && sess.start();
$('againBtn').onclick = () => location.reload();

function showBoard(board) {
  $('boardBody').innerHTML = '';
  for (const r of board) {
    const tr = document.createElement('tr');
    const cells = [r.placement === 1 ? '🏆 1' : r.placement, r.name, `#${r.squad + 1}`, r.kills, r.damage, `${Math.floor(r.time / 60)}:${String(r.time % 60).padStart(2, '0')}`];
    cells.forEach((c, i) => { const td = document.createElement('td'); td.textContent = c; if (i === 2) td.style.color = SQUAD_COLORS[r.squad % SQUAD_COLORS.length]; tr.appendChild(td); });
    $('boardBody').appendChild(tr);
  }
  setTimeout(() => show('results'), 2500);
}

// ---- match + input ----
const keys = new Set();
const mouse = { x: 0, y: 0, down: false };
let pending = { reload: false, grenade: false, selectBox: false, place: false, slot: null };

function beginMatch(seed, count) {
  started = true;
  const world = worldFor(count);
  map = generateMap(seed, world);
  renderer = createRenderer(canvas, map, world);
  hideAll();
  requestAnimationFrame(frame);
  setInterval(sendInput, 50);
}

function sendInput() {
  if (!sess || !started) return;
  const rect = canvas.getBoundingClientRect();
  sess.sendInput({
    mx: (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0),
    my: (keys.has('s') ? 1 : 0) - (keys.has('w') ? 1 : 0),
    aim: Math.atan2(mouse.y - (rect.top + rect.height / 2), mouse.x - (rect.left + rect.width / 2)),
    fire: mouse.down,
    ...pending,
  });
  pending = { reload: false, grenade: false, selectBox: false, place: false, slot: null };
}

function frame() {
  renderer.draw(sess && sess.id);
  requestAnimationFrame(frame);
}

addEventListener('keydown', (e) => {
  if (!started || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === 'r') pending.reload = true;
  if (k === 'g') pending.grenade = true;
  if (k === 'b') pending.selectBox = true;
  if (/^[1-5]$/.test(k)) pending.slot = WEAPON_ORDER[+k - 1];
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); mouse.down = false; });
addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (renderer?.isBoxSelected(sess?.id)) pending.place = true;
  else mouse.down = true;
});
addEventListener('pointerup', (e) => { if (e.button === 0) mouse.down = false; });
addEventListener('pointercancel', () => { mouse.down = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { keys.clear(); mouse.down = false; }
});
