import http from 'node:http';
import cors from 'cors';
import express from 'express';
import colyseus from 'colyseus';
const { Server } = colyseus;
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAMES } from '@sky/shared';
import { OpenWorldRoom } from './rooms/OpenWorldRoom';

export function createGameServer() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      room: ROOM_NAMES.OPEN_WORLD,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  const httpServer = http.createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
    }),
  });

  gameServer.define(ROOM_NAMES.OPEN_WORLD, OpenWorldRoom);

  return { app, httpServer, gameServer };
}
