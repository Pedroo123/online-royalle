# online-royalle
Battle royalle on your browser, simple but fun.

* Runs entirely in the browser, no account needed.
* Servers are hosted by the player who creates them (WebRTC peer-to-peer via [PeerJS](https://peerjs.com)): pick a server name and a max player count, share the name, start the match. Keep the host's tab open and in the foreground.
* Squads of 3, at most 7 squads (21 players). Drone (top-down) camera follows you, then your living teammates once you are dead.
* Start with fists; break barrels/furniture and search bushes for guns, ammo, vests (+10 each, max 50) and grenades (carry 2). One supply drop per match, at least 430 units from every player.
* Weapons: fists (6 dmg), pistol 9mm (9 rounds, 20), SMG (20 rounds, 8), M4A1 (12 rounds, 15), shotgun (8 pellets in a cone, 11 each, strongest).
* Safe zone closes every 3 minutes; outside it (and everywhere after 12 minutes) you lose 5 hp/s (this bypasses vests). Vests absorb bullet and explosion damage before health. Teammates don't hurt each other with bullets; explosions hurt everyone in the radius.
* Last player standing wins; a scoreboard is shown at the end.
* Zombie Survival is a co-op mode for 1–4 players with endless hordes. Horde 1 has 7 zombies at 50 HP; hordes 2–9 and 11 onward have 7 × the horde number at 100 HP. Horde 10 is one 700 HP boss; every tenth horde after adds another boss. Normal zombies deal 10 damage per punch; bosses deal 35. Kills have independent 10% ammo and 8% vest drop chances.

Controls: WASD move · mouse aim · click fire/punch · R reload · 1-5 select weapon · G throw grenade.

## Run
```
npm start        # serves the folder on http://localhost:8080 (any static server works)
npm test         # game rule tests
```

`npm start` serves the browser app; use **Create a server** in the menu to host a multiplayer match. Match signaling uses PeerJS, so the browser needs an internet connection.

## Project layout
* `src/client/` — browser input, rendering, and PeerJS networking.
* `src/game/` — game rules, map generation, and shared configuration.
* `test/` — automated game-rule tests.
