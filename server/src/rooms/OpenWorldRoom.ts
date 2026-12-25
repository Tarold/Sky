import { randomUUID } from 'node:crypto';
import colyseus, { type Client } from 'colyseus';
const { Room } = colyseus;
import {
  AOI_RADIUS_METERS,
  AOI_SYNC_INTERVAL_MS,
  CHAT_RATE_LIMIT_MS,
  NET_MESSAGES,
  SERVER_PATCH_RATE_MS,
  ZANBANI_CONFIG,
  aircraftDesignToSpec,
  computeGearRestHeight,
  computeHangarSlotWorldTransform,
  computeHubSpawnSlot,
  computeJoinFriendSpawn,
  computeMothershipApproachSpawn,
  findNearestIslandName,
  getAircraftById,
  isWithinAoi,
  sampleMothershipPose,
  type AoiEnterPayload,
  type MothershipDockPayload,
  type RadioMessage,
} from '@sky/shared';
import {
  AircraftStateSchema,
  OpenWorldState,
  PilotRosterSchema,
} from '../schema/OpenWorldState';
import {
  sanitizeAircraftId,
  sanitizeChatText,
  sanitizeColor,
  sanitizeNickname,
  validateTransformUpdate,
} from '../validation/AntiCheat';

const MAX_RECENT_MESSAGES = 25;
const TELEPORT_ALLOWANCE_MS = 2500;
const COARSE_UPDATE_THRESHOLD_M = 40;

interface JoinOptions {
  nickname?: string;
  color?: string;
  aircraftId?: string;
}

export class OpenWorldRoom extends Room<OpenWorldState> {
  public maxClients = 64;

  private readonly teleportAllowance = new Map<string, number>();
  private readonly lastChatTime = new Map<string, number>();
  private readonly clientAoi = new Map<string, Set<string>>();
  private readonly recentMessages: RadioMessage[] = [];
  private readonly roomStartMs = Date.now();
  private joinCounter = 0;

  private getWorldTimeSec(): number {
    return (Date.now() - this.roomStartMs) / 1000;
  }

  private pickFreeHangarSlot(requesterId: string, preferredSlot?: number): number {
    const occupied = new Set<number>();
    for (const [id, r] of this.state.roster.entries()) {
      if (id === requesterId) continue;
      if (r.dockedSlot >= 0) occupied.add(r.dockedSlot);
    }
    if (
      typeof preferredSlot === 'number' &&
      Number.isInteger(preferredSlot) &&
      preferredSlot >= 0 &&
      preferredSlot < ZANBANI_CONFIG.slotCount &&
      !occupied.has(preferredSlot)
    ) {
      return preferredSlot;
    }
    for (let i = 0; i < ZANBANI_CONFIG.slotCount; i++) {
      if (!occupied.has(i)) return i;
    }
    return this.joinCounter % ZANBANI_CONFIG.slotCount;
  }

  public onCreate(): void {
    this.setState(new OpenWorldState());
    this.setPatchRate(SERVER_PATCH_RATE_MS);
    this.clock.setInterval(() => {
      this.state.worldTimeSec = this.getWorldTimeSec();
      this.syncAoiForAll();
    }, AOI_SYNC_INTERVAL_MS);

    this.onMessage(NET_MESSAGES.STATE_UPDATE, (client, payload: unknown) => {
      const aircraft = this.state.aircraft.get(client.sessionId);
      const roster = this.state.roster.get(client.sessionId);
      if (!aircraft || !roster) return;

      const nowMs = Date.now();
      const allowedUntil = this.teleportAllowance.get(client.sessionId) ?? 0;
      const allowTeleport = nowMs <= allowedUntil;

      const result = validateTransformUpdate(
        {
          x: aircraft.x,
          y: aircraft.y,
          z: aircraft.z,
          seq: aircraft.seq,
          serverTime: aircraft.serverTime,
        },
        payload,
        nowMs,
        allowTeleport
      );
      if (!result.ok) return;

      const d = result.data;
      if (result.usedTeleport) {
        this.teleportAllowance.delete(client.sessionId);
      }

      aircraft.x = d.x;
      aircraft.y = d.y;
      aircraft.z = d.z;
      aircraft.qx = d.qx;
      aircraft.qy = d.qy;
      aircraft.qz = d.qz;
      aircraft.qw = d.qw;
      aircraft.vx = d.vx;
      aircraft.vy = d.vy;
      aircraft.vz = d.vz;
      aircraft.avx = d.avx;
      aircraft.avy = d.avy;
      aircraft.avz = d.avz;
      aircraft.throttle = d.throttle;
      aircraft.aileron = d.aileron;
      aircraft.elevator = d.elevator;
      aircraft.rudder = d.rudder;
      aircraft.flaps = d.flaps;
      aircraft.propRpm = d.propRpm;
      aircraft.isGrounded = d.isGrounded;
      aircraft.isCrashed = d.isCrashed;
      aircraft.seq = d.seq;
      aircraft.serverTime = nowMs;

      roster.isGrounded = d.isGrounded;
      roster.isCrashed = d.isCrashed;

      const movedCoarse = Math.hypot(d.x - roster.coarseX, d.z - roster.coarseZ);
      if (movedCoarse >= COARSE_UPDATE_THRESHOLD_M || result.usedTeleport) {
        roster.coarseX = Math.round(d.x);
        roster.coarseZ = Math.round(d.z);
        roster.nearestIsland =
          roster.dockedSlot >= 0
            ? ZANBANI_CONFIG.name
            : findNearestIslandName({ x: d.x, y: d.y, z: d.z });
      }
    });

    this.onMessage(NET_MESSAGES.NOTIFY_RESET, (client) => {
      const roster = this.state.roster.get(client.sessionId);
      if (roster) {
        roster.dockedSlot = -1;
      }
      this.teleportAllowance.set(client.sessionId, Date.now() + TELEPORT_ALLOWANCE_MS);
    });

    this.onMessage(
      NET_MESSAGES.MOTHERSHIP_DOCK,
      (client, payload?: MothershipDockPayload) => {
        const aircraft = this.state.aircraft.get(client.sessionId);
        const roster = this.state.roster.get(client.sessionId);
        if (!aircraft || !roster) return;

        const nowMs = Date.now();
        const worldTimeSec = this.getWorldTimeSec();
        this.state.worldTimeSec = worldTimeSec;

        const wasAlreadyDocked = roster.dockedSlot >= 0;
        const slot = this.pickFreeHangarSlot(client.sessionId, payload?.preferredSlot);
        const pose = sampleMothershipPose(worldTimeSec);
        const gearRestHeight = computeGearRestHeight(
          aircraftDesignToSpec(getAircraftById(roster.aircraftId))
        );
        const parked = computeHangarSlotWorldTransform(slot, pose, gearRestHeight);

        roster.dockedSlot = slot;
        roster.isGrounded = true;
        roster.isCrashed = false;
        roster.nearestIsland = ZANBANI_CONFIG.name;
        roster.coarseX = Math.round(parked.position.x);
        roster.coarseZ = Math.round(parked.position.z);

        aircraft.x = parked.position.x;
        aircraft.y = parked.position.y;
        aircraft.z = parked.position.z;
        aircraft.qx = parked.quaternion.x;
        aircraft.qy = parked.quaternion.y;
        aircraft.qz = parked.quaternion.z;
        aircraft.qw = parked.quaternion.w;
        aircraft.vx = parked.linearVelocity.x;
        aircraft.vy = parked.linearVelocity.y;
        aircraft.vz = parked.linearVelocity.z;
        aircraft.avx = 0;
        aircraft.avy = 0;
        aircraft.avz = 0;
        aircraft.throttle = 0;
        aircraft.isGrounded = true;
        aircraft.isCrashed = false;
        aircraft.serverTime = nowMs;

        this.teleportAllowance.set(client.sessionId, nowMs + TELEPORT_ALLOWANCE_MS);
        client.send(NET_MESSAGES.MOTHERSHIP_SLOT_ASSIGNED, { slot });
        this.syncAoiForAll();

        if (!wasAlreadyDocked) {
          this.broadcastSystemMessage(
            `${roster.nickname} docked aboard ${ZANBANI_CONFIG.name} (Bay ${slot + 1})`
          );
        }
      }
    );

    this.onMessage(NET_MESSAGES.MOTHERSHIP_UNDOCK, (client) => {
      const roster = this.state.roster.get(client.sessionId);
      if (!roster) return;
      if (roster.dockedSlot >= 0) {
        roster.dockedSlot = -1;
        this.teleportAllowance.set(client.sessionId, Date.now() + TELEPORT_ALLOWANCE_MS);
        this.broadcastSystemMessage(
          `${roster.nickname} launched from ${ZANBANI_CONFIG.name}`
        );
      }
    });

    this.onMessage(NET_MESSAGES.JOIN_FRIEND, (client, payload: { targetId?: string }) => {
      const targetId = typeof payload?.targetId === 'string' ? payload.targetId : '';
      if (!targetId || targetId === client.sessionId) return;

      const targetAircraft = this.state.aircraft.get(targetId);
      const targetRoster = this.state.roster.get(targetId);
      const requesterAircraft = this.state.aircraft.get(client.sessionId);
      const requesterRoster = this.state.roster.get(client.sessionId);
      if (!targetAircraft || !targetRoster || !requesterAircraft || !requesterRoster) return;

      const nowMs = Date.now();
      const targetIsDocked = targetRoster.dockedSlot >= 0;
      const spawn = targetIsDocked
        ? computeMothershipApproachSpawn(
            sampleMothershipPose(this.getWorldTimeSec()),
            targetRoster.nickname
          )
        : computeJoinFriendSpawn(
            { x: targetAircraft.x, y: targetAircraft.y, z: targetAircraft.z },
            {
              x: targetAircraft.qx,
              y: targetAircraft.qy,
              z: targetAircraft.qz,
              w: targetAircraft.qw,
            },
            { x: targetAircraft.vx, y: targetAircraft.vy, z: targetAircraft.vz },
            targetAircraft.isGrounded,
            targetRoster.nickname
          );

      requesterAircraft.x = spawn.position.x;
      requesterAircraft.y = spawn.position.y;
      requesterAircraft.z = spawn.position.z;
      requesterAircraft.qx = spawn.quaternion.x;
      requesterAircraft.qy = spawn.quaternion.y;
      requesterAircraft.qz = spawn.quaternion.z;
      requesterAircraft.qw = spawn.quaternion.w;
      requesterAircraft.vx = spawn.linearVelocity.x;
      requesterAircraft.vy = spawn.linearVelocity.y;
      requesterAircraft.vz = spawn.linearVelocity.z;
      requesterAircraft.avx = 0;
      requesterAircraft.avy = 0;
      requesterAircraft.avz = 0;
      requesterAircraft.throttle = spawn.throttle;
      requesterAircraft.isGrounded = false;
      requesterAircraft.isCrashed = false;
      requesterAircraft.serverTime = nowMs;

      requesterRoster.dockedSlot = -1;
      requesterRoster.isGrounded = false;
      requesterRoster.isCrashed = false;
      requesterRoster.coarseX = Math.round(spawn.position.x);
      requesterRoster.coarseZ = Math.round(spawn.position.z);
      requesterRoster.nearestIsland = targetIsDocked
        ? ZANBANI_CONFIG.name
        : findNearestIslandName(spawn.position);

      this.teleportAllowance.set(client.sessionId, nowMs + TELEPORT_ALLOWANCE_MS);
      client.send(NET_MESSAGES.SPAWN_AT, spawn);
      this.syncAoiForAll();

      this.broadcastSystemMessage(
        targetIsDocked
          ? `${requesterRoster.nickname} is approaching ${ZANBANI_CONFIG.name} to join ${targetRoster.nickname}`
          : `${requesterRoster.nickname} joined ${targetRoster.nickname} in formation`
      );
    });

    this.onMessage(NET_MESSAGES.CHAT_SEND, (client, payload: { text?: unknown }) => {
      const roster = this.state.roster.get(client.sessionId);
      if (!roster) return;

      const nowMs = Date.now();
      const prevTime = this.lastChatTime.get(client.sessionId) ?? 0;
      if (nowMs - prevTime < CHAT_RATE_LIMIT_MS) return;

      const text = sanitizeChatText(payload?.text);
      if (!text) return;

      this.lastChatTime.set(client.sessionId, nowMs);
      const message: RadioMessage = {
        id: randomUUID(),
        senderId: client.sessionId,
        senderName: roster.nickname,
        senderColor: roster.color,
        channel: 'global',
        text,
        timestamp: nowMs,
      };
      this.pushAndBroadcastMessage(message);
    });

    this.onMessage(
      NET_MESSAGES.UPDATE_PROFILE,
      (client, payload: { nickname?: unknown; color?: unknown; aircraftId?: unknown }) => {
        const roster = this.state.roster.get(client.sessionId);
        if (!roster) return;
        if (payload?.nickname !== undefined) {
          roster.nickname = sanitizeNickname(payload.nickname, client.sessionId);
        }
        if (payload?.color !== undefined) {
          roster.color = sanitizeColor(payload.color, this.joinCounter);
        }
        if (payload?.aircraftId !== undefined) {
          roster.aircraftId = sanitizeAircraftId(payload.aircraftId);
        }
      }
    );
  }

  public onJoin(client: Client, options?: JoinOptions): void {
    const slotIndex = this.joinCounter++;
    const slot = computeHubSpawnSlot(slotIndex);
    const nickname = sanitizeNickname(options?.nickname, client.sessionId);
    const color = sanitizeColor(options?.color, slotIndex);
    const nowMs = Date.now();
    this.state.worldTimeSec = this.getWorldTimeSec();

    const roster = new PilotRosterSchema();
    roster.sessionId = client.sessionId;
    roster.nickname = nickname;
    roster.color = color;
    roster.aircraftId = sanitizeAircraftId(options?.aircraftId);
    roster.dockedSlot = -1;
    roster.isGrounded = true;
    roster.isCrashed = false;
    roster.nearestIsland = findNearestIslandName(slot.position);
    roster.coarseX = Math.round(slot.position.x);
    roster.coarseZ = Math.round(slot.position.z);
    this.state.roster.set(client.sessionId, roster);

    const aircraft = new AircraftStateSchema();
    aircraft.sessionId = client.sessionId;
    aircraft.x = slot.position.x;
    aircraft.y = slot.position.y;
    aircraft.z = slot.position.z;
    aircraft.qx = slot.quaternion.x;
    aircraft.qy = slot.quaternion.y;
    aircraft.qz = slot.quaternion.z;
    aircraft.qw = slot.quaternion.w;
    aircraft.isGrounded = true;
    aircraft.isCrashed = false;
    aircraft.seq = 0;
    aircraft.serverTime = nowMs;
    this.state.aircraft.set(client.sessionId, aircraft);

    this.clientAoi.set(client.sessionId, new Set());
    // Seed existing viewers immediately; let the newly joined client initialize
    // in-range aircraft from the initial Colyseus state snapshot to avoid sending
    // AOI_ENTER before its onMessage handlers are registered.
    const initialSet = this.clientAoi.get(client.sessionId)!;
    for (const [targetId, targetAircraft] of this.state.aircraft.entries()) {
      if (targetId === client.sessionId) continue;
      if (isWithinAoi(aircraft, targetAircraft, AOI_RADIUS_METERS)) {
        initialSet.add(targetId);
      }
    }
    this.syncAoiForAll(client.sessionId);

    // Send recent radio history to the newly joined pilot
    for (const msg of this.recentMessages) {
      client.send(NET_MESSAGES.CHAT_MESSAGE, msg);
    }

    this.broadcastSystemMessage(`${nickname} entered Horizon airspace`);
  }

  public onLeave(client: Client): void {
    const roster = this.state.roster.get(client.sessionId);
    const nickname = roster?.nickname ?? `Pilot-${client.sessionId.slice(0, 4).toUpperCase()}`;

    this.state.aircraft.delete(client.sessionId);
    this.state.roster.delete(client.sessionId);
    this.teleportAllowance.delete(client.sessionId);
    this.lastChatTime.delete(client.sessionId);
    this.clientAoi.delete(client.sessionId);
    for (const visibleSet of this.clientAoi.values()) {
      visibleSet.delete(client.sessionId);
    }

    this.broadcastSystemMessage(`${nickname} left the airspace`);
  }

  private snapshotFromAircraft(aircraft: AircraftStateSchema): AoiEnterPayload {
    return {
      sessionId: aircraft.sessionId,
      x: aircraft.x,
      y: aircraft.y,
      z: aircraft.z,
      qx: aircraft.qx,
      qy: aircraft.qy,
      qz: aircraft.qz,
      qw: aircraft.qw,
      vx: aircraft.vx,
      vy: aircraft.vy,
      vz: aircraft.vz,
      avx: aircraft.avx,
      avy: aircraft.avy,
      avz: aircraft.avz,
      throttle: aircraft.throttle,
      aileron: aircraft.aileron,
      elevator: aircraft.elevator,
      rudder: aircraft.rudder,
      flaps: aircraft.flaps,
      propRpm: aircraft.propRpm,
      isGrounded: aircraft.isGrounded,
      isCrashed: aircraft.isCrashed,
      serverTime: aircraft.serverTime,
    };
  }

  private syncAoiForAll(excludeViewerId?: string): void {
    for (const viewer of this.clients) {
      if (excludeViewerId && viewer.sessionId === excludeViewerId) continue;
      const viewerAircraft = this.state.aircraft.get(viewer.sessionId);
      const visibleSet = this.clientAoi.get(viewer.sessionId);
      if (!viewerAircraft || !visibleSet) continue;

      for (const [targetId, targetAircraft] of this.state.aircraft.entries()) {
        if (targetId === viewer.sessionId) continue;
        const inRange = isWithinAoi(viewerAircraft, targetAircraft, AOI_RADIUS_METERS);
        if (inRange && !visibleSet.has(targetId)) {
          visibleSet.add(targetId);
          viewer.send(NET_MESSAGES.AOI_ENTER, this.snapshotFromAircraft(targetAircraft));
        } else if (!inRange && visibleSet.has(targetId)) {
          visibleSet.delete(targetId);
          viewer.send(NET_MESSAGES.AOI_LEAVE, { sessionId: targetId });
        }
      }
    }
  }

  private broadcastSystemMessage(text: string): void {
    this.pushAndBroadcastMessage({
      id: randomUUID(),
      senderId: 'system',
      senderName: 'ATC',
      senderColor: '#7dd3fc',
      channel: 'system',
      text,
      timestamp: Date.now(),
    });
  }

  private pushAndBroadcastMessage(message: RadioMessage): void {
    this.recentMessages.push(message);
    if (this.recentMessages.length > MAX_RECENT_MESSAGES) {
      this.recentMessages.shift();
    }
    this.broadcast(NET_MESSAGES.CHAT_MESSAGE, message);
  }
}
