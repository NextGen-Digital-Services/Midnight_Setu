import type { CarColorOption, QualityLevel, WeatherType } from './types';

// Geometry & Road Constants (1 world unit = 1 metre)
export const LANE_COUNT = 4;
export const LANE_WIDTH = 3.5;
export const ROAD_WIDTH = LANE_COUNT * LANE_WIDTH; // 14 units
export const SHOULDER_WIDTH = 1.6;
export const DECK_WIDTH = ROAD_WIDTH + SHOULDER_WIDTH * 2; // 17.2 units

// Lane center X positions from left (-X) to right (+X)
export const LANE_CENTERS: readonly number[] = [
  -5.25,
  -1.75,
  1.75,
  5.25,
];

// Player bounds inside rails
export const PLAYER_HALF_WIDTH = 0.96;
export const PLAYER_HALF_LENGTH = 2.25;
export const PLAYER_MAX_X = ROAD_WIDTH * 0.5 + SHOULDER_WIDTH * 0.35 - PLAYER_HALF_WIDTH;

// Speed Rules (km/h & m/s)
export const START_SPEED_KMH = 60;
export const MIN_SPEED_KMH = 32;
export const MAX_SPEED_KMH = 220;
export const BOOST_SPEED_KMH = 260;
export const KMH_TO_MS = 1 / 3.6;

// Acceleration / Braking (km/h per second)
export const AUTO_ACCEL_KMH_S = 14;
export const MANUAL_ACCEL_KMH_S = 44;
export const BRAKE_DECEL_KMH_S = 115;
export const COAST_DECEL_KMH_S = 18;
export const BOOST_ACCEL_KMH_S = 110;

// Boost Meter Rules
export const BOOST_MAX = 100;
export const BOOST_START = 75;
export const BOOST_DRAIN_PER_S = 25;
export const BOOST_NEAR_MISS_REFILL = 15;

// Near Miss & Combo Rules
export const NEAR_MISS_GAP = 1.2; // units from traffic car edge without touching
export const COMBO_MAX = 5;
export const COMBO_RESET_TIME = 3.0; // seconds without near miss
export const NEAR_MISS_BASE_POINTS = 100;

// Lives & Hit Rules
export const MAX_LIVES = 3;
export const HIT_SPEED_FACTOR = 0.5;
export const INVULNERABLE_DURATION = 2.0;

// Difficulty Scaling
export const DIFFICULTY_STEP_METERS = 500;

// Endless Bridge Segment Pooling
export const BRIDGE_SEGMENT_LENGTH = 48;
export const BRIDGE_SEGMENT_COUNT = 11; // ~528 m visible span
export const BRIDGE_RECYCLE_BEHIND = 64;
export const PYLON_INTERVAL_SEGMENTS = 5; // Majestic cable-stayed towers every 240 m

// Traffic Pooling
export const TRAFFIC_POOL_SIZE = 34;
export const TRAFFIC_SPAWN_Z = -340;
export const TRAFFIC_DESPAWN_Z = 42;

// Multiplayer
export const MP_SEND_RATE_HZ = 15;
export const MP_SEND_INTERVAL_S = 1 / MP_SEND_RATE_HZ;
export const MP_MAX_PLAYERS = 4;

// Car Color Palette
export const CAR_COLORS: readonly CarColorOption[] = [
  { id: 'crimson', label: 'Crimson Pulse', hex: 0xd92646, css: '#d92646', accentHex: 0xff5e78 },
  { id: 'cyan', label: 'Electric Teal', hex: 0x0ea5c6, css: '#0ea5c6', accentHex: 0x00f0ff },
  { id: 'amber', label: 'Setu Gold', hex: 0xe68a19, css: '#e68a19', accentHex: 0xffcf56 },
  { id: 'pearl', label: 'Pearl Silver', hex: 0xc9d4e3, css: '#c9d4e3', accentHex: 0x7dd3fc },
  { id: 'violet', label: 'Midnight Violet', hex: 0x7c3aed, css: '#7c3aed', accentHex: 0xc084fc },
  { id: 'emerald', label: 'Coastal Jade', hex: 0x10b981, css: '#10b981', accentHex: 0x6ee7b7 },
];

export const DEFAULT_CAR_COLOR = CAR_COLORS[0];

export function getCarColor(id: string): CarColorOption {
  return CAR_COLORS.find((c) => c.id === id) ?? DEFAULT_CAR_COLOR;
}

export interface WeatherPreset {
  fogColor: number;
  fogDensity: number;
  skyTop: number;
  skyHorizon: number;
  moonOpacity: number;
  starOpacity: number;
  roadRoughness: number;
  roadMetalness: number;
  roadEnvIntensity: number;
  gripFactor: number;
  ambientIntensity: number;
  rainOpacity: number;
  lampGlowStrength: number;
  exposure: number;
}

export const WEATHER_PRESETS: Record<WeatherType, WeatherPreset> = {
  clear: {
    fogColor: 0x091326,
    fogDensity: 0.0033,
    skyTop: 0x030712,
    skyHorizon: 0x122645,
    moonOpacity: 1.0,
    starOpacity: 1.0,
    roadRoughness: 0.66,
    roadMetalness: 0.22,
    roadEnvIntensity: 0.6,
    gripFactor: 1.0,
    ambientIntensity: 0.95,
    rainOpacity: 0,
    lampGlowStrength: 1.0,
    exposure: 1.12,
  },
  rain: {
    fogColor: 0x0b1526,
    fogDensity: 0.0046,
    skyTop: 0x040914,
    skyHorizon: 0x152942,
    moonOpacity: 0.42,
    starOpacity: 0.22,
    roadRoughness: 0.32,
    roadMetalness: 0.42,
    roadEnvIntensity: 0.92,
    gripFactor: 0.66,
    ambientIntensity: 1.0,
    rainOpacity: 0.36,
    lampGlowStrength: 1.25,
    exposure: 1.06,
  },
  fog: {
    fogColor: 0x1b2738,
    fogDensity: 0.0115,
    skyTop: 0x0b1220,
    skyHorizon: 0x2a3b52,
    moonOpacity: 0.22,
    starOpacity: 0.08,
    roadRoughness: 0.42,
    roadMetalness: 0.36,
    roadEnvIntensity: 0.9,
    gripFactor: 0.88,
    ambientIntensity: 1.18,
    rainOpacity: 0,
    lampGlowStrength: 1.45,
    exposure: 1.06,
  },
};

export interface QualityPreset {
  maxPixelRatio: number;
  useBloom: boolean;
  bloomScale: number;
  bloomStrength: number;
  rainCount: number;
  sparkCount: number;
  sprayCount: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    maxPixelRatio: 1.0,
    useBloom: false,
    bloomScale: 0.5,
    bloomStrength: 0,
    rainCount: 380,
    sparkCount: 40,
    sprayCount: 32,
  },
  medium: {
    maxPixelRatio: 1.5,
    useBloom: true,
    bloomScale: 0.5,
    bloomStrength: 0.34,
    rainCount: 720,
    sparkCount: 72,
    sprayCount: 64,
  },
  high: {
    maxPixelRatio: 2.0,
    useBloom: true,
    bloomScale: 0.65,
    bloomStrength: 0.42,
    rainCount: 1200,
    sparkCount: 110,
    sprayCount: 96,
  },
};
