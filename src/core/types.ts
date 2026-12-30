export type GameMode = 'solo' | 'multi';

export type WeatherType = 'clear' | 'rain' | 'fog';

export type QualityLevel = 'low' | 'medium' | 'high';

export type CameraMode = 'chase' | 'bumper' | 'overhead';

export type GameScreen =
  | 'loading'
  | 'menu'
  | 'lobby'
  | 'playing'
  | 'paused'
  | 'gameover';

export type CarColorId =
  | 'crimson'
  | 'cyan'
  | 'amber'
  | 'pearl'
  | 'violet'
  | 'emerald';

export interface CarColorOption {
  id: CarColorId;
  label: string;
  hex: number;
  css: string;
  accentHex: number;
}

export interface UserSettings {
  quality: QualityLevel;
  volume: number; // 0..1
  muted: boolean;
  playerName: string;
  carColor: CarColorId;
  weather: WeatherType;
}

export interface HudSnapshot {
  speedKmh: number;
  score: number;
  distance: number;
  combo: number;
  comboTimerRatio: number; // 0..1
  lives: number;
  maxLives: number;
  boost: number; // 0..100
  isBoosting: boolean;
  engineOn: boolean;
  cameraMode: CameraMode;
  weather: WeatherType;
  invulnerable: boolean;
  fps: number;
  nearMisses: number;
  maxCombo: number;
  difficultyLevel: number;
}

export interface GameOverStats {
  score: number;
  bestScore: number;
  isNewBest: boolean;
  distance: number;
  nearMisses: number;
  maxCombo: number;
}

export interface PlayerPublicInfo {
  id: string;
  name: string;
  color: CarColorId;
  isHost: boolean;
  score: number;
  distance: number;
  alive: boolean;
}

export interface PlayerNetState {
  id: string;
  x: number;
  lane: number;
  zOffset: number; // distance travelled relative to start (for longitudinal sync / ranking)
  speedKmh: number;
  steer: number;
  braking: boolean;
  boosting: boolean;
  invulnerable: boolean;
  score: number;
  distance: number;
  alive: boolean;
}

export interface RoomSnapshot {
  code: string;
  seed: number;
  weather: WeatherType;
  started: boolean;
  hostId: string;
  players: PlayerPublicInfo[];
}

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'offline';
