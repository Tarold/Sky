import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  AOI_RADIUS_METERS,
  DEFAULT_SERVER_PORT,
  FIXED_TIMESTEP,
  ROOM_NAMES,
  SERVER_PATCH_RATE_MS,
  WORLD_ISLANDS,
} from '@sky/shared';
import { createGameServer } from './createServer';

export { ROOM_NAMES, createGameServer };

export const SERVER_CONFIG = {
  tickRateHz: Math.round(1 / FIXED_TIMESTEP),
  islandCount: WORLD_ISLANDS.length,
  aoiRadiusMeters: AOI_RADIUS_METERS,
  patchRateMs: SERVER_PATCH_RATE_MS,
} as const;

const currentFile = fileURLToPath(import.meta.url);
const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : '';

if (entryFile === currentFile) {
  const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
  const { gameServer } = createGameServer();
  gameServer.listen(port).then(() => {
    console.log(`[Horizon Sky] Colyseus server listening on ws://localhost:${port}`);
    console.log(`[Horizon Sky] Health endpoint: http://localhost:${port}/health`);
  });
}
