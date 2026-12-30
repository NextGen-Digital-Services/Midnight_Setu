import { io, type Socket } from 'socket.io-client';
import type {
  CarColorId,
  ConnectionStatus,
  PlayerNetState,
  PlayerPublicInfo,
  RoomSnapshot,
  WeatherType,
} from '../core/types';

export interface MultiplayerCallbacks {
  onStatusChange: (status: ConnectionStatus) => void;
  onRoomUpdated: (room: RoomSnapshot | null) => void;
  onRaceStarted: (seed: number, weather: WeatherType) => void;
  onRemoteState: (state: PlayerNetState) => void;
  onPlayerJoined: (name: string) => void;
  onPlayerLeft: (id: string, name: string) => void;
  onLeaderboard: (board: PlayerPublicInfo[]) => void;
}

/**
 * Socket.IO multiplayer client wrapper.
 * Automatically resolves VITE_SOCKET_URL in production (Render/Railway)
 * or uses same-origin proxy in local dev. Never blocks Solo mode if offline.
 */
export class MultiplayerClient {
  private socket: Socket | null = null;
  private status: ConnectionStatus = 'idle';
  private room: RoomSnapshot | null = null;
  private callbacks: MultiplayerCallbacks;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public getRoom(): RoomSnapshot | null {
    return this.room;
  }

  public getSelfId(): string | null {
    return this.socket?.id ?? null;
  }

  public isHost(): boolean {
    return Boolean(this.room && this.socket?.id && this.room.hostId === this.socket.id);
  }

  private setStatus(status: ConnectionStatus): void {
    this.status = status;
    this.callbacks.onStatusChange(status);
  }

  public connect(): void {
    if (this.socket && (this.socket.connected || this.status === 'connecting')) {
      return;
    }

    const configuredUrl = (import.meta.env.VITE_SOCKET_URL as string | undefined)?.trim();
    this.setStatus('connecting');

    const socket = io(configuredUrl || undefined, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 3,
      reconnectionDelay: 1200,
      timeout: 4500,
    });

    this.socket = socket;

    socket.on('connect', () => {
      this.setStatus('connected');
    });

    socket.on('connect_error', () => {
      this.setStatus('offline');
    });

    socket.on('disconnect', () => {
      if (this.status === 'connected') {
        this.setStatus('offline');
      }
      if (this.room) {
        this.room = null;
        this.callbacks.onRoomUpdated(null);
      }
    });

    socket.on('room:updated', (room: RoomSnapshot) => {
      this.room = room;
      this.callbacks.onRoomUpdated(room);
    });

    socket.on('room:playerJoined', (data: { id: string; name: string }) => {
      this.callbacks.onPlayerJoined(data.name);
    });

    socket.on('room:playerLeft', (data: { id: string; name: string }) => {
      this.callbacks.onPlayerLeft(data.id, data.name);
    });

    socket.on('race:started', (data: { seed: number; weather: WeatherType }) => {
      this.callbacks.onRaceStarted(data.seed, data.weather);
    });

    socket.on('player:moved', (state: PlayerNetState) => {
      this.callbacks.onRemoteState(state);
    });

    socket.on('room:leaderboard', (board: PlayerPublicInfo[]) => {
      this.callbacks.onLeaderboard(board);
    });
  }

  public createRoom(
    name: string,
    color: CarColorId,
    weather: WeatherType,
  ): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!this.socket || !this.socket.connected) {
        resolve({ ok: false, error: 'Server is offline. Try Solo mode.' });
        return;
      }
      this.socket.emit(
        'room:create',
        { name, color, weather },
        (res: { ok: boolean; room?: RoomSnapshot; error?: string }) => {
          if (res.ok && res.room) {
            this.room = res.room;
            this.callbacks.onRoomUpdated(res.room);
          }
          resolve({ ok: res.ok, error: res.error });
        },
      );
    });
  }

  public joinRoom(
    code: string,
    name: string,
    color: CarColorId,
  ): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!this.socket || !this.socket.connected) {
        resolve({ ok: false, error: 'Server is offline. Try Solo mode.' });
        return;
      }
      this.socket.emit(
        'room:join',
        { code, name, color },
        (res: { ok: boolean; room?: RoomSnapshot; error?: string }) => {
          if (res.ok && res.room) {
            this.room = res.room;
            this.callbacks.onRoomUpdated(res.room);
          }
          resolve({ ok: res.ok, error: res.error });
        },
      );
    });
  }

  public setWeather(weather: WeatherType): void {
    this.socket?.emit('room:weather', { weather });
  }

  public startRace(): void {
    this.socket?.emit('room:start');
  }

  public leaveRoom(): void {
    if (this.socket && this.room) {
      this.socket.emit('room:leave');
    }
    this.room = null;
    this.callbacks.onRoomUpdated(null);
  }

  public sendState(state: Omit<PlayerNetState, 'id'>): void {
    if (!this.socket || !this.socket.connected || !this.room) return;
    this.socket.emit('player:state', state);
  }

  public dispose(): void {
    this.leaveRoom();
    this.socket?.disconnect();
    this.socket = null;
  }
}
