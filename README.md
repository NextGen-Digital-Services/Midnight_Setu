# Midnight Setu

A cinematic 3D night-driving game set on an endless cable-stayed coastal sea bridge, built with **Vite**, **TypeScript (strict)**, **Three.js**, plain **HTML/CSS**, **Web Audio API**, and **Node + Socket.IO**.

## Features

- **Endless Sea Bridge World**: Recycled bridge segments, steel guard rails, warm sodium street lamps with soft halos, soaring cable-stayed pylon towers with animated beacons, distant illuminated city skyline, animated ocean shader with moonlight reflections, moon, and twinkling starfield.
- **High-Speed Arcade Handling**:
  - 4 lanes × 3.5 units wide, all moving forward.
  - Starts at `60 km/h`, max `220 km/h`, boost `260 km/h`.
  - Boost meter `0–100` (drains `25/s`, refills `+15` per near miss).
  - Near miss (within `1.2` units without touching) raises combo up to `x5` and awards `100 × combo` bonus points; combo resets after `3 s`.
  - Distance score accumulates with active combo (`distance × combo`).
  - `3` lives: hits cut speed by `50%`, grant `2 s` invulnerability, trigger spark bursts, camera shake, and crash audio.
  - Traffic density and speed climb every `500 m`, while strictly preserving at least one passable lane.
- **Dynamic Weather**: `Clear`, `Rain` (falling streak particles, wet reflective asphalt, tire spray, reduced lateral grip), and `Fog`.
- **Procedural Cars & Synthesised Audio**: Zero external 3D models or audio files — fast load well under 10 MB. Web Audio API generates engine RPM harmonics, boost turbine whine, wind rush, rain ambience, dual-tone horn, ignition rev, near-miss doppler chime, and crash impact.
- **Multiplayer (`Play With Friends`)**: Create or join a 5-letter room code (up to 4 drivers), shared deterministic traffic seed, 15 Hz state updates with smooth remote car interpolation, projected 3D name tags, live leaderboard, non-colliding player cars, and graceful disconnect handling. Solo mode always works even if the Socket.IO server is offline.
- **Performance & Polish**: `ACESFilmicToneMapping`, selective `UnrealBloomPass`, procedural `PMREMGenerator` reflections, instanced skyline towers, pooled road/traffic/particle buffers with zero allocations in the game loop, pixel ratio capped at `2`, automatic quality downgrade when FPS drops, and `localStorage` persistence with `try/catch`.

## Design Defaults

- **Player name**: Defaults to `Driver` (editable on the menu, max 14 characters).
- **Initial boost**: Starts at `75%` so players can feel boost immediately within the first 10 seconds and chain refills via near misses.
- **Ignition key (`I`)**: Clicking **PLAY** starts the engine immediately at `60 km/h` for instant fun; pressing `I` anytime toggles the engine on/off with starter ignition sound.
- **Distance scoring**: Accumulates incrementally each frame (`score += distDelta × combo`) plus `100 × combo` on each near miss, so earned score never decreases when a combo timer expires.
- **Multiplayer restart**: Room host controls weather selection and race start/restart; non-host players see a live standby status or can switch directly to Solo.
- **Graphics auto-detect**: Defaults to `High` on desktop with >4 cores and `Medium` on touch/mobile or lower-core devices.

## Local Development

### Prerequisites

- Node.js 20+ and npm

### Install & Run

```bash
npm install
npm run dev
```

`npm run dev` starts **both** services concurrently:
- **Client (Vite)**: http://localhost:5173
- **Multiplayer Server (Socket.IO)**: http://localhost:3001 (health check at `/health`)

Vite proxies `/socket.io` and `/health` from port `5173` to `3001` automatically.

### Build & Production Check

```bash
npm run build
npm run start
```

- Client bundle outputs to `dist/`.
- Compiled Socket.IO server outputs to `dist-server/`.

## Controls

### Desktop

| Key | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | Steer left / right |
| `W` or `↑` | Accelerate |
| `S` or `↓` | Brake |
| `Space` | Boost |
| `I` | Start / toggle engine |
| `C` | Cycle camera (`Chase`, `Bumper`, `Overhead`) |
| `H` | Horn |
| `P` / `Esc` | Pause / resume |
| `M` | Mute / unmute audio |

### Mobile / Touch

- Auto-accelerates smoothly to `220 km/h`.
- Multi-touch **Left / Right**, **Brake**, and **Boost** buttons support simultaneous steering and boost/brake inputs via `PointerEvent` tracking.

## Deployment

### 1. Deploy the Socket.IO Server (Render or Railway)

1. Push this repository to GitHub.
2. Create a new **Web Service** on **Render** or **Railway** pointing to this repo.
3. Configure:
   - **Build Command**: `npm install && npm run build:server`
   - **Start Command**: `npm run start`
   - **Health Check Path**: `/health`
   - **Environment Variables**:
     - `CORS_ORIGIN`: Your Vercel client URL (e.g. `https://midnight-setu.vercel.app`) — supports comma-separated origins.
     - `PORT`: Provided automatically by Render/Railway.
4. Copy the deployed server HTTPS URL (e.g. `https://midnight-setu-server.onrender.com`).

### 2. Deploy the Frontend Client (Vercel)

1. Import the same repository into **Vercel**.
2. Configure:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build:client`
   - **Output Directory**: `dist`
   - **Environment Variables**:
     - `VITE_SOCKET_URL`: Your deployed Socket.IO server URL (e.g. `https://midnight-setu-server.onrender.com`).
3. Deploy and visit your live URL.

> If `VITE_SOCKET_URL` is unreachable or omitted in static hosting, Solo mode continues to work seamlessly without errors.

## Project Structure

```text
├── index.html
├── server/index.ts        # Node + Socket.IO multiplayer server
├── src/
│   ├── main.ts            # Bootstrap entry
│   ├── styles/main.css    # Responsive dark glass UI (360px+ & desktop)
│   ├── core/
│   │   ├── constants.ts   # Lanes, speeds, weather & quality presets
│   │   ├── types.ts       # Shared TypeScript interfaces
│   │   ├── rng.ts         # Deterministic Mulberry32 PRNG
│   │   ├── storage.ts     # Safe localStorage persistence (try/catch)
│   │   └── audio.ts       # Web Audio API sound synthesizer
│   ├── game/
│   │   ├── textures.ts    # Procedural canvas textures & PMREM night env
│   │   ├── carBuilder.ts  # Procedural GT coupe & traffic vehicles
│   │   ├── world.ts       # Sea bridge, pylons, ocean shader, skyline, rain
│   │   ├── traffic.ts     # Pooled seeded traffic with open-lane guarantee
│   │   ├── particles.ts   # Pooled collision sparks & rain tire spray
│   │   ├── multiplayer.ts # Socket.IO client wrapper
│   │   └── engine.ts      # Main Three.js loop, cameras, physics & FX
│   └── ui/ui.ts           # Menus, lobby, HUD, pause, settings & mobile touch
├── README.md
└── CREDITS.md
```

## License

MIT
