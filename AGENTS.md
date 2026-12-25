# AGENTS.md — Horizon Sky

Quick-start guide and engineering rules for future AI coding sessions and contributors working in `/home/admin/Sky`.

## Project Overview

**Horizon Sky** is a browser-based 3D open-world multiplayer flight game with stylized low-poly visuals, custom 6-DOF aerodynamics powered by Rapier.js (WASM), Three.js rendering, React + Tailwind CSS + Zustand HUD, and a Node.js + Colyseus multiplayer server.

- **Current Status:** Phase 1 (Core Flight, commit `9ea5f6c`) and Phase 2 (Open-World Multiplayer, commit `b39ccb7`) are complete and verified.
- **Next Phase:** Phase 3 — First World Event (Air Races & Event Manager). See [docs/ROADMAP.md](docs/ROADMAP.md).

## Monorepo Map

```text
/home/admin/Sky
├── shared/src/         # @sky/shared — types, constants, spatial helpers (used by client & server)
├── client/src/         # @sky/client — Vite + React + Three.js + Rapier.js + colyseus.js
├── server/src/         # @sky/server — Node.js + Express + Colyseus 0.15 (@colyseus/schema v2)
├── scripts/dev.mjs     # Zero-dep launcher running @sky/server + @sky/client together
└── docs/               # Architecture, multiplayer protocol, and roadmap docs
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the complete file-by-file breakdown.

## Essential Commands

Run from `/home/admin/Sky`:

```bash
npm run dev          # Starts both Colyseus server (2567) and Vite client (5173)
npm run dev:server   # Starts only @sky/server (tsx watch src/index.ts)
npm run dev:client   # Starts only @sky/client (vite)
npm run typecheck    # Runs tsc --noEmit across @sky/shared, @sky/client, @sky/server
npm run test         # Runs Vitest in @sky/client and @sky/server
npm run build        # Runs workspace builds (Vite prod bundle + TS checks)
```

## Critical Environment & Library Gotchas

1. **Package manager (`npm` workspaces, not `pnpm`)**
   - `pnpm` and `corepack` are **not installed** in the local environment.
   - Keep `"@sky/shared": "*"` so the repo remains compatible with both `npm` workspaces and `pnpm-workspace.yaml`.
   - `npm install` requires network access outside restricted sandboxes.

2. **Rapier.js + Vite (`@dimforge/rapier3d-compat`)**
   - Always use `@dimforge/rapier3d-compat` (base64 inlined WASM initialized via `await RAPIER.init()`).
   - Keep `optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] }` in `client/vite.config.ts`.
   - This avoids Vite WASM plugin / top-level-await issues and runs identically in dev, prod builds, and Vitest Node tests.

3. **Colyseus 0.15 + Node 22 ESM (`tsx`)**
   - `server/package.json` uses `"type": "module"`, while `colyseus@0.15` is CommonJS.
   - **Never** write `import { Room } from 'colyseus'` or `import { Server } from 'colyseus'` — it passes Vitest/Vite bundling but **crashes under Node 22 `tsx`**.
   - Always default-import:
     ```ts
     import colyseus, { type Client } from 'colyseus';
     const { Room } = colyseus; // or const { Server } = colyseus;
     ```

4. **`@colyseus/schema` v2 Decorators & AOI Filtering**
   - `server/tsconfig.json` requires `"experimentalDecorators": true` and `"useDefineForClassFields": false`.
   - `@filterChildren` on `OpenWorldState.aircraft` suppresses **delta patches** for out-of-range aircraft, **but does not emit removal/re-add ops** when an existing `MapSchema` entry crosses the AOI boundary.
   - Therefore, `OpenWorldRoom` pairs `@filterChildren` with an explicit server-side per-client AOI set (`clientAoi`) emitting `NET_MESSAGES.AOI_ENTER` and `NET_MESSAGES.AOI_LEAVE` every `AOI_SYNC_INTERVAL_MS` (`200 ms`).
   - Do **not** send `AOI_ENTER` to a newly joining client synchronously inside `onJoin()` — its `colyseus.js` `onMessage` handlers are not registered yet. Existing viewers are notified immediately; the new client initializes in-range aircraft from the initial Colyseus state snapshot.

5. **React 18 StrictMode Double-Mount Safety**
   - Both `GameEngine` and `MultiplayerClient` track a `disposed` flag across async `RAPIER.init()` and `joinOrCreate()` promises and clean up rooms, listeners, RAF loops, and WebGL resources on unmount. Preserve this pattern when adding async subsystems.

6. **Floating Origin & Coordinate Spaces**
   - `FloatingOrigin` shifts local `X` and `Z` when `|x| >= 2000` or `|z| >= 2000` (`FLOATING_ORIGIN_THRESHOLD = 2000`). **`Y` is never shifted** (`Y = 0` is always sea level).
   - **Network traffic always uses world coordinates** (`floatingOrigin.toWorldPos(...)` on send; `floatingOrigin.toLocalPos(...)` when rendering remote aircraft).
   - Both local and remote `AircraftMesh.trailGroup` are attached directly to `scene` (not `worldRoot`), because `shiftTrails(dx, dz)` manually shifts trail vertices — parenting them under `worldRoot` would double-shift them.
   - After modifying Rapier rigid body positions directly (collider add, origin shift, reset, `spawnAt`), always call `this.world.propagateModifiedBodyPositionsToColliders()`.

## Physics & World Coordinate Conventions

- **Right-handed Y-up:** Local aircraft forward = `-Z`, right = `+X`, up = `+Y`.
- **Control torques:** Pitch up = `+X`, Roll right = `-Z`, Yaw right = `-Y`.
- **AoA & sideslip:** `aoa = atan2(-vLocal.y, max(0.1, -vLocal.z))`, `sideslip = atan2(vLocal.x, max(0.1, -vLocal.z))`.
- **Terrain trimesh winding:** Grid triangles `(a, c, b)` and `(b, c, d)` (where `b = ix + 1`, `c = iz + 1`) produce strictly upward (`+Y`) normals.
- **Heading convention:** `0°` = North (`-Z`), `90°` = East (`+X`).

## Verification Checklist Before Finishing Changes

1. `npm run typecheck` — 0 errors across `@sky/shared`, `@sky/client`, `@sky/server`.
2. `npm run test` — all client (`aerodynamics`, `remoteInterpolator`) and server (`openWorld`) tests pass.
3. `npm run build` — production Vite build and workspace TS checks succeed.
4. For server startup or multiplayer changes, also test running `npm run dev` (or `npm --workspace=@sky/server run start`) so Node 22 native ESM issues are caught outside Vitest.

## Documentation Index

- [README.md](README.md) — Setup, LAN/Wi-Fi play, scripts, and controls.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Detailed client/server/shared architecture and file map.
- [docs/MULTIPLAYER_PROTOCOL.md](docs/MULTIPLAYER_PROTOCOL.md) — Colyseus schemas, messages, AOI, anti-cheat, and interpolation.
- [docs/ROADMAP.md](docs/ROADMAP.md) — Completed milestones and Phase 3 / Phase 4 implementation guides.
