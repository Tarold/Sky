import * as THREE from 'three';
import {
  AOI_RADIUS_METERS,
  DEFAULT_AIRCRAFT_DESIGN,
  ZANBANI_CONFIG,
  aircraftDesignToSpec,
  cloneAircraftDesign,
  computeGearRestHeight,
  computeHangarSlotWorldTransform,
  getAircraftById,
  isWithinAoi,
  mothershipLocalToWorld,
  type AircraftDesign,
  type MothershipPose,
  type RemotePlayerInfo,
  type Vec3,
} from '@sky/shared';
import { AircraftMesh } from '../aircraft/AircraftMesh';
import type { FloatingOrigin } from '../world/FloatingOrigin';
import { RemoteInterpolator, type RemoteTransformSnapshot } from './RemoteInterpolator';
import type { ProjectedFriendMarker } from './markerBridge';

interface RemoteAircraftEntry {
  mesh: AircraftMesh;
  interpolator: RemoteInterpolator;
  propAngle: number;
  nickname: string;
  color: string;
  aircraftId: string;
  lastWorldPos: Vec3;
}

function buildRemoteDesign(aircraftId: string, color: string): AircraftDesign {
  const base = cloneAircraftDesign(getAircraftById(aircraftId));
  base.colors.accent = color;
  return base;
}

const EDGE_MARGIN_PX = 34;

/**
 * Manages remote multiplayer aircraft meshes, smooth interpolation, floating origin
 * alignment, and 3D-to-screen projection for friend markers.
 */
export class RemoteAircraftManager {
  private readonly scene: THREE.Scene;
  private readonly entries = new Map<string, RemoteAircraftEntry>();
  private readonly tmpWorld = new THREE.Vector3();
  private readonly tmpProjected = new THREE.Vector3();
  private readonly tmpCamForward = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public upsertSnapshot(
    sessionId: string,
    snapshot: RemoteTransformSnapshot,
    meta: { nickname: string; color: string; aircraftId?: string }
  ): void {
    const aircraftId = meta.aircraftId || DEFAULT_AIRCRAFT_DESIGN.id;
    let entry = this.entries.get(sessionId);
    if (!entry) {
      const mesh = new AircraftMesh(buildRemoteDesign(aircraftId, meta.color));
      this.scene.add(mesh.root);
      this.scene.add(mesh.trailGroup);
      entry = {
        mesh,
        interpolator: new RemoteInterpolator(),
        propAngle: 0,
        nickname: meta.nickname,
        color: meta.color,
        aircraftId,
        lastWorldPos: { ...snapshot.position },
      };
      this.entries.set(sessionId, entry);
    } else {
      entry.nickname = meta.nickname;
      if (entry.aircraftId !== aircraftId) {
        entry.aircraftId = aircraftId;
        entry.color = meta.color;
        entry.mesh.rebuild(buildRemoteDesign(aircraftId, meta.color));
      } else if (entry.color !== meta.color) {
        entry.color = meta.color;
        entry.mesh.setAccentColor(meta.color);
      }
      entry.lastWorldPos = { ...snapshot.position };
    }
    entry.interpolator.push(snapshot);
  }

  public updateMeta(
    sessionId: string,
    nickname: string,
    color: string,
    aircraftId?: string
  ): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    entry.nickname = nickname;
    const nextId = aircraftId || DEFAULT_AIRCRAFT_DESIGN.id;
    if (nextId !== entry.aircraftId) {
      entry.aircraftId = nextId;
      entry.color = color;
      entry.mesh.rebuild(buildRemoteDesign(nextId, color));
    } else if (entry.color !== color) {
      entry.color = color;
      entry.mesh.setAccentColor(color);
    }
  }

  public remove(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    this.scene.remove(entry.mesh.root);
    this.scene.remove(entry.mesh.trailGroup);
    entry.mesh.dispose();
    this.entries.delete(sessionId);
  }

  public clearAll(): void {
    for (const sessionId of [...this.entries.keys()]) {
      this.remove(sessionId);
    }
  }

  public shiftOrigin(dx: number, dz: number): void {
    for (const entry of this.entries.values()) {
      entry.mesh.shiftTrails(dx, dz);
    }
  }

  public update(
    nowMs: number,
    frameDt: number,
    floatingOrigin: FloatingOrigin,
    camera: THREE.PerspectiveCamera,
    viewportW: number,
    viewportH: number,
    localWorldPos: Vec3,
    rosterPlayers: Record<string, RemotePlayerInfo>,
    mothershipPose?: MothershipPose,
    hideMothershipMarker = false
  ): ProjectedFriendMarker[] {
    const markers: ProjectedFriendMarker[] = [];
    const seenIds = new Set<string>();
    const halfW = viewportW * 0.5;
    const halfH = viewportH * 0.5;
    camera.getWorldDirection(this.tmpCamForward);

    const projectWorldPoint = (
      worldPos: Vec3,
      anchorOffsetY: number,
      meta: {
        sessionId: string;
        nickname: string;
        color: string;
        inAoi: boolean;
        kind?: 'pilot' | 'mothership';
      }
    ) => {
      const local = floatingOrigin.toLocalPos(worldPos);
      this.tmpWorld.set(local.x, local.y + anchorOffsetY, local.z);
      this.tmpProjected.copy(this.tmpWorld).project(camera);

      const distanceM = Math.hypot(
        worldPos.x - localWorldPos.x,
        worldPos.y - localWorldPos.y,
        worldPos.z - localWorldPos.z
      );
      const altDiffM = worldPos.y - localWorldPos.y;

      const isBehind = this.tmpProjected.z > 1;
      let sx = (this.tmpProjected.x * 0.5 + 0.5) * viewportW;
      let sy = (-this.tmpProjected.y * 0.5 + 0.5) * viewportH;

      const onScreen =
        !isBehind &&
        sx >= EDGE_MARGIN_PX &&
        sx <= viewportW - EDGE_MARGIN_PX &&
        sy >= EDGE_MARGIN_PX &&
        sy <= viewportH - EDGE_MARGIN_PX;

      let angleRad = 0;
      if (!onScreen) {
        let dirX = sx - halfW;
        let dirY = sy - halfH;
        if (isBehind) {
          dirX = -dirX;
          dirY = -dirY;
        }
        const len = Math.hypot(dirX, dirY);
        if (len > 1e-4) {
          dirX /= len;
          dirY /= len;
        } else {
          dirX = 0;
          dirY = -1;
        }
        angleRad = Math.atan2(dirY, dirX);

        const maxRx = Math.max(20, halfW - EDGE_MARGIN_PX);
        const maxRy = Math.max(20, halfH - EDGE_MARGIN_PX);
        const scale = Math.min(
          Math.abs(dirX) > 1e-4 ? maxRx / Math.abs(dirX) : Infinity,
          Math.abs(dirY) > 1e-4 ? maxRy / Math.abs(dirY) : Infinity
        );
        sx = halfW + dirX * scale;
        sy = halfH + dirY * scale;
      }

      markers.push({
        sessionId: meta.sessionId,
        nickname: meta.nickname,
        color: meta.color,
        screenX: sx,
        screenY: sy,
        distanceM,
        altDiffM,
        onScreen,
        inAoi: meta.inAoi,
        angleRad,
        kind: meta.kind ?? 'pilot',
      });
    };

    // Lock docked remote pilots directly to their Zanbani hangar bay pad (zero lag)
    if (mothershipPose) {
      for (const player of Object.values(rosterPlayers)) {
        if (player.dockedSlot < 0) continue;
        const aircraftId = player.aircraftId || DEFAULT_AIRCRAFT_DESIGN.id;
        const gearRestHeight = computeGearRestHeight(
          aircraftDesignToSpec(getAircraftById(aircraftId))
        );
        const parked = computeHangarSlotWorldTransform(
          player.dockedSlot,
          mothershipPose,
          gearRestHeight
        );

        const withinRange = isWithinAoi(localWorldPos, parked.position, AOI_RADIUS_METERS);
        if (withinRange) {
          let entry = this.entries.get(player.sessionId);
          if (!entry) {
            const mesh = new AircraftMesh(buildRemoteDesign(aircraftId, player.color));
            this.scene.add(mesh.root);
            this.scene.add(mesh.trailGroup);
            entry = {
              mesh,
              interpolator: new RemoteInterpolator(),
              propAngle: 0,
              nickname: player.nickname,
              color: player.color,
              aircraftId,
              lastWorldPos: { ...parked.position },
            };
            this.entries.set(player.sessionId, entry);
          } else {
            entry.nickname = player.nickname;
            if (entry.aircraftId !== aircraftId) {
              entry.aircraftId = aircraftId;
              entry.color = player.color;
              entry.mesh.rebuild(buildRemoteDesign(aircraftId, player.color));
            } else if (entry.color !== player.color) {
              entry.color = player.color;
              entry.mesh.setAccentColor(player.color);
            }
            entry.lastWorldPos = parked.position;
          }

          const localPos = floatingOrigin.toLocalPos(parked.position);
          const zeroSurfaces = { aileron: 0, elevator: 0, rudder: 0, flaps: 0, propRpm: 0 };
          entry.mesh.updateVisuals(
            {
              position: localPos,
              quaternion: parked.quaternion,
              linearVelocity: { x: 0, y: 0, z: 0 },
              angularVelocity: { x: 0, y: 0, z: 0 },
              throttle: 0,
              surfaces: zeroSurfaces,
            },
            zeroSurfaces,
            entry.propAngle,
            0
          );
        }

        seenIds.add(player.sessionId);
        projectWorldPoint(parked.position, 2.8, {
          sessionId: player.sessionId,
          nickname: player.nickname,
          color: player.color,
          inAoi: withinRange,
          kind: 'pilot',
        });
      }
    }

    // Update active AOI remote aircraft meshes (flying pilots)
    for (const [sessionId, entry] of this.entries.entries()) {
      if (seenIds.has(sessionId)) continue;
      const sample = entry.interpolator.sample(nowMs);
      if (!sample) continue;

      const localPos = floatingOrigin.toLocalPos(sample.position);
      entry.lastWorldPos = sample.position;
      entry.propAngle += (sample.surfaces.propRpm / 60) * Math.PI * 2 * frameDt;
      const airspeedMs = Math.hypot(
        sample.linearVelocity.x,
        sample.linearVelocity.y,
        sample.linearVelocity.z
      );

      entry.mesh.updateVisuals(
        {
          ...sample,
          position: localPos,
        },
        sample.surfaces,
        entry.propAngle,
        airspeedMs
      );

      seenIds.add(sessionId);
      const roster = rosterPlayers[sessionId];
      projectWorldPoint(sample.position, 3.2, {
        sessionId,
        nickname: roster?.nickname ?? entry.nickname,
        color: roster?.color ?? entry.color,
        inAoi: true,
      });
    }

    // Project distant out-of-AOI pilots from coarse roster coordinates
    for (const player of Object.values(rosterPlayers)) {
      if (seenIds.has(player.sessionId) || player.inAoi) continue;
      projectWorldPoint(
        { x: player.worldPos.x, y: 120, z: player.worldPos.z },
        0,
        {
          sessionId: player.sessionId,
          nickname: player.nickname,
          color: player.color,
          inAoi: false,
          kind: 'pilot',
        }
      );
    }

    // Project Zanbani Mothership Hub beacon marker while flying
    if (mothershipPose && !hideMothershipMarker) {
      const beaconWorld = mothershipLocalToWorld({ x: 0, y: 12, z: 25 }, mothershipPose);
      projectWorldPoint(beaconWorld, 8, {
        sessionId: ZANBANI_CONFIG.id,
        nickname: 'ZANBANI HUB',
        color: '#f87171',
        inAoi: true,
        kind: 'mothership',
      });
    }

    return markers;
  }

  public dispose(): void {
    this.clearAll();
  }
}
