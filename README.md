# Horizon Sky

A browser-based 3D open-world multiplayer flight game built with **Three.js**, **Rapier.js (WASM)**, **React + Tailwind CSS + Zustand**, and **Colyseus**.

## Features Implemented

### Phase 1 — Core Flight
- **Endless Ocean & Sky:** Custom GLSL ocean wave shader with cel-shaded foam crests, sun specular glints, world-locked coordinates, sky dome, drifting low-poly clouds, and matching CPU wave height sampling.
- **Archipelago (`WORLD_ISLANDS`):** 4 stylized low-poly islands with `THREE.LOD` meshes and Rapier terrain/runway colliders — **Horizon Hub** (paved runway, tower, hangars), **Mt. Caldera** (volcano), **Beacon Rock** (lighthouse with rotating beam), and **Coral Atoll** (dirt airstrip).
- **6-DOF Flight Physics:** Fixed 120 Hz Rapier.js simulation with custom aerodynamics (air density lapse, lift/drag/stall curves, ground effect, wind/turbulence, static stability), toggleable Fly-by-Wire (`Tab`), 3-point raycast landing gear with steering/brakes, and ocean buoyancy/crash detection.
- **Floating Origin:** Automatic X/Z origin shifting at 2,000 m threshold to prevent WebGL jitter.
- **HUD & Audio:** Artificial horizon, compass bar, mini radar, telemetry gauges, 3 camera modes (`chase`, `cockpit`, `orbit`), keyboard/mouse-wheel/gamepad input, and procedural Web Audio engine/wind synthesis.

### Phase 2 — Open-World Multiplayer
- **Colyseus Server (`open_world` room):** Binary delta-state sync (20 Hz client send / 50 ms server patch), server-side anti-cheat clamping, teleport guard, and health endpoint (`GET /health`).
- **Area of Interest (AOI):** Combines `@filterChildren` bandwidth suppression with server-driven `AOI_ENTER` / `AOI_LEAVE` events (6,000 m horizontal radius).
- **Smooth Remote Aircraft:** Snapshot interpolation (cubic Hermite + shortest-path quaternion slerp) with bounded damped extrapolation, animated control surfaces, custom livery colors, and wingtip trails.
- **Social Features:** 3D friend markers with distance & relative altitude (plus off-screen edge indicators), remote pilot blips on the mini radar, editable callsign & livery (`localStorage`), **Join Friend** formation spawning, and rate-limited global/system **Radio Chat**.
- **Offline Fallback:** If the server is unreachable, the client stays playable solo and auto-reconnects with backoff.

## Quick Start

```bash
npm install
npm run dev
```

- **Client:** `http://localhost:5173`
- **Multiplayer Server:** `ws://localhost:2567` (health check: `http://localhost:2567/health`)

### Local Wi-Fi / LAN Play

`client/vite.config.ts` sets `host: true`, and `MultiplayerClient` automatically connects to `window.location.hostname:2567`.

1. Run `npm run dev` on the host machine.
2. Open `http://<HOST_LAN_IP>:5173` on other devices connected to the same Wi-Fi/LAN.
3. If another device cannot connect, allow TCP ports `5173` and `2567` through your firewall (e.g., `ufw allow 5173,2567/tcp`).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start both `@sky/server` (`2567`) and `@sky/client` (`5173`) |
| `npm run dev:server` | Start only the Colyseus server (`tsx watch src/index.ts`) |
| `npm run dev:client` | Start only the Vite dev server |
| `npm run typecheck` | Typecheck `@sky/shared`, `@sky/client`, and `@sky/server` |
| `npm run test` | Run Vitest unit and integration tests |
| `npm run build` | Build/typecheck all three workspaces |

## Controls

| Action | Key / Input |
| --- | --- |
| Pitch | `W` / `S` or `↑` / `↓` (toggle Invert Pitch in Controls drawer) |
| Roll | `A` / `D` or `←` / `→` |
| Rudder / Nose-wheel Steer | `Q` / `E` |
| Throttle | `Shift` / `Ctrl`, `=` / `-`, or Mouse Wheel |
| Flaps (`0` / `50` / `100%`) | `F` |
| Wheel Brakes | `Space` / `B` |
| Toggle Fly-by-Wire | `Tab` |
| Cycle Camera | `C` (+ drag mouse to look in chase/orbit) |
| Reset to Runway / Air Start | `R` / `T` |
| Radio Chat | `Enter` to focus/send, `Escape` to return to flight |
| Controls Guide | `H` |

HTML5 gamepads are also polled automatically (left stick roll/pitch, axis 2 yaw, triggers throttle, button 0 brakes).

## Documentation

- [AGENTS.md](AGENTS.md) — Engineering conventions, gotchas, and handoff notes for future AI chats.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System architecture and complete source map.
- [docs/MULTIPLAYER_PROTOCOL.md](docs/MULTIPLAYER_PROTOCOL.md) — Colyseus schemas, network messages, AOI, anti-cheat, and interpolation.
- [docs/ROADMAP.md](docs/ROADMAP.md) — MVP roadmap and Phase 3 / Phase 4 guides.
