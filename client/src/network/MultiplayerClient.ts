import { Client, type Room } from 'colyseus.js';
import {
  DEFAULT_AIRCRAFT_DESIGN,
  DEFAULT_SERVER_PORT,
  NET_MESSAGES,
  NET_SEND_RATE_HZ,
  ROOM_NAMES,
  type AoiEnterPayload,
  type AoiLeavePayload,
  type ClientTransformPayload,
  type PlayerTransformState,
  type RadioMessage,
  type SpawnAtPayload,
} from '@sky/shared';
import { useMultiplayerStore } from '../store/multiplayerStore';
import { useAircraftStore } from '../store/aircraftStore';
import type { RemoteAircraftManager } from './RemoteAircraftManager';

interface ServerRosterItem {
  sessionId: string;
  nickname: string;
  color: string;
  aircraftId: string;
  dockedSlot: number;
  isGrounded: boolean;
  isCrashed: boolean;
  nearestIsland: string;
  coarseX: number;
  coarseZ: number;
  onChange?: (cb: () => void) => void;
}

interface ServerAircraftItem {
  sessionId: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  avx: number;
  avy: number;
  avz: number;
  throttle: number;
  aileron: number;
  elevator: number;
  rudder: number;
  flaps: number;
  propRpm: number;
  isGrounded: boolean;
  isCrashed: boolean;
  seq: number;
  serverTime: number;
  onChange?: (cb: () => void) => void;
}

interface ServerMap<T> {
  get: (key: string) => T | undefined;
  onAdd: (cb: (item: T, key: string) => void) => void;
  onRemove: (cb: (item: T, key: string) => void) => void;
}

interface OpenWorldRoomState {
  worldTimeSec: number;
  roster: ServerMap<ServerRosterItem>;
  aircraft: ServerMap<ServerAircraftItem>;
}

export interface MultiplayerClientCallbacks {
  onWorldTimeSync?: (worldTimeSec: number) => void;
  onMothershipSlotAssigned?: (slot: number) => void;
}

const SEND_INTERVAL_SEC = 1 / NET_SEND_RATE_HZ;
const RECONNECT_DELAYS_MS = [4000, 8000, 15000];

function resolveServerUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (configured && configured.trim().length > 0) return configured.trim();
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.hostname}:${DEFAULT_SERVER_PORT}`;
}

export class MultiplayerClient {
  private readonly remoteAircraft: RemoteAircraftManager;
  private readonly onSpawnAt: (payload: SpawnAtPayload) => void;
  private readonly callbacks: MultiplayerClientCallbacks;
  private readonly serverUrl: string;
  private readonly inAoi = new Set<string>();

  private room: Room<OpenWorldRoomState> | null = null;
  private disposed = false;
  private connecting = false;
  private sendTimer = 0;
  private seq = 0;
  private lastSyncedWorldTimeSec: number | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;

  constructor(
    remoteAircraft: RemoteAircraftManager,
    onSpawnAt: (payload: SpawnAtPayload) => void,
    callbacks: MultiplayerClientCallbacks = {}
  ) {
    this.remoteAircraft = remoteAircraft;
    this.onSpawnAt = onSpawnAt;
    this.callbacks = callbacks;
    this.serverUrl = resolveServerUrl();
  }

  public connect(): void {
    if (this.disposed || this.connecting || this.room) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.connecting = true;
    const store = useMultiplayerStore.getState();
    store.setStatus('connecting');

    const client = new Client(this.serverUrl);
    const activeAircraftId = useAircraftStore.getState().activeAircraftId;
    client
      .joinOrCreate<OpenWorldRoomState>(ROOM_NAMES.OPEN_WORLD, {
        nickname: store.nickname,
        color: store.liveryColor,
        aircraftId: activeAircraftId,
      })
      .then((room) => {
        this.connecting = false;
        if (this.disposed) {
          room.leave().catch(() => {});
          return;
        }
        this.room = room;
        this.reconnectAttempt = 0;
        this.inAoi.clear();
        this.seq = 0;
        const s = useMultiplayerStore.getState();
        s.setSessionId(room.sessionId);
        s.setStatus('connected');
        s.clearPlayers();
        this.bindRoom(room);
      })
      .catch(() => {
        this.connecting = false;
        if (this.disposed) return;
        const s = useMultiplayerStore.getState();
        s.setSessionId(null);
        s.setStatus('offline');
        this.scheduleReconnect();
      });
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    const delay = RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    this.reconnectAttempt++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private bindRoom(room: Room<OpenWorldRoomState>): void {
    this.lastSyncedWorldTimeSec = null;
    room.onStateChange((state) => {
      if (
        typeof state.worldTimeSec === 'number' &&
        state.worldTimeSec !== this.lastSyncedWorldTimeSec
      ) {
        this.lastSyncedWorldTimeSec = state.worldTimeSec;
        this.callbacks.onWorldTimeSync?.(state.worldTimeSec);
      }
    });

    room.onMessage(NET_MESSAGES.CHAT_MESSAGE, (msg: RadioMessage) => {
      useMultiplayerStore.getState().addMessage(msg);
    });

    room.onMessage(NET_MESSAGES.SPAWN_AT, (payload: SpawnAtPayload) => {
      this.onSpawnAt(payload);
    });

    room.onMessage(
      NET_MESSAGES.MOTHERSHIP_SLOT_ASSIGNED,
      (payload: { slot?: number }) => {
        if (typeof payload?.slot === 'number') {
          this.callbacks.onMothershipSlotAssigned?.(payload.slot);
        }
      }
    );

    room.onMessage(NET_MESSAGES.AOI_ENTER, (payload: AoiEnterPayload) => {
      if (payload.sessionId === room.sessionId) return;
      this.inAoi.add(payload.sessionId);
      const rosterItem = room.state.roster.get(payload.sessionId);
      const meta = {
        nickname: rosterItem?.nickname ?? `Pilot-${payload.sessionId.slice(0, 4).toUpperCase()}`,
        color: rosterItem?.color ?? '#38bdf8',
        aircraftId: rosterItem?.aircraftId ?? DEFAULT_AIRCRAFT_DESIGN.id,
      };
      this.remoteAircraft.upsertSnapshot(
        payload.sessionId,
        {
          position: { x: payload.x, y: payload.y, z: payload.z },
          quaternion: { x: payload.qx, y: payload.qy, z: payload.qz, w: payload.qw },
          linearVelocity: { x: payload.vx, y: payload.vy, z: payload.vz },
          angularVelocity: { x: payload.avx, y: payload.avy, z: payload.avz },
          throttle: payload.throttle,
          surfaces: {
            aileron: payload.aileron,
            elevator: payload.elevator,
            rudder: payload.rudder,
            flaps: payload.flaps,
            propRpm: payload.propRpm,
          },
          serverTimeMs: payload.serverTime,
          receivedAtMs: performance.now(),
        },
        meta
      );

      const existing = useMultiplayerStore.getState().players[payload.sessionId];
      if (existing) {
        useMultiplayerStore.getState().upsertPlayer({
          ...existing,
          inAoi: true,
          worldPos: { x: payload.x, y: payload.y, z: payload.z },
        });
      }
    });

    room.onMessage(NET_MESSAGES.AOI_LEAVE, (payload: AoiLeavePayload) => {
      if (payload.sessionId === room.sessionId) return;
      this.inAoi.delete(payload.sessionId);
      this.remoteAircraft.remove(payload.sessionId);
      const existing = useMultiplayerStore.getState().players[payload.sessionId];
      if (existing) {
        useMultiplayerStore.getState().upsertPlayer({
          ...existing,
          inAoi: false,
        });
      }
    });

    // Roster bindings (all pilots in world)
    const syncRosterItem = (item: ServerRosterItem, sessionId: string) => {
      if (sessionId === room.sessionId) return;
      const inAoi = this.inAoi.has(sessionId);
      const existing = useMultiplayerStore.getState().players[sessionId];
      useMultiplayerStore.getState().upsertPlayer({
        sessionId,
        nickname: item.nickname,
        color: item.color,
        aircraftId: item.aircraftId || DEFAULT_AIRCRAFT_DESIGN.id,
        dockedSlot: typeof item.dockedSlot === 'number' ? item.dockedSlot : -1,
        isGrounded: item.isGrounded,
        isCrashed: item.isCrashed,
        nearestIsland: item.nearestIsland,
        worldPos: inAoi && existing ? existing.worldPos : { x: item.coarseX, y: 120, z: item.coarseZ },
        inAoi,
      });
      this.remoteAircraft.updateMeta(
        sessionId,
        item.nickname,
        item.color,
        item.aircraftId || DEFAULT_AIRCRAFT_DESIGN.id
      );
    };

    room.state.roster.onAdd((item, sessionId) => {
      syncRosterItem(item, sessionId);
      item.onChange?.(() => syncRosterItem(item, sessionId));
    });

    room.state.roster.onRemove((_item, sessionId) => {
      this.inAoi.delete(sessionId);
      this.remoteAircraft.remove(sessionId);
      useMultiplayerStore.getState().removePlayer(sessionId);
    });

    // Aircraft delta-state bindings (filtered by server AOI)
    const pushAircraftSnapshot = (item: ServerAircraftItem, sessionId: string) => {
      if (sessionId === room.sessionId) return;
      if (!this.inAoi.has(sessionId)) return;

      const rosterItem = room.state.roster.get(sessionId);
      const meta = {
        nickname: rosterItem?.nickname ?? `Pilot-${sessionId.slice(0, 4).toUpperCase()}`,
        color: rosterItem?.color ?? '#38bdf8',
        aircraftId: rosterItem?.aircraftId ?? DEFAULT_AIRCRAFT_DESIGN.id,
      };
      this.remoteAircraft.upsertSnapshot(
        sessionId,
        {
          position: { x: item.x, y: item.y, z: item.z },
          quaternion: { x: item.qx, y: item.qy, z: item.qz, w: item.qw },
          linearVelocity: { x: item.vx, y: item.vy, z: item.vz },
          angularVelocity: { x: item.avx, y: item.avy, z: item.avz },
          throttle: item.throttle,
          surfaces: {
            aileron: item.aileron,
            elevator: item.elevator,
            rudder: item.rudder,
            flaps: item.flaps,
            propRpm: item.propRpm,
          },
          serverTimeMs: item.serverTime,
          receivedAtMs: performance.now(),
        },
        meta
      );

      const existing = useMultiplayerStore.getState().players[sessionId];
      if (existing) {
        useMultiplayerStore.getState().upsertPlayer({
          ...existing,
          inAoi: true,
          worldPos: { x: item.x, y: item.y, z: item.z },
        });
      }
    };

    room.state.aircraft.onAdd((item, sessionId) => {
      if (sessionId === room.sessionId) return;
      // Colyseus @filterChildren only includes in-AOI aircraft in the initial snapshot
      this.inAoi.add(sessionId);
      pushAircraftSnapshot(item, sessionId);
      item.onChange?.(() => pushAircraftSnapshot(item, sessionId));
    });

    room.state.aircraft.onRemove((_item, sessionId) => {
      this.inAoi.delete(sessionId);
      this.remoteAircraft.remove(sessionId);
    });

    room.onLeave(() => {
      if (this.disposed) return;
      this.room = null;
      this.lastSyncedWorldTimeSec = null;
      this.inAoi.clear();
      this.remoteAircraft.clearAll();
      const s = useMultiplayerStore.getState();
      s.setSessionId(null);
      s.clearPlayers();
      s.setStatus('offline');
      this.scheduleReconnect();
    });
  }

  public sendTransform(
    worldState: PlayerTransformState,
    isGrounded: boolean,
    isCrashed: boolean,
    dt: number
  ): void {
    if (!this.room) return;
    this.sendTimer += dt;
    if (this.sendTimer < SEND_INTERVAL_SEC) return;
    this.sendTimer = 0;

    this.seq++;
    const payload: ClientTransformPayload = {
      x: worldState.position.x,
      y: worldState.position.y,
      z: worldState.position.z,
      qx: worldState.quaternion.x,
      qy: worldState.quaternion.y,
      qz: worldState.quaternion.z,
      qw: worldState.quaternion.w,
      vx: worldState.linearVelocity.x,
      vy: worldState.linearVelocity.y,
      vz: worldState.linearVelocity.z,
      avx: worldState.angularVelocity.x,
      avy: worldState.angularVelocity.y,
      avz: worldState.angularVelocity.z,
      throttle: worldState.throttle,
      aileron: worldState.surfaces.aileron,
      elevator: worldState.surfaces.elevator,
      rudder: worldState.surfaces.rudder,
      flaps: worldState.surfaces.flaps,
      propRpm: worldState.surfaces.propRpm,
      isGrounded,
      isCrashed,
      seq: this.seq,
      clientTime: Date.now(),
    };
    this.room.send(NET_MESSAGES.STATE_UPDATE, payload);
  }

  public notifyReset(): void {
    this.room?.send(NET_MESSAGES.NOTIFY_RESET);
  }

  public sendMothershipDock(preferredSlot?: number): void {
    this.room?.send(NET_MESSAGES.MOTHERSHIP_DOCK, {
      ...(preferredSlot !== undefined ? { preferredSlot } : {}),
    });
  }

  public sendMothershipUndock(): void {
    this.room?.send(NET_MESSAGES.MOTHERSHIP_UNDOCK);
  }

  public sendChat(text: string): void {
    const trimmed = text.trim();
    if (!trimmed || !this.room) return;
    this.room.send(NET_MESSAGES.CHAT_SEND, { text: trimmed });
  }

  public joinFriend(sessionId: string): void {
    if (!this.room || !sessionId) return;
    this.room.send(NET_MESSAGES.JOIN_FRIEND, { targetId: sessionId });
  }

  public updateProfile(nickname: string, color: string, aircraftId?: string): void {
    useMultiplayerStore.getState().setProfile(nickname, color);
    this.room?.send(NET_MESSAGES.UPDATE_PROFILE, {
      nickname,
      color,
      ...(aircraftId !== undefined ? { aircraftId } : {}),
    });
  }

  public reconnectNow(): void {
    this.reconnectAttempt = 0;
    if (this.room) {
      return;
    }
    this.connect();
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.inAoi.clear();
    if (this.room) {
      const r = this.room;
      this.room = null;
      r.leave().catch(() => {});
    }
  }
}
