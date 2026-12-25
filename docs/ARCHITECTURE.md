# Architecture — Horizon Sky

## Monorepo Package Boundaries

| Package | Path | Role |
| --- | --- | --- |
| `@sky/shared` | `shared/src/` | Pure TypeScript types, physics/network constants, island definitions, and spatial helpers. Consumed directly by both Vite and Node/tsx. |
| `@sky/client` | `client/src/` | Browser game client: Three.js rendering, Rapier.js 6-DOF flight physics, audio, input, Colyseus client, interpolation, and React/Tailwind/Zustand HUD. |
| `@sky/server` | `server/src/` | Authoritative multiplayer coordinator: Express (`/health` + CORS), Colyseus `OpenWorldRoom`, `@colyseus/schema` v2 state, anti-cheat validation, and AOI sync. |

### Complete Source File Map

```text
shared/src/
├── index.ts                # Re-exports types, constants, spatial
├── types.ts                # Vec3, Quat, ControlInput, FlightTelemetry, AircraftSpec, IslandDefinition, network payloads
├── constants.ts            # Physics, WORLD_ISLANDS, HUB_ISLAND, ROOM_NAMES, NET_MESSAGES, AOI/anti-cheat bounds, livery colors
└── spatial.ts              # isWithinAoi, findNearestIslandName, computeHubSpawnSlot, computeJoinFriendSpawn

client/src/
├── App.tsx                 # Mounts FlightCanvas + HudOverlay
├── main.tsx                # React root
├── index.css               # Tailwind v4 entry
├── engine/
│   └── GameEngine.ts       # Main orchestrator: Three.js, Rapier 120 Hz loop, FloatingOrigin, audio, multiplayer, markerBridge
├── physics/
│   ├── Aerodynamics.ts     # Air density lapse, wind/turbulence, lift/drag/stall, ground effect, stability & damping
│   ├── FlyByWire.ts        # Toggleable input filtering, wing leveling, pitch-rate hold, coordinated rudder, AoA limiter
│   ├── FlightPhysicsWorld.ts # Rapier.js rigid body, terrain/runway colliders, 3-point raycast gear, water buoyancy, spawnAt
│   └── __tests__/aerodynamics.test.ts
├── world/
│   ├── FloatingOrigin.ts   # X/Z origin shifting at FLOATING_ORIGIN_THRESHOLD (2000 m)
│   ├── Ocean.ts            # 12 km grid-snapped GLSL wave ocean shader + CPU sampleOceanWaveHeight()
│   ├── SkyAndClouds.ts     # GLSL sky dome, sun disc/glow, 48 drifting low-poly cloud clusters
│   └── IslandBuilder.ts    # Deterministic heightfield, THREE.LOD island meshes, props, Rapier trimesh collider data
├── aircraft/
│   └── AircraftMesh.ts     # Stylized monoplane with live accent color, hinged control surfaces, prop/disc, nav lights, wingtip trails
├── camera/
│   └── FlightCamera.ts     # chase (speed FOV + mouse look), cockpit, orbit
├── input/
│   └── InputManager.ts     # Keyboard, mouse wheel, HTML5 Gamepad API, Enter-to-chat, input-focus safety
├── audio/
│   └── EngineAudio.ts      # Procedural Web Audio API prop hum + wind noise
├── network/
│   ├── MultiplayerClient.ts      # colyseus.js room lifecycle, reconnect backoff, AOI & roster bindings, 20 Hz state send
│   ├── RemoteAircraftManager.ts  # Remote AircraftMesh lifecycle, FloatingOrigin mapping, 3D-to-screen marker projection
│   ├── RemoteInterpolator.ts     # Snapshot buffer, clock-offset EMA, Hermite/slerp interpolation, damped extrapolation
│   ├── markerBridge.ts           # Lightweight pub/sub for 60 FPS friend markers without Zustand re-renders
│   └── __tests__/remoteInterpolator.test.ts
├── store/
│   ├── flightStore.ts      # Zustand store for ~25 Hz HUD telemetry, camera mode, audio mute, controls drawer, engine actions
│   └── multiplayerStore.ts # Zustand store for status, roster, chat messages, localStorage callsign/livery, toast, MP actions
└── ui/
    ├── FlightCanvas.tsx          # Hosts WebGL container and instantiates/disposes GameEngine
    ├── HudOverlay.tsx            # Layout shell mounting top bar, compass, alerts/toast, instruments, chat, radar, friend markers
    ├── ArtificialHorizon.tsx     # Pitch/roll attitude indicator
    ├── CompassBar.tsx            # Heading tape with island bearings
    ├── MiniRadar.tsx             # Heading-up radar showing islands and remote pilot diamond blips
    ├── FriendMarkersOverlay.tsx  # 60 FPS screen-space 3D friend tags + off-screen edge indicators
    ├── MultiplayerPanel.tsx      # Status pill (ONLINE · N / CONNECTING / OFFLINE), profile/livery editor, Join Friend list
    └── RadioChat.tsx             # Global + system radio message log and input box

server/src/
├── index.ts                # Re-exports ROOM_NAMES/SERVER_CONFIG/createGameServer; starts server when invoked directly
├── createServer.ts         # Express app (/health + CORS), HTTP server, Colyseus Server with WebSocketTransport
├── schema/OpenWorldState.ts # PilotRosterSchema, AircraftStateSchema, OpenWorldState (@filterChildren AOI)
├── rooms/OpenWorldRoom.ts  # Room handlers, anti-cheat gating, server-driven AOI sync, Join Friend, radio chat
├── validation/AntiCheat.ts # Input sanitization, quaternion norm, speed/alt/angular clamps, teleport guard
└── __tests__/openWorld.test.ts

scripts/
└── dev.mjs                 # Spawns @sky/server and @sky/client dev scripts and forwards SIGINT/SIGTERM
```

## Runtime Data Flow

### Simulation Loop (`GameEngine.ts`)
1. Clamps `frameDt` to `[0.001, 0.05] s` and accumulates into `FIXED_TIMESTEP` (`1 / 120 s`, max 8 steps/frame).
2. Calls `input.sample(frameDt)` (returns neutral stick/rudder/brakes while keeping throttle/flaps when an `<input>` or `<textarea>` has focus).
3. Steps `FlightPhysicsWorld` with 6-DOF aerodynamics, Fly-by-Wire, raycast landing gear, and water buoyancy.
4. Runs `floatingOrigin.checkAndShift(localPos)`; on shift, updates `physics`, `worldRoot`, local `aircraft.trailGroup`, `remoteAircraft` trails, and `flightCamera`.
5. Sends world-space transform (`floatingOrigin.toWorldPos`) to `MultiplayerClient.sendTransform(...)` (throttled to `20 Hz`).
6. Updates local aircraft visuals, camera, dynamic directional shadow frustum, sky/clouds, ocean shader (`uWorldOffset`), and island animations (e.g., lighthouse beam).
7. Updates `RemoteAircraftManager` (samples interpolators, converts world -> local positions, updates meshes, projects friend markers) and publishes markers via `markerBridge`.
8. Pushes telemetry to `flightStore` at ~25 Hz (`0.04 s` interval) and updates `EngineAudio`.

### Rendering & Coordinate Design
- **Sea level:** `Y = 0` always. `FloatingOrigin` only shifts `X` and `Z`.
- **Ocean shader:** `12,000 × 12,000 m` grid-snapped plane following the camera, passing `uWorldOffset` so waves stay anchored in world space and match `sampleOceanWaveHeight()`.
- **Trails:** Both local and remote `trailGroup` objects are children of `scene` (not `worldRoot`). When origin shifts by `(dx, dz)`, `shiftTrails(dx, dz)` subtracts `(dx, dz)` from trail vertices once.
- **Shadow frustum:** Directional sun light target tracks the player aircraft so shadows stay crisp regardless of world position.

### Key Tuned Aircraft Values (`DEFAULT_AIRCRAFT_SPEC`)
- Mass: `1100 kg`, wing area: `16.2 m²`, wingspan: `11.0 m`, max thrust: `6400 N`.
- Stall angle: `16°`, takeoff: `~30–34 m/s (60 kts)`, cruise: `~68 m/s (132 kts)`, max speed: `115 m/s`.
- Control authority: pitch `3400`, roll `3400`, yaw `1900`.
- Main gear at `z = +0.22` (`restLength = 0.94`), nose gear at `z = -2.05` (`restLength = 1.06`) — tuned so ground takeoff rotates cleanly with positive pitch authority.

### UI Performance Strategy
- **High-frequency 3D friend markers (60 FPS):** Delivered through `markerBridge.ts` directly to `FriendMarkersOverlay.tsx` using CSS `translate3d(...)`, bypassing Zustand/HudOverlay re-renders.
- **HUD flight instruments (~25 Hz):** Throttled updates into `flightStore`.
- **Multiplayer state (event-driven):** Roster, connection status, chat messages, and toasts live in `multiplayerStore`.

## Test Coverage

- **Client (`client/src/`):**
  - `physics/__tests__/aerodynamics.test.ts` (6 tests): air density lapse, lift/stall drag curve, ground effect, right-handed control torques, floating origin preservation, headless Rapier.js Hub runway takeoff to airborne climb.
  - `network/__tests__/remoteInterpolator.test.ts` (4 tests): midpoint interpolation, shortest-path quaternion slerp across antipodal signs, bounded velocity/angular extrapolation, teleport snap reset.
- **Server (`server/src/`):**
  - `__tests__/openWorld.test.ts` (6 tests): nickname/color/chat sanitization, non-finite & stale `seq` rejection, quaternion norm/speed/teleport clamping, `isWithinAoi` & `computeJoinFriendSpawn`, plus a live Colyseus + two `colyseus.js` client integration test covering sync, `AOI_LEAVE`/`AOI_ENTER`, `@filterChildren` suppression, `JOIN_FRIEND`, and radio chat rate limiting.
