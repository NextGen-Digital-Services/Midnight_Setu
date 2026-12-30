import http from 'node:http';
import crypto from 'node:crypto';
import { Server } from 'socket.io';

type WeatherType = 'clear' | 'rain' | 'fog';
type CarColorId = 'crimson' | 'cyan' | 'amber' | 'pearl' | 'violet' | 'emerald';

interface RoomPlayer {
  id: string;
  name: string;
  color: CarColorId;
  score: number;
  distance: number;
  alive: boolean;
  lastStateAt: number;
}

interface Room {
  code: string;
  seed: number;
  weather: WeatherType;
  started: boolean;
  hostId: string;
  players: Map<string, RoomPlayer>;
  createdAt: number;
}

const PORT = Number.parseInt(process.env.PORT ?? '3001', 10);
const MAX_PLAYERS = 4;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // 5 unambiguous uppercase letters
const VALID_WEATHERS = new Set<WeatherType>(['clear', 'rain', 'fog']);
const VALID_COLORS = new Set<CarColorId>([
  'crimson',
  'cyan',
  'amber',
  'pearl',
  'violet',
  'emerald',
]);

const rooms = new Map<string, Room>();
const socketToRoom = new Map<string, string>();

function randomSeed(): number {
  return crypto.randomBytes(4).readUInt32BE(0);
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').slice(0, 5).toUpperCase();
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Driver';
  const cleaned = raw.replace(/[^\w \-]/g, '').trim().slice(0, 14);
  return cleaned.length > 0 ? cleaned : 'Driver';
}

function sanitizeColor(raw: unknown): CarColorId {
  if (typeof raw === 'string' && VALID_COLORS.has(raw as CarColorId)) {
    return raw as CarColorId;
  }
  return 'cyan';
}

function sanitizeWeather(raw: unknown): WeatherType {
  if (typeof raw === 'string' && VALID_WEATHERS.has(raw as WeatherType)) {
    return raw as WeatherType;
  }
  return 'clear';
}

function serializeRoom(room: Room) {
  return {
    code: room.code,
    seed: room.seed,
    weather: room.weather,
    started: room.started,
    hostId: room.hostId,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isHost: p.id === room.hostId,
      score: Math.round(p.score),
      distance: Math.round(p.distance),
      alive: p.alive,
    })),
  };
}

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
  : true;

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    let totalPlayers = 0;
    for (const room of rooms.values()) {
      totalPlayers += room.players.size;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        players: totalPlayers,
        uptime: Math.round(process.uptime()),
      }),
    );
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Midnight Setu Socket.IO server is running.');
});

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
  },
  pingInterval: 10000,
  pingTimeout: 8000,
});

function leaveCurrentRoom(socketId: string): void {
  const code = socketToRoom.get(socketId);
  if (!code) return;
  socketToRoom.delete(socketId);

  const room = rooms.get(code);
  if (!room) return;

  const removed = room.players.get(socketId);
  room.players.delete(socketId);

  if (room.players.size === 0) {
    rooms.delete(code);
    return;
  }

  if (room.hostId === socketId) {
    const nextHost = room.players.keys().next().value;
    if (nextHost) room.hostId = nextHost;
  }

  io.to(code).emit('room:playerLeft', {
    id: socketId,
    name: removed?.name ?? 'Driver',
  });
  io.to(code).emit('room:updated', serializeRoom(room));
}

io.on('connection', (socket) => {
  socket.on(
    'room:create',
    (
      payload: { name?: string; color?: string; weather?: string } | undefined,
      ack?: (res: { ok: boolean; room?: ReturnType<typeof serializeRoom>; error?: string }) => void,
    ) => {
      leaveCurrentRoom(socket.id);

      const code = generateRoomCode();
      const player: RoomPlayer = {
        id: socket.id,
        name: sanitizeName(payload?.name),
        color: sanitizeColor(payload?.color),
        score: 0,
        distance: 0,
        alive: true,
        lastStateAt: Date.now(),
      };

      const room: Room = {
        code,
        seed: randomSeed(),
        weather: sanitizeWeather(payload?.weather),
        started: false,
        hostId: socket.id,
        players: new Map([[socket.id, player]]),
        createdAt: Date.now(),
      };

      rooms.set(code, room);
      socketToRoom.set(socket.id, code);
      void socket.join(code);

      const snapshot = serializeRoom(room);
      ack?.({ ok: true, room: snapshot });
      io.to(code).emit('room:updated', snapshot);
    },
  );

  socket.on(
    'room:join',
    (
      payload: { code?: string; name?: string; color?: string } | undefined,
      ack?: (res: { ok: boolean; room?: ReturnType<typeof serializeRoom>; error?: string }) => void,
    ) => {
      const code = String(payload?.code ?? '')
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 5);

      if (code.length !== 5) {
        ack?.({ ok: false, error: 'Enter a valid 5-letter room code.' });
        return;
      }

      const room = rooms.get(code);
      if (!room) {
        ack?.({ ok: false, error: `Room "${code}" was not found.` });
        return;
      }
      if (room.players.size >= MAX_PLAYERS) {
        ack?.({ ok: false, error: 'Room is full (4 players max).' });
        return;
      }

      leaveCurrentRoom(socket.id);

      const player: RoomPlayer = {
        id: socket.id,
        name: sanitizeName(payload?.name),
        color: sanitizeColor(payload?.color),
        score: 0,
        distance: 0,
        alive: true,
        lastStateAt: Date.now(),
      };

      room.players.set(socket.id, player);
      socketToRoom.set(socket.id, code);
      void socket.join(code);

      const snapshot = serializeRoom(room);
      ack?.({ ok: true, room: snapshot });
      socket.to(code).emit('room:playerJoined', {
        id: player.id,
        name: player.name,
        color: player.color,
      });
      io.to(code).emit('room:updated', snapshot);
    },
  );

  socket.on('room:weather', (payload: { weather?: string } | undefined) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    room.weather = sanitizeWeather(payload?.weather);
    io.to(code).emit('room:updated', serializeRoom(room));
  });

  socket.on('room:start', () => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;

    room.seed = randomSeed();
    room.started = true;
    for (const p of room.players.values()) {
      p.score = 0;
      p.distance = 0;
      p.alive = true;
    }

    const snapshot = serializeRoom(room);
    io.to(code).emit('room:updated', snapshot);
    io.to(code).emit('race:started', {
      seed: room.seed,
      weather: room.weather,
    });
  });

  socket.on('room:leave', () => {
    const code = socketToRoom.get(socket.id);
    if (code) {
      void socket.leave(code);
    }
    leaveCurrentRoom(socket.id);
  });

  socket.on(
    'player:state',
    (state: {
      x: number;
      lane: number;
      zOffset: number;
      speedKmh: number;
      steer: number;
      braking: boolean;
      boosting: boolean;
      invulnerable: boolean;
      score: number;
      distance: number;
      alive: boolean;
    }) => {
      const code = socketToRoom.get(socket.id);
      if (!code || !state) return;
      const room = rooms.get(code);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player) return;

      player.score = Number.isFinite(state.score) ? Math.max(0, state.score) : player.score;
      player.distance = Number.isFinite(state.distance) ? Math.max(0, state.distance) : player.distance;
      player.alive = Boolean(state.alive);
      player.lastStateAt = Date.now();

      // Volatile emit keeps real-time driving crisp without backpressure queues
      socket.to(code).volatile.emit('player:moved', {
        id: socket.id,
        x: Math.max(-10, Math.min(10, Number(state.x) || 0)),
        lane: Number(state.lane) || 0,
        zOffset: Number(state.zOffset) || 0,
        speedKmh: Math.max(0, Math.min(300, Number(state.speedKmh) || 0)),
        steer: Math.max(-1, Math.min(1, Number(state.steer) || 0)),
        braking: Boolean(state.braking),
        boosting: Boolean(state.boosting),
        invulnerable: Boolean(state.invulnerable),
        score: Math.round(player.score),
        distance: Math.round(player.distance),
        alive: player.alive,
      });
    },
  );

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket.id);
  });
});

// Broadcast compact leaderboard snapshots at 3 Hz for active rooms
setInterval(() => {
  for (const room of rooms.values()) {
    if (!room.started || room.players.size === 0) continue;
    const leaderboard = Array.from(room.players.values())
      .map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        isHost: p.id === room.hostId,
        score: Math.round(p.score),
        distance: Math.round(p.distance),
        alive: p.alive,
      }))
      .sort((a, b) => b.score - a.score);
    io.to(room.code).emit('room:leaderboard', leaderboard);
  }
}, 333);

server.listen(PORT, () => {
  console.log(`[Midnight Setu] Socket.IO server listening on http://localhost:${PORT}`);
});
