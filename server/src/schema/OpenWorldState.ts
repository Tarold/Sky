import { MapSchema, Schema, filterChildren, type } from '@colyseus/schema';
import { AOI_RADIUS_METERS, isWithinAoi } from '@sky/shared';

export class PilotRosterSchema extends Schema {
  @type('string') sessionId = '';
  @type('string') nickname = '';
  @type('string') color = '#f97316';
  @type('string') aircraftId = 'horizon-bush';
  @type('int8') dockedSlot = -1;
  @type('boolean') isGrounded = true;
  @type('boolean') isCrashed = false;
  @type('string') nearestIsland = 'Horizon Hub';
  @type('number') coarseX = 0;
  @type('number') coarseZ = 0;
}

export class AircraftStateSchema extends Schema {
  @type('string') sessionId = '';
  @type('float32') x = 0;
  @type('float32') y = 14;
  @type('float32') z = 180;
  @type('float32') qx = 0;
  @type('float32') qy = 0;
  @type('float32') qz = 0;
  @type('float32') qw = 1;
  @type('float32') vx = 0;
  @type('float32') vy = 0;
  @type('float32') vz = 0;
  @type('float32') avx = 0;
  @type('float32') avy = 0;
  @type('float32') avz = 0;
  @type('float32') throttle = 0;
  @type('float32') aileron = 0;
  @type('float32') elevator = 0;
  @type('float32') rudder = 0;
  @type('float32') flaps = 0;
  @type('float32') propRpm = 0;
  @type('boolean') isGrounded = true;
  @type('boolean') isCrashed = false;
  @type('uint32') seq = 0;
  @type('float64') serverTime = 0;
}

export class OpenWorldState extends Schema {
  @type('float64') worldTimeSec = 0;
  @type({ map: PilotRosterSchema }) roster = new MapSchema<PilotRosterSchema>();

  @filterChildren(function (
    client,
    key: string,
    value: AircraftStateSchema,
    root: Schema
  ) {
    if (key === client.sessionId) return true;
    const worldState = root as OpenWorldState;
    const viewer = worldState.aircraft.get(client.sessionId);
    if (!viewer) return true;
    return isWithinAoi(viewer, value, AOI_RADIUS_METERS);
  })
  @type({ map: AircraftStateSchema })
  aircraft = new MapSchema<AircraftStateSchema>();
}
