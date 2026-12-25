import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client as ColyseusClient, type Room } from 'colyseus.js';
import {
  BUILTIN_AIRCRAFT_DESIGNS,
  DEFAULT_AIRCRAFT_DESIGN,
  MAX_AIRCRAFT_ID_LENGTH,
  MAX_ALLOWED_SPEED_MS,
  NET_MESSAGES,
  ROOM_NAMES,
  ZANBANI_CONFIG,
  computeJoinFriendSpawn,
  isWithinAoi,
  type AoiEnterPayload,
  type AoiLeavePayload,
  type MothershipSlotAssignedPayload,
  type RadioMessage,
  type SpawnAtPayload,
} from '@sky/shared';
import {
  sanitizeAircraftId,
  sanitizeChatText,
  sanitizeColor,
  sanitizeNickname,
  validateTransformUpdate,
} from '../validation/AntiCheat';
import { createGameServer } from '../createServer';

describe('AntiCheat & Sanitization', () => {
  it('sanitizes nicknames, colors, and chat text', () => {
    expect(sanitizeNickname('  Maverick\u0000  ', 'abcd1234')).toBe('Maverick');
    expect(sanitizeNickname('   ', 'abcd1234')).toBe('Pilot-ABCD');
    expect(sanitizeNickname('A'.repeat(40), 'abcd1234')).toHaveLength(18);

    expect(sanitizeColor('#38BDF8', 0)).toBe('#38bdf8');
    expect(sanitizeColor('not-a-color', 1)).toBe('#38bdf8');

    expect(sanitizeChatText('  Hello sky!\u0007 ')).toBe('Hello sky!');
    expect(sanitizeChatText('   ')).toBeNull();

    expect(sanitizeAircraftId('sky-viper')).toBe('sky-viper');
    expect(sanitizeAircraftId('  my_plane!@#$  ')).toBe('my_plane');
    expect(sanitizeAircraftId('   ')).toBe(DEFAULT_AIRCRAFT_DESIGN.id);
    expect(sanitizeAircraftId(123)).toBe(DEFAULT_AIRCRAFT_DESIGN.id);
    expect(sanitizeAircraftId('a'.repeat(80))).toHaveLength(MAX_AIRCRAFT_ID_LENGTH);
  });

  it('rejects non-finite payloads and stale seq numbers', () => {
    const base = {
      x: 0,
      y: 100,
      z: 0,
      qx: 0,
      qy: 0,
      qz: 0,
      qw: 1,
      vx: 0,
      vy: 0,
      vz: -60,
      avx: 0,
      avy: 0,
      avz: 0,
      throttle: 0.7,
      aileron: 0,
      elevator: 0,
      rudder: 0,
      flaps: 0,
      propRpm: 2000,
      isGrounded: false,
      isCrashed: false,
      seq: 10,
      clientTime: 1000,
    };

    expect(validateTransformUpdate(null, { ...base, x: Number.NaN }, 1000, false).ok).toBe(false);

    const stale = validateTransformUpdate(
      { x: 0, y: 100, z: 0, seq: 10, serverTime: 1000 },
      base,
      1100,
      false
    );
    expect(stale.ok).toBe(false);
  });

  it('normalizes quaternions, clamps speeds, and guards teleports', () => {
    const result = validateTransformUpdate(
      { x: 0, y: 100, z: 0, seq: 1, serverTime: 1000 },
      {
        x: 5000,
        y: 100,
        z: 0,
        qx: 0,
        qy: 0,
        qz: 0,
        qw: 2,
        vx: 400,
        vy: 0,
        vz: 0,
        avx: 0,
        avy: 0,
        avz: 0,
        throttle: 2,
        aileron: -5,
        elevator: 0,
        rudder: 0,
        flaps: 0,
        propRpm: 9999,
        isGrounded: false,
        isCrashed: false,
        seq: 2,
        clientTime: 1050,
      },
      1050,
      false
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clamped).toBe(true);
    expect(result.data.x).toBeLessThan(200);
    expect(result.data.qw).toBeCloseTo(1, 5);
    expect(result.data.vx).toBeCloseTo(MAX_ALLOWED_SPEED_MS, 4);
    expect(result.data.throttle).toBe(1);
    expect(result.data.aileron).toBe(-1);
    expect(result.data.propRpm).toBe(4500);

    const teleportAllowed = validateTransformUpdate(
      { x: 0, y: 100, z: 0, seq: 2, serverTime: 1050 },
      {
        x: 9000,
        y: 200,
        z: 0,
        qx: 0,
        qy: 0,
        qz: 0,
        qw: 1,
        vx: 0,
        vy: 0,
        vz: -60,
        avx: 0,
        avy: 0,
        avz: 0,
        throttle: 0.7,
        aileron: 0,
        elevator: 0,
        rudder: 0,
        flaps: 0,
        propRpm: 2000,
        isGrounded: false,
        isCrashed: false,
        seq: 3,
        clientTime: 1100,
      },
      1100,
      true
    );
    expect(teleportAllowed.ok).toBe(true);
    if (!teleportAllowed.ok) return;
    expect(teleportAllowed.usedTeleport).toBe(true);
    expect(teleportAllowed.data.x).toBe(9000);
  });
});

describe('Spatial helpers', () => {
  it('evaluates horizontal AOI distance', () => {
    expect(isWithinAoi({ x: 0, y: 0, z: 0 }, { x: 5999, y: 500, z: 0 }, 6000)).toBe(true);
    expect(isWithinAoi({ x: 0, y: 0, z: 0 }, { x: 6001, y: 0, z: 0 }, 6000)).toBe(false);
  });

  it('computes airborne formation and grounded approach spawns', () => {
    const airSpawn = computeJoinFriendSpawn(
      { x: 100, y: 200, z: -300 },
      { x: 0, y: 0, z: 0, w: 1 },
      { x: 0, y: 0, z: -65 },
      false,
      'Maverick'
    );
    expect(airSpawn.position.x).toBeCloseTo(135, 3);
    expect(airSpawn.position.y).toBeCloseTo(208, 3);
    expect(airSpawn.position.z).toBeCloseTo(-255, 3);
    expect(airSpawn.linearVelocity.z).toBeCloseTo(-65, 3);

    const groundSpawn = computeJoinFriendSpawn(
      { x: 0, y: 14, z: 180 },
      { x: 0, y: 0, z: 0, w: 1 },
      { x: 0, y: 0, z: 0 },
      true,
      'Goose'
    );
    expect(groundSpawn.position.y).toBeGreaterThanOrEqual(129);
    expect(groundSpawn.position.z).toBeCloseTo(500, 3);
    expect(groundSpawn.linearVelocity.z).toBeCloseTo(-60, 3);
  });
});

describe('OpenWorldRoom live integration', () => {
  let port = 0;
  let gameServer: ReturnType<typeof createGameServer>['gameServer'];
  let roomA: Room | null = null;
  let roomB: Room | null = null;

  beforeAll(async () => {
    const created = createGameServer();
    gameServer = created.gameServer;
    await gameServer.listen(0);
    const addr = created.httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
    port = addr.port;
  });

  afterAll(async () => {
    await roomA?.leave();
    await roomB?.leave();
    await gameServer.gracefullyShutdown(false);
  });

  function waitMs(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function makePayload(x: number, y: number, z: number, seq: number) {
    return {
      x,
      y,
      z,
      qx: 0,
      qy: 0,
      qz: 0,
      qw: 1,
      vx: 0,
      vy: 0,
      vz: -60,
      avx: 0,
      avy: 0,
      avz: 0,
      throttle: 0.72,
      aileron: 0,
      elevator: 0,
      rudder: 0,
      flaps: 0,
      propRpm: 2100,
      isGrounded: false,
      isCrashed: false,
      seq,
      clientTime: Date.now(),
    };
  }

  it('syncs pilots, enforces AOI culling, supports join-friend, and broadcasts radio chat', async () => {
    const clientA = new ColyseusClient(`ws://127.0.0.1:${port}`);
    const clientB = new ColyseusClient(`ws://127.0.0.1:${port}`);

    roomA = await clientA.joinOrCreate(ROOM_NAMES.OPEN_WORLD, {
      nickname: 'Alpha',
      color: '#38bdf8',
    });
    roomB = await clientB.joinOrCreate(ROOM_NAMES.OPEN_WORLD, {
      nickname: 'Bravo',
      color: '#22c55e',
    });

    const messagesA: RadioMessage[] = [];
    const aoiEntersA: AoiEnterPayload[] = [];
    const aoiLeavesA: AoiLeavePayload[] = [];
    roomA.onMessage(NET_MESSAGES.CHAT_MESSAGE, (msg: RadioMessage) => messagesA.push(msg));
    roomA.onMessage(NET_MESSAGES.AOI_ENTER, (p: AoiEnterPayload) => aoiEntersA.push(p));
    roomA.onMessage(NET_MESSAGES.AOI_LEAVE, (p: AoiLeavePayload) => aoiLeavesA.push(p));

    roomB.onMessage(NET_MESSAGES.CHAT_MESSAGE, () => {});
    roomB.onMessage(NET_MESSAGES.AOI_ENTER, () => {});
    roomB.onMessage(NET_MESSAGES.AOI_LEAVE, () => {});

    let spawnForB: SpawnAtPayload | null = null;
    roomB.onMessage(NET_MESSAGES.SPAWN_AT, (p: SpawnAtPayload) => {
      spawnForB = p;
    });

    await waitMs(250);

    // Both pilots appear in roster & aircraft initially
    expect(roomA.state.roster.size).toBe(2);
    expect(roomA.state.aircraft.has(roomB.sessionId)).toBe(true);
    expect(aoiEntersA.some((e) => e.sessionId === roomB!.sessionId)).toBe(true);

    // Move A airborne at (0, 220, 0)
    roomA.send(NET_MESSAGES.NOTIFY_RESET);
    await waitMs(40);
    roomA.send(NET_MESSAGES.STATE_UPDATE, makePayload(0, 220, 0, 1));
    await waitMs(180);

    // AOI cull: move B far outside 6000m radius
    aoiEntersA.length = 0;
    roomB.send(NET_MESSAGES.NOTIFY_RESET);
    await waitMs(40);
    roomB.send(NET_MESSAGES.STATE_UPDATE, makePayload(9000, 220, 0, 1));
    await waitMs(350);

    // Server emits AOI_LEAVE, suppresses delta updates to A, and keeps B in roster
    expect(roomA.state.roster.has(roomB.sessionId)).toBe(true);
    expect(aoiLeavesA.some((e) => e.sessionId === roomB!.sessionId)).toBe(true);
    expect(roomA.state.aircraft.get(roomB.sessionId)?.x).not.toBeCloseTo(9000, 0);

    // Move B back inside AOI -> AOI_ENTER emitted with fresh coords + delta resumes
    roomB.send(NET_MESSAGES.NOTIFY_RESET);
    await waitMs(40);
    roomB.send(NET_MESSAGES.STATE_UPDATE, makePayload(500, 220, 0, 2));
    await waitMs(350);

    const reEnter = aoiEntersA.find((e) => e.sessionId === roomB!.sessionId);
    expect(reEnter).toBeDefined();
    expect(reEnter!.x).toBeCloseTo(500, 0);

    roomB.send(NET_MESSAGES.STATE_UPDATE, makePayload(505, 220, -10, 3));
    await waitMs(200);
    expect(roomA.state.aircraft.get(roomB.sessionId)?.seq).toBe(3);
    expect(roomA.state.aircraft.get(roomB.sessionId)?.x).toBeCloseTo(505, 0);

    // Join friend
    roomB.send(NET_MESSAGES.JOIN_FRIEND, { targetId: roomA.sessionId });
    await waitMs(200);
    expect(spawnForB).not.toBeNull();
    expect((spawnForB as unknown as SpawnAtPayload).reason).toBe('join_friend');
    expect((spawnForB as unknown as SpawnAtPayload).position.y).toBeCloseTo(228, 0);

    // Radio chat + rate limit
    roomB.send(NET_MESSAGES.CHAT_SEND, { text: 'On your wing!' });
    roomB.send(NET_MESSAGES.CHAT_SEND, { text: 'Should be rate-limited' });
    await waitMs(200);

    const playerMsgs = messagesA.filter((m) => m.channel === 'global');
    expect(playerMsgs).toHaveLength(1);
    expect(playerMsgs[0].text).toBe('On your wing!');
    expect(playerMsgs[0].senderName).toBe('Bravo');

    // Compact aircraftId sync via UPDATE_PROFILE
    const jetId = BUILTIN_AIRCRAFT_DESIGNS[1].id;
    roomB.send(NET_MESSAGES.UPDATE_PROFILE, { aircraftId: jetId });
    await waitMs(200);
    expect(roomA.state.roster.get(roomB.sessionId)?.aircraftId).toBe(jetId);

    // Mothership docking, worldTimeSec progression, unique slot assignment, undock & join_friend approach
    const initialWorldTime = (roomA.state as unknown as { worldTimeSec: number }).worldTimeSec;
    expect(typeof initialWorldTime).toBe('number');

    let slotA: number | null = null;
    let slotB: number | null = null;
    roomA.onMessage(NET_MESSAGES.MOTHERSHIP_SLOT_ASSIGNED, (p: MothershipSlotAssignedPayload) => {
      slotA = p.slot;
    });
    roomB.onMessage(NET_MESSAGES.MOTHERSHIP_SLOT_ASSIGNED, (p: MothershipSlotAssignedPayload) => {
      slotB = p.slot;
    });

    await waitMs(260);
    const laterWorldTime = (roomA.state as unknown as { worldTimeSec: number }).worldTimeSec;
    expect(laterWorldTime).toBeGreaterThan(initialWorldTime);

    roomA.send(NET_MESSAGES.MOTHERSHIP_DOCK, {});
    await waitMs(180);
    roomB.send(NET_MESSAGES.MOTHERSHIP_DOCK, {});
    await waitMs(180);

    expect(slotA).toBe(0);
    expect(slotB).toBe(1);
    expect(roomA.state.roster.get(roomA.sessionId)?.dockedSlot).toBe(0);
    expect(roomA.state.roster.get(roomB.sessionId)?.dockedSlot).toBe(1);
    expect(roomA.state.roster.get(roomA.sessionId)?.nearestIsland).toBe(ZANBANI_CONFIG.name);
    expect(
      messagesA.some((m) => m.channel === 'system' && m.text.includes('docked aboard Zanbani Hub'))
    ).toBe(true);

    // Undock B and join docked pilot A -> spawns on Zanbani approach!
    roomB.send(NET_MESSAGES.MOTHERSHIP_UNDOCK);
    await waitMs(180);
    expect(roomA.state.roster.get(roomB.sessionId)?.dockedSlot).toBe(-1);

    spawnForB = null;
    roomB.send(NET_MESSAGES.JOIN_FRIEND, { targetId: roomA.sessionId });
    await waitMs(200);
    expect(spawnForB).not.toBeNull();
    expect((spawnForB as unknown as SpawnAtPayload).reason).toBe('mothership_approach');
  });
});
