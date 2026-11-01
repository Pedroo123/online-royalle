// Peer-to-peer networking (WebRTC through PeerJS). The player who creates a
// server is the host: the host's browser runs the authoritative simulation and
// streams snapshots to the other players. No account or dedicated server needed.
import { Game } from '../game/game.js';
import { TICK, SNAP_RATE, MAX_PLAYERS, ZOMBIE } from '../game/config.js';

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const peerIdFor = (serverName) => 'orb-royale-' + slug(serverName);
const cleanName = (s) => String(s || 'Player').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Player';

function errorText(e) {
  if (e.type === 'unavailable-id') return 'A server with that name is already running.';
  if (e.type === 'peer-unavailable') return 'Server not found. Check the name.';
  return 'Connection error: ' + (e.type || e.message || e);
}

export function createHost({ serverName, maxPlayers, playerName, mode = 'battle-royale', onLobby, onStart, onSnapshot, onError }) {
  const maxAllowed = mode === 'zombies' ? ZOMBIE.maxPlayers : MAX_PLAYERS;
  const max = Math.max(1, Math.min(maxAllowed, Math.floor(maxPlayers) || maxAllowed));
  const peer = new Peer(peerIdFor(serverName));
  const players = [{ id: 'p1', name: cleanName(playerName), conn: null }];
  let nextId = 2;
  let game = null;
  let timer = null;

  const lobby = () => ({ t: 'lobby', server: serverName, mode, max, players: players.map((p) => ({ id: p.id, name: p.name })) });
  const broadcast = (m) => players.forEach((p) => p.conn && p.conn.open && p.conn.send(m));
  const publishLobby = () => { broadcast(lobby()); onLobby(lobby()); };

  peer.on('open', () => onLobby(lobby()));
  peer.on('error', (e) => onError(errorText(e)));
  peer.on('connection', (conn) => {
    let me = null;
    const reject = (reason) => { conn.send({ t: 'reject', reason }); setTimeout(() => conn.close(), 300); };
    conn.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'join' && !me) {
        if (game) return reject('The match already started.');
        if (players.length >= max) return reject('Server is full.');
        me = { id: 'p' + nextId++, name: cleanName(m.name), conn };
        players.push(me);
        conn.send({ t: 'welcome', id: me.id });
        publishLobby();
      } else if (m.t === 'input' && me && game && m.i && typeof m.i === 'object') {
        game.setInput(me.id, m.i);
      }
    });
    conn.on('close', () => {
      if (!me) return;
      if (game) game.removePlayer(me.id);
      else { players.splice(players.indexOf(me), 1); publishLobby(); }
    });
  });

  return {
    id: 'p1',
    start() {
      if (game) return;
      const seed = (Math.random() * 0xffffffff) >>> 0;
      game = new Game({ seed, players: players.map(({ id, name }) => ({ id, name })), mode });
      broadcast({ t: 'start', seed, count: players.length, mode });
      onStart({ seed, count: players.length, mode });
      let last = performance.now(), acc = 0, ticks = 0;
      timer = setInterval(() => {
        const now = performance.now();
        acc = Math.min(acc + (now - last) / 1000, 5 / TICK);
        last = now;
        while (acc >= 1 / TICK) {
          acc -= 1 / TICK;
          game.step(1 / TICK);
          if (++ticks % Math.round(TICK / SNAP_RATE) === 0 || game.over) {
            const s = game.snapshot();
            onSnapshot(s);
            broadcast({ t: 'snap', s });
            if (s.over) { clearInterval(timer); return; }
          }
        }
      }, 1000 / TICK);
    },
    sendInput(i) { if (game) game.setInput('p1', i); },
    close() { clearInterval(timer); peer.destroy(); },
  };
}

export function joinServer({ serverName, playerName, onLobby, onStart, onSnapshot, onError, onClose }) {
  const peer = new Peer();
  let conn = null;
  let id = null;
  peer.on('error', (e) => onError(errorText(e)));
  peer.on('open', () => {
    conn = peer.connect(peerIdFor(serverName), { reliable: true });
    conn.on('open', () => conn.send({ t: 'join', name: playerName }));
    conn.on('close', () => onClose());
    conn.on('data', (m) => {
      if (m.t === 'welcome') id = m.id;
      else if (m.t === 'lobby') onLobby(m, id);
      else if (m.t === 'start') onStart({ seed: m.seed, count: m.count, mode: m.mode || 'battle-royale' });
      else if (m.t === 'snap') onSnapshot(m.s);
      else if (m.t === 'reject') onError(m.reason);
    });
  });
  return {
    get id() { return id; },
    sendInput(i) { if (conn && conn.open) conn.send({ t: 'input', i }); },
    close() { peer.destroy(); },
  };
}
