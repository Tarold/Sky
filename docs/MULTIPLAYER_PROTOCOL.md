# Multiplayer Protocol — Horizon Sky

Reference for the Colyseus server, schemas, messages, AOI strategy, anti-cheat checks, and client interpolation.

## Server Configuration

- **Framework:** Colyseus `0.15.x` + `@colyseus/ws-transport` `0.15.x` + `@colyseus/schema` `2.x`
- **HTTP:** Express with `cors()` and `GET /health` returning `{ status: 'ok', room: 'open_world', uptimeSec }`
- **Default port:** `2567` (`DEFAULT_SERVER_PORT`, override with `PORT` env var)
- **Client URL resolution (`MultiplayerClient.ts`):** `import.meta.env.VITE_SERVER_URL` if set, otherwise `${ws|wss}://${window.location.hostname}:2567` (supports localhost and LAN/Wi-Fi automatically).
- **Room names (`ROOM_NAMES`):**
  - `open_world` — active shared world (`maxClients = 64`)
  - `air_race` — reserved for Phase 3
  - `story_instance` — reserved for Phase 4

### Key Timing & Limits (`shared/src/constants.ts`)

| Constant | Value | Purpose |
| --- | --- | --- |
| `NET_SEND_RATE_HZ` | `20` | Client transform send rate (50 ms interval) |
| `SERVER_PATCH_RATE_MS` | `50` | Colyseus binary delta patch interval |
| `INTERPOLATION_DELAY_MS` | `100` | Client snapshot render delay |
| `MAX_EXTRAPOLATION_MS` | `250` | Max client extrapolation window |
| `AOI_RADIUS_METERS` | `6000` | Horizontal XZ Area of Interest radius |
| `AOI_SYNC_INTERVAL_MS` | `200` | Server interval checking AOI enter/leave transitions |
| `MAX_ALLOWED_SPEED_MS` | `175` | Anti-cheat linear velocity cap |
| `MAX_ALLOWED_ANGULAR_SPEED_RAD` | `12` | Anti-cheat angular velocity cap |
| `MIN_ALLOWED_ALTITUDE_M` / `MAX_ALLOWED_ALTITUDE_M` | `-15` / `12000` | Altitude bounds |
| `MAX_CHAT_LENGTH` | `160` | Radio message max length |
| `CHAT_RATE_LIMIT_MS` | `600` | Min interval between chat messages per client |
| `MAX_NICKNAME_LENGTH` | `18` | Callsign max length |

## Colyseus State Schemas (`server/src/schema/OpenWorldState.ts`)

### `PilotRosterSchema` (global `roster` map)
Always synced to all clients so the pilot list, distant radar blips, and distant friend indicators work world-wide:
- `sessionId: string`
- `nickname: string`
- `color: string` (`#rrggbb`)
- `isGrounded: boolean`
- `isCrashed: boolean`
- `nearestIsland: string`
- `coarseX: number`, `coarseZ: number` (updated when moving ≥ `40 m` or on teleport)

### `AircraftStateSchema` (`@filterChildren` `aircraft` map)
High-rate transform & control-surface state (all floats `float32`, `seq` `uint32`, `serverTime` `float64`):
- Position: `x, y, z` (always **world coordinates**)
- Orientation: `qx, qy, qz, qw` (unit quaternion)
- Velocities: `vx, vy, vz`, `avx, avy, avz`
- Controls: `throttle, aileron, elevator, rudder, flaps, propRpm`
- Flags: `isGrounded, isCrashed`
- Ordering/timing: `seq`, `serverTime`

## Hybrid AOI Strategy

Because `@colyseus/schema` v2 `@filterChildren` suppresses delta updates for out-of-range aircraft **without** emitting removal/re-add ops for already-cached `MapSchema` entries, `OpenWorldRoom` uses a hybrid approach:
1. `@filterChildren` prevents wasting bandwidth on out-of-range aircraft deltas.
2. `clientAoi: Map<string, Set<string>>` tracks exact per-viewer visibility every `200 ms`.
3. When a target enters range → server sends `AOI_ENTER` with a fresh transform snapshot.
4. When a target leaves range → server sends `AOI_LEAVE` with `{ sessionId }`, and client immediately disposes that remote mesh.
5. On initial `onJoin`: existing viewers are synced immediately via `syncAoiForAll(client.sessionId)`; the newly joined client populates its initial `inAoi` set from the Colyseus snapshot to avoid sending `AOI_ENTER` before `colyseus.js` registers message handlers.

## Messages (`NET_MESSAGES`)

| Message | Direction | Payload | Behavior |
| --- | --- | --- | --- |
| `state_update` | Client → Server | `ClientTransformPayload` | Validated/clamped by `AntiCheat.ts`; updates `aircraft` and coarse `roster` |
| `notify_reset` | Client → Server | none | Grants a `2500 ms` teleport allowance for runway/air-start reset |
| `join_friend` | Client → Server | `{ targetId: string }` | Computes formation/fly-in spawn via `computeJoinFriendSpawn`, updates requester state, grants teleport allowance, replies `spawn_at`, triggers `syncAoiForAll()`, broadcasts system radio message |
| `spawn_at` | Server → Client | `SpawnAtPayload` | Moves local physics body, resets Floating Origin cleanly, snaps camera, shows toast |
| `chat_send` | Client → Server | `{ text: string }` | Rate-limited (`600 ms`), sanitized, appended to 25-message history, broadcast as `chat_message` |
| `chat_message` | Server → Client | `RadioMessage` | `'global'` pilot transmission or `'system'` ATC/join/leave event |
| `update_profile` | Client → Server | `{ nickname?, color? }` | Sanitizes and updates `roster` entry live |
| `aoi_enter` | Server → Client | `AoiEnterPayload` | Spawns/refreshes remote aircraft mesh with latest world transform |
| `aoi_leave` | Server → Client | `AoiLeavePayload` | Despawns remote aircraft mesh (pilot stays in `roster`) |

## Anti-Cheat Validation (`server/src/validation/AntiCheat.ts`)

- Rejects non-object payloads, non-finite numbers (`NaN`/`Infinity`), and stale `seq <= prev.seq` (unless `allowTeleport`).
- Normalizes quaternions (resets zero-length quaternions to identity `{0,0,0,1}`).
- Clamps linear velocity (`<= 175 m/s`), angular velocity (`<= 12 rad/s`), altitude (`[-15, 12000]`), `throttle`/`flaps` (`[0, 1]`), control surfaces (`[-1, 1]`), `propRpm` (`[0, 4500]`).
- **Teleport guard:** when `!allowTeleport`, caps displacement to `max(85, dt * MAX_ALLOWED_SPEED_MS * 1.45)`. Consumes one-shot teleport allowance when a legitimate reset/join jumps `> 85 m`.
- Sanitizes nicknames (strips control chars, max 18, fallback `Pilot-XXXX`), colors (`/^#[0-9a-fA-F]{6}$/` or palette fallback), and chat text (strips control chars, max 160, rejects empty).

## Client Interpolation (`client/src/network/RemoteInterpolator.ts`)

- Bounded snapshot buffer (`MAX_BUFFER_SIZE = 12`).
- Smooth clock offset estimate: 5% EMA on `receivedAtMs - serverTimeMs` after first packet.
- **Teleport snap:** resets buffer if jump distance `> 150 m` so respawned aircraft don't streak across the map.
- **Interpolation** (`renderTime` inside buffer): cubic Hermite position using velocities (linear fallback if `dt <= 0.001` or `dt > 0.6`), shortest-path quaternion slerp (flips sign when `dot < 0`), linear interpolation on velocities/throttle/surfaces.
- **Extrapolation** (`renderTime` past newest): clamped at `250 ms`, linearly damped past `150 ms` (`effDt = 0.15 + (rawDt - 0.15) * 0.5`), integrating world-space angular velocity into a delta quaternion.

## Extending for Phase 3 & Phase 4

- **Phase 3 (World Events / Air Races):** Keep global event state/timers in a new schema field or child schema on `OpenWorldState` (or a dedicated `air_race` room). Reuse `server/src/validation/AntiCheat.ts` principles so checkpoint passes are always validated server-side from authoritative `aircraft` positions.
- **Phase 4 (Story Instances):** Transfer players between `open_world` and private `story_instance` rooms cleanly using `MultiplayerClient`, preserving `FloatingOrigin` reset + `spawn_at` handling.
- **Future Schema Upgrade Option:** Upgrading to `colyseus@0.16` + `@colyseus/schema@3` would allow replacing the manual `clientAoi` tracker with native `StateView` visibility sets.
