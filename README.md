# Biplane Duel

A two-player biplane dogfight for the browser, in the spirit of Peter Mason's
1989 Amiga game. One computer runs the server; each player opens it in a browser.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer. There is nothing to install.

    node server.js

It prints the addresses to open: `http://localhost:8080` on the same computer, and
a network address for the other player. Each player enters a callsign, and the match
starts when two are in. Anyone else who joins watches and takes the next free seat.

If the other computer can't connect, allow Node through the host's firewall. To use
another port, set `PORT` (`PORT=9000 node server.js`; in PowerShell,
`$env:PORT=9000; node server.js`).

There are no passwords, so keep it on a network you trust.

## Controls

| Key | Action |
| --- | --- |
| Left / Right (or A / D) | Turn anticlockwise / clockwise |
| Up / Down (or W / S) | Throttle up / down |
| Space or Enter | Fire |
| E or X | Eject; then Up opens the parachute |
| M | Sound on / off |

### Phones and tablets

Open the network address on the device; the on-screen buttons appear by themselves.
Turn the phone sideways for the biggest picture. You can slide your thumb between the
two turn buttons, and **Eject** becomes **Chute** once you have bailed out. **Full screen**
appears where the browser supports it. On an iPhone, use Share > Add to Home Screen.

## Rules

- **Take off:** throttle up, then pull the nose up once you have speed.
- **Stalling:** climb too steeply and you stall. Let the nose drop to regain speed.
- **Damage:** three hits destroy a plane. Land gently and stop to be repaired.
- **Ejecting:** glide down, walk to the hangar and you get a new plane at no cost.
- **Scoring:** 1 point when your opponent is shot down or crashes, 2 for shooting
  a pilot who has ejected. First to 10 wins; a tie at 10 or more plays on.
- The sky wraps round at the sides, and clouds hide you.

## Code

- `game.js`: the simulation and rules. Tuning values are in `T` at the top.
- `server.js`, `websocket.js`: login, matchmaking and networking
- `public/`: the browser client
- `npm test`: runs the tests (the network test needs Node 22+)
