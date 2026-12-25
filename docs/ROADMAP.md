# Roadmap — Horizon Sky

## Vision & Full Tech Stack

Open-world multiplayer 3D flight simulator/adventure in the browser combining accessible yet realistic 6-DOF flight physics, social hangouts, dynamic world events, and a phased story campaign.

| Component | Technology | Status |
| --- | --- | --- |
| Monorepo | TypeScript, npm workspaces (+ `pnpm-workspace.yaml`) | Ready |
| 3D Rendering | Three.js, custom GLSL ocean & sky shaders | Active |
| Physics | Rapier.js (`@dimforge/rapier3d-compat`) + 6-DOF aero + FBW | Active |
| UI & HUD | React 18, Tailwind CSS v4, Zustand | Active |
| Game Server | Node.js, Express, Colyseus 0.15 | Active |
| Persistence | PostgreSQL + Redis (accounts, story progress, leaderboards) | Planned (Phase 4) |
| 3D Assets | Blender → `.glb` (glTF 2.0 + Draco) | Future |
| Deployment | Docker, Nginx / Caddy, CDN | Planned (Phase 4) |

---

## Phase 1 — Core Flight (Offline) ✅

Committed in `9ea5f6c`:
- [x] Monorepo scaffold (`shared/`, `client/`, `server/`)
- [x] Endless GLSL ocean shader + sky dome + drifting clouds
- [x] 4 procedural LOD islands (`Horizon Hub`, `Mt. Caldera`, `Beacon Rock`, `Coral Atoll`) with Rapier trimesh + runway colliders
- [x] Low-poly aircraft mesh with animated control surfaces, propeller, nav lights, wingtip contrails
- [x] 6-DOF aerodynamics, Fly-by-Wire assist, 3-point raycast landing gear, ocean buoyancy
- [x] Floating Origin (2,000 m X/Z threshold)
- [x] Chase / cockpit / orbit cameras, keyboard/mouse/gamepad input, procedural Web Audio
- [x] HUD (airspeed, altitude, VSI, throttle, artificial horizon, compass bar, mini radar)

## Phase 2 — Open-World Multiplayer ✅

Committed in `b39ccb7`:
- [x] Colyseus `open_world` server with `/health`, CORS, and `scripts/dev.mjs` dual launcher
- [x] Global `roster` + `@filterChildren` `aircraft` schemas with anti-cheat validation & teleport guard
- [x] Server-driven `AOI_ENTER` / `AOI_LEAVE` visibility events (6,000 m radius)
- [x] `colyseus.js` client with offline fallback, reconnect backoff, and StrictMode-safe disposal
- [x] Snapshot buffer with Hermite/slerp interpolation & bounded extrapolation
- [x] 3D friend markers (on-screen tags + off-screen edge indicators) via 60 FPS `markerBridge`
- [x] Editable callsign & livery color (`localStorage`), remote pilot blips on `MiniRadar`
- [x] **Join Friend** formation / fly-in spawning
- [x] Rate-limited global/system **Radio Chat** with history replay
- [x] Unit & live Colyseus room integration tests + two-tab browser verification

---

## Phase 3 — First World Event (Next)

Goal: Server-scheduled shared **Air Races** inside `open_world` (foundation for later co-op events).

### Suggested Implementation Checklist
1. **Shared (`@sky/shared`):**
   - Add race course definitions (e.g., Horizon Archipelago loop linking Hub → Beacon Rock → Mt. Caldera → Coral Atoll) with ordered checkpoint rings (`id, position, normal/heading, radius`).
   - Add `AirRaceState`, `RaceCheckpoint`, `RaceLeaderboardEntry`, and `NET_MESSAGES` (`RACE_JOIN`, `RACE_LEAVE`, `RACE_CHECKPOINT`, `RACE_FINISH`, `EVENT_ANNOUNCEMENT`).
2. **Server (`@sky/server`):**
   - Build an `EventManager` timer attached to `OpenWorldRoom` (states: `idle` → `countdown` → `active` → `results`).
   - Validate checkpoint crossings **server-side** using swept segment-to-ring intersection between previous and current authoritative `aircraft` positions (prevents skipping rings at high speed).
   - Track per-pilot split times, finish times, and publish sorted leaderboard in room state.
3. **Client (`@sky/client`):**
   - Render glowing low-poly 3D checkpoint rings (highlight active next ring + subtle preview of the following ring).
   - Add 3D directional waypoint indicator for the next ring.
   - Add race HUD banner (countdown, `checkpoint N / M`, elapsed timer, Join/Leave button, end-of-race leaderboard modal) and system radio announcements.
4. **Tests:**
   - Unit test swept ring intersection & leaderboard sorting.
   - Integration test simulated race lifecycle in `OpenWorldRoom`.

### Future World Events (Post-MVP)
- Ocean SOS search & rescue beacons
- Urgent island-to-island cargo deliveries
- Island wildfire fighting (water drop runs)

---

## Phase 4 — Story Campaign & Persistence (Planned)

Goal: Accounts, persistent story progress, phased quests, and isolated instance missions.

1. **Database & Auth:**
   - PostgreSQL for user accounts, saved aircraft liveries/preferences, and quest state graphs.
   - Redis for fast race leaderboard caching & session presence.
   - Token auth in Colyseus `onAuth`.
2. **Story Phasing (First 3 Quests):**
   - Personal/party trigger zones, quest markers, and NPC radio dialogues rendered client-side inside `open_world`.
   - Quest completion validated on the server and persisted per account.
3. **Private Instance Rooms (`story_instance`):**
   - Temporary room transfers for scripted missions (e.g., storm crossing or airship escort) with seamless return to `open_world`.
4. **Production Deployment & Polish:**
   - Docker Compose (`server`, `postgres`, `redis`, `nginx`/`caddy` reverse proxy with WebSocket upgrades).
   - Replace placeholder low-poly aircraft/props with Blender `.glb` + Draco assets as needed.
   - Optional upgrade path to `colyseus@0.16` + `@colyseus/schema@3` (`StateView`) if room scale grows beyond 64 players.
