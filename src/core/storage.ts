import type { CarColorId, QualityLevel, UserSettings, WeatherType } from './types';
import { CAR_COLORS } from './constants';

const BEST_SCORE_KEY = 'midnight_setu_best_score_v1';
const SETTINGS_KEY = 'midnight_setu_settings_v1';

const VALID_COLORS = new Set<string>(CAR_COLORS.map((c) => c.id));
const VALID_WEATHERS = new Set<string>(['clear', 'rain', 'fog']);
const VALID_QUALITIES = new Set<string>(['low', 'medium', 'high']);

export function detectDefaultQuality(): QualityLevel {
  if (typeof window === 'undefined') return 'medium';
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (isTouch || cores <= 4) return 'medium';
  return 'high';
}

export function getDefaultSettings(): UserSettings {
  return {
    quality: detectDefaultQuality(),
    volume: 0.75,
    muted: false,
    playerName: 'Driver',
    carColor: 'crimson',
    weather: 'clear',
  };
}

export function loadBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveBestScore(score: number): void {
  try {
    const safe = Math.max(0, Math.floor(score));
    window.localStorage.setItem(BEST_SCORE_KEY, String(safe));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function loadSettings(): UserSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;

    const quality =
      typeof parsed.quality === 'string' && VALID_QUALITIES.has(parsed.quality)
        ? (parsed.quality as QualityLevel)
        : defaults.quality;

    const weather =
      typeof parsed.weather === 'string' && VALID_WEATHERS.has(parsed.weather)
        ? (parsed.weather as WeatherType)
        : defaults.weather;

    const carColor =
      typeof parsed.carColor === 'string' && VALID_COLORS.has(parsed.carColor)
        ? (parsed.carColor as CarColorId)
        : defaults.carColor;

    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : defaults.volume;

    const muted = typeof parsed.muted === 'boolean' ? parsed.muted : defaults.muted;

    const playerName =
      typeof parsed.playerName === 'string' && parsed.playerName.trim().length > 0
        ? parsed.playerName.trim().slice(0, 14)
        : defaults.playerName;

    return { quality, weather, carColor, volume, muted, playerName };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}
