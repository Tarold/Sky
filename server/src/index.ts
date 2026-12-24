import { WORLD_ISLANDS, FIXED_TIMESTEP } from '@sky/shared';

/**
 * Placeholder server entrypoint for Phase 2 (Colyseus multiplayer rooms & event manager).
 */
export const ROOM_NAMES = {
  OPEN_WORLD: 'open_world',
  STORY_INSTANCE: 'story_instance',
  AIR_RACE: 'air_race',
} as const;

export const SERVER_CONFIG = {
  tickRateHz: Math.round(1 / FIXED_TIMESTEP),
  islandCount: WORLD_ISLANDS.length,
  aoiRadiusMeters: 6000,
  patchRateMs: 50,
} as const;
