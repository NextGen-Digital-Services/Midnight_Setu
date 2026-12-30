import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SoundEngine } from '../core/audio';
import {
  AUTO_ACCEL_KMH_S,
  BOOST_ACCEL_KMH_S,
  BOOST_DRAIN_PER_S,
  BOOST_MAX,
  BOOST_NEAR_MISS_REFILL,
  BOOST_SPEED_KMH,
  BOOST_START,
  BRAKE_DECEL_KMH_S,
  COAST_DECEL_KMH_S,
  COMBO_MAX,
  COMBO_RESET_TIME,
  DIFFICULTY_STEP_METERS,
  HIT_SPEED_FACTOR,
  INVULNERABLE_DURATION,
  KMH_TO_MS,
  LANE_CENTERS,
  MANUAL_ACCEL_KMH_S,
  MAX_LIVES,
  MAX_SPEED_KMH,
  MIN_SPEED_KMH,
  MP_SEND_INTERVAL_S,
  NEAR_MISS_BASE_POINTS,
  PLAYER_HALF_LENGTH,
  PLAYER_HALF_WIDTH,
  PLAYER_MAX_X,
  QUALITY_PRESETS,
  START_SPEED_KMH,
  WEATHER_PRESETS,
  getCarColor,
} from '../core/constants';
import { loadBestScore, saveBestScore } from '../core/storage';
import type {
  CameraMode,
  CarColorId,
  GameMode,
  GameOverStats,
  GameScreen,
  HudSnapshot,
  PlayerNetState,
  PlayerPublicInfo,
  QualityLevel,
  UserSettings,
  WeatherType,
} from '../core/types';
import { buildHeroCar, type CarRig } from './carBuilder';
import { ParticleSystem } from './particles';
import {
  createGlowTexture,
  createHeadlightBeamTexture,
  createNightEnvMap,
  createShadowTexture,
} from './textures';
import { TrafficManager } from './traffic';
import { SeaBridgeWorld } from './world';

interface RemoteCarEntry {
  id: string;
  name: string;
  color: CarColorId;
  rig: CarRig;
  tagEl: HTMLDivElement;
  currentX: number;
  targetX: number;
  currentZ: number;
  targetDistance: number;
  targetSpeedKmh: number;
  targetSteer: number;
  braking: boolean;
  boosting: boolean;
  invulnerable: boolean;
  alive: boolean;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onGameOver: (stats: GameOverStats) => void;
  onCallout: (text: string, kind: 'nearmiss' | 'level' | 'hit') => void;
  onToast: (message: string, warn?: boolean) => void;
  onQualityAutoLowered: (quality: QualityLevel) => void;
  onSendNetState: (state: Omit<PlayerNetState, 'id'>) => void;
  onScreenChangeRequested: (screen: GameScreen) => void;
  onMuteChanged: (muted: boolean) => void;
}

const CAMERA_ORDER: readonly CameraMode[] = ['chase', 'bumper', 'overhead'];

interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  boost: boolean;
  horn: boolean;
  touchLeft: boolean;
  touchRight: boolean;
  touchBrake: boolean;
  touchBoost: boolean;
}

interface SpeedLine {
  angle: number;
  radius: number;
  speed: number;
  len: number;
}

export class GameEngine {
  private container: HTMLElement;
  private speedCanvas: HTMLCanvasElement;
  private speedCtx: CanvasRenderingContext2D;
  private fxEl: HTMLElement;
  private nameTagsLayer: HTMLElement;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  private world: SeaBridgeWorld;
  private traffic: TrafficManager;
  private particles: ParticleSystem;
  private playerRig: CarRig;
  private shadowTex: THREE.CanvasTexture;
  private beamTex: THREE.CanvasTexture;
  private glowTex: THREE.CanvasTexture;
  private remoteCars = new Map<string, RemoteCarEntry>();

  public readonly audio = new SoundEngine();
  private callbacks: EngineCallbacks;

  // Game state
  private screen: GameScreen = 'loading';
  private mode: GameMode = 'solo';
  private weather: WeatherType = 'clear';
  private quality: QualityLevel = 'high';
  private cameraMode: CameraMode = 'chase';
  private bestScore = 0;

  private engineOn = true;
  private playerX = LANE_CENTERS[1];
  private lateralVel = 0;
  private speedKmh = START_SPEED_KMH;
  private distance = 0;
  private score = 0;
  private boost = BOOST_START;
  private isBoosting = false;
  private combo = 1;
  private comboTimer = 0;
  private maxCombo = 1;
  private nearMisses = 0;
  private lives = MAX_LIVES;
  private invulnTimer = 0;
  private lastDifficultyLevel = 0;
  private hitFlashTimer = 0;
  private shakeIntensity = 0;
  private isTouchDevice = false;

  // Timing & perf
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private netSendTimer = 0;
  private fpsSamples = 0;
  private fpsAccumTime = 0;
  private currentFps = 60;
  private lowFpsDuration = 0;
  private speedLines: SpeedLine[] = [];

  // Reused scratch objects (zero allocations in game loop)
  private readonly projVec = new THREE.Vector3();
  private readonly camTargetPos = new THREE.Vector3();
  private readonly camLookAt = new THREE.Vector3();
  private readonly hudSnapshot: HudSnapshot;

  private input: InputState = {
    left: false,
    right: false,
    up: false,
    down: false,
    boost: false,
    horn: false,
    touchLeft: false,
    touchRight: false,
    touchBrake: false,
    touchBoost: false,
  };

  private readonly onResizeBound = () => this.handleResize();
  private readonly onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
  private readonly onKeyUpBound = (e: KeyboardEvent) => this.handleKeyUp(e);
  private readonly onBlurBound = () => this.clearInputs();
  private readonly onVisibilityBound = () => {
    if (document.hidden && this.screen === 'playing') {
      this.clearInputs();
      this.callbacks.onScreenChangeRequested('paused');
    }
  };

  constructor(
    container: HTMLElement,
    speedCanvas: HTMLCanvasElement,
    fxEl: HTMLElement,
    nameTagsLayer: HTMLElement,
    settings: UserSettings,
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.speedCanvas = speedCanvas;
    this.speedCtx = speedCanvas.getContext('2d')!;
    this.fxEl = fxEl;
    this.nameTagsLayer = nameTagsLayer;
    this.callbacks = callbacks;

    this.weather = settings.weather;
    this.quality = settings.quality;
    this.bestScore = loadBestScore();
    this.isTouchDevice = window.matchMedia?.('(pointer: coarse)').matches ?? false;

    this.audio.setVolume(settings.volume);
    this.audio.setMuted(settings.muted);

    this.hudSnapshot = {
      speedKmh: START_SPEED_KMH,
      score: 0,
      distance: 0,
      combo: 1,
      comboTimerRatio: 0,
      lives: MAX_LIVES,
      maxLives: MAX_LIVES,
      boost: BOOST_START,
      isBoosting: false,
      engineOn: true,
      cameraMode: this.cameraMode,
      weather: this.weather,
      invulnerable: false,
      fps: 60,
      nearMisses: 0,
      maxCombo: 1,
      difficultyLevel: 0,
    };

    // --- Three.js Renderer ---
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = WEATHER_PRESETS[this.weather].exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.environment = createNightEnvMap(this.renderer);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.2, 650);
    this.camera.position.set(this.playerX, 3.3, 7.6);
    this.camera.lookAt(this.playerX, 1.1, -24);

    // Shared procedural textures
    this.shadowTex = createShadowTexture();
    this.beamTex = createHeadlightBeamTexture();
    this.glowTex = createGlowTexture('rgba(255,255,255,0.9)', 'rgba(255,255,255,0.22)');

    // Build World, Traffic, Particles, Player Car
    this.world = new SeaBridgeWorld(this.scene);
    this.world.applyWeather(this.weather);
    this.world.applyQuality(this.quality);

    this.traffic = new TrafficManager(this.shadowTex, this.beamTex, 48201);
    this.scene.add(this.traffic.group);

    this.particles = new ParticleSystem(this.glowTex);
    this.particles.applyQuality(this.quality);
    this.scene.add(this.particles.group);

    const colorOpt = getCarColor(settings.carColor);
    this.playerRig = buildHeroCar(
      colorOpt.hex,
      colorOpt.accentHex,
      this.shadowTex,
      this.beamTex,
      this.glowTex,
      true,
    );
    this.playerRig.root.position.set(this.playerX, 0, 0);
    this.scene.add(this.playerRig.root);

    // Speed lines pre-seeded pool
    for (let i = 0; i < 48; i++) {
      this.speedLines.push({
        angle: Math.random() * Math.PI * 2,
        radius: 0.22 + Math.random() * 0.68,
        speed: 0.8 + Math.random() * 1.4,
        len: 0.08 + Math.random() * 0.14,
      });
    }

    this.traffic.reset(Date.now() >>> 0);
    this.setupPostProcessing();
    this.handleResize();

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);

    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private setupPostProcessing(): void {
    const preset = QUALITY_PRESETS[this.quality];
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    if (!preset.useBloom) {
      this.composer = null;
      this.bloomPass = null;
      return;
    }

    const composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * preset.bloomScale)), Math.max(1, Math.floor(h * preset.bloomScale))),
      preset.bloomStrength,
      0.48,
      0.92,
    );
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);

    this.composer = composer;
    this.bloomPass = bloomPass;
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const preset = QUALITY_PRESETS[this.quality];
    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio, 2);

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    if (this.composer && this.bloomPass) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      this.bloomPass.setSize(
        Math.max(1, Math.floor(w * preset.bloomScale)),
        Math.max(1, Math.floor(h * preset.bloomScale)),
      );
    }

    this.speedCanvas.width = w;
    this.speedCanvas.height = h;
  }

  public setScreen(screen: GameScreen): void {
    this.screen = screen;
    if (screen !== 'playing') {
      this.clearInputs();
      this.audio.setHorn(false);
    }
    this.emitHud();
  }

  public getBestScore(): number {
    return this.bestScore;
  }

  public resetBestScore(): void {
    this.bestScore = 0;
    saveBestScore(0);
  }

  public applySettings(settings: UserSettings): void {
    this.audio.setVolume(settings.volume);
    this.audio.setMuted(settings.muted);
    this.setCarColor(settings.carColor);
    this.setWeather(settings.weather);
    this.setQuality(settings.quality);
  }

  public setCarColor(colorId: CarColorId): void {
    const opt = getCarColor(colorId);
    this.playerRig.bodyMaterial.color.setHex(opt.hex);
    if (this.playerRig.underglowMaterial) {
      this.playerRig.underglowMaterial.color.setHex(opt.accentHex);
    }
  }

  public setWeather(weather: WeatherType): void {
    this.weather = weather;
    this.world.applyWeather(weather);
    this.renderer.toneMappingExposure = WEATHER_PRESETS[weather].exposure;
  }

  public setQuality(quality: QualityLevel): void {
    if (this.quality === quality && this.composer !== null === QUALITY_PRESETS[quality].useBloom) {
      return;
    }
    this.quality = quality;
    this.world.applyQuality(quality);
    this.particles.applyQuality(quality);
    this.setupPostProcessing();
    this.handleResize();
    this.lowFpsDuration = 0;
  }

  public cycleCamera(): void {
    const idx = CAMERA_ORDER.indexOf(this.cameraMode);
    this.cameraMode = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    this.emitHud();
  }

  public toggleMute(): boolean {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    this.callbacks.onMuteChanged(next);
    return next;
  }

  public toggleEngine(): void {
    if (this.screen !== 'playing') return;
    this.engineOn = !this.engineOn;
    if (this.engineOn) {
      this.audio.playIgnition();
      this.callbacks.onCallout('IGNITION', 'level');
    } else {
      this.isBoosting = false;
    }
    this.emitHud();
  }

  public setTouchControl(control: 'left' | 'right' | 'brake' | 'boost', active: boolean): void {
    if (active) this.audio.unlock();
    if (control === 'left') this.input.touchLeft = active;
    else if (control === 'right') this.input.touchRight = active;
    else if (control === 'brake') this.input.touchBrake = active;
    else if (control === 'boost') this.input.touchBoost = active;
  }

  public startRun(mode: GameMode, weather: WeatherType, seed?: number): void {
    this.audio.unlock();
    this.audio.playIgnition();

    this.mode = mode;
    this.setWeather(weather);

    // Choose initial spawn lane (in solo center-left; clear deterministic seed)
    this.playerX = LANE_CENTERS[1];
    this.lateralVel = 0;
    this.speedKmh = START_SPEED_KMH;
    this.distance = 0;
    this.score = 0;
    this.boost = BOOST_START;
    this.isBoosting = false;
    this.combo = 1;
    this.comboTimer = 0;
    this.maxCombo = 1;
    this.nearMisses = 0;
    this.lives = MAX_LIVES;
    this.invulnTimer = 0;
    this.lastDifficultyLevel = 0;
    this.hitFlashTimer = 0;
    this.shakeIntensity = 0;
    this.engineOn = true;
    this.lowFpsDuration = 0;
    this.netSendTimer = 0;
    this.hudTimer = 0;

    this.playerRig.root.position.set(this.playerX, 0, 0);
    this.playerRig.root.visible = true;
    this.playerRig.bodyMaterial.emissive.setHex(0x000000);
    this.playerRig.bodyMaterial.emissiveIntensity = 0;
    this.playerRig.bodyGroup.rotation.set(0, 0, 0);

    const runSeed = typeof seed === 'number' ? seed : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    this.traffic.reset(runSeed);

    this.screen = 'playing';
    this.emitHud();
  }

  public syncRoomPlayers(players: PlayerPublicInfo[], selfId: string | null): void {
    const keepIds = new Set<string>();
    for (const p of players) {
      if (p.id === selfId) continue;
      keepIds.add(p.id);

      const existing = this.remoteCars.get(p.id);
      if (existing) {
        existing.name = p.name;
        existing.color = p.color;
        const c = getCarColor(p.color);
        existing.rig.bodyMaterial.color.setHex(c.hex);
        const nameSpan = existing.tagEl.querySelector('.remote-nametag__name');
        if (nameSpan) nameSpan.textContent = p.name;
        continue;
      }

      const colorOpt = getCarColor(p.color);
      const rig = buildHeroCar(
        colorOpt.hex,
        colorOpt.accentHex,
        this.shadowTex,
        this.beamTex,
        this.glowTex,
        false,
      );
      const spawnLaneX = LANE_CENTERS[(this.remoteCars.size + 2) % LANE_CENTERS.length];
      rig.root.position.set(spawnLaneX, 0, -8);
      this.scene.add(rig.root);

      const tagEl = document.createElement('div');
      tagEl.className = 'remote-nametag';
      const dot = document.createElement('span');
      dot.className = 'remote-nametag__dot';
      dot.style.background = colorOpt.css;
      const nameSpan = document.createElement('span');
      nameSpan.className = 'remote-nametag__name';
      nameSpan.textContent = p.name;
      tagEl.append(dot, nameSpan);
      tagEl.style.display = 'none';
      this.nameTagsLayer.appendChild(tagEl);

      this.remoteCars.set(p.id, {
        id: p.id,
        name: p.name,
        color: p.color,
        rig,
        tagEl,
        currentX: spawnLaneX,
        targetX: spawnLaneX,
        currentZ: -8,
        targetDistance: 0,
        targetSpeedKmh: START_SPEED_KMH,
        targetSteer: 0,
        braking: false,
        boosting: false,
        invulnerable: false,
        alive: p.alive,
      });
    }

    for (const [id, entry] of this.remoteCars.entries()) {
      if (!keepIds.has(id)) {
        this.scene.remove(entry.rig.root);
        entry.tagEl.remove();
        this.remoteCars.delete(id);
      }
    }
  }

  public removeRemotePlayer(id: string): void {
    const entry = this.remoteCars.get(id);
    if (!entry) return;
    this.scene.remove(entry.rig.root);
    entry.tagEl.remove();
    this.remoteCars.delete(id);
  }

  public clearRemotePlayers(): void {
    for (const entry of this.remoteCars.values()) {
      this.scene.remove(entry.rig.root);
      entry.tagEl.remove();
    }
    this.remoteCars.clear();
  }

  public applyRemoteState(state: PlayerNetState): void {
    const entry = this.remoteCars.get(state.id);
    if (!entry) return;
    entry.targetX = state.x;
    entry.targetDistance = state.distance;
    entry.targetSpeedKmh = state.speedKmh;
    entry.targetSteer = state.steer;
    entry.braking = state.braking;
    entry.boosting = state.boosting;
    entry.invulnerable = state.invulnerable;
    entry.alive = state.alive;
  }

  private clearInputs(): void {
    this.input.left = false;
    this.input.right = false;
    this.input.up = false;
    this.input.down = false;
    this.input.boost = false;
    this.input.horn = false;
    this.input.touchLeft = false;
    this.input.touchRight = false;
    this.input.touchBrake = false;
    this.input.touchBoost = false;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    const code = e.code;
    if (
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    this.audio.unlock();

    if (e.repeat) return;

    if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = true;
    else if (code === 'KeyD' || code === 'ArrowRight') this.input.right = true;
    else if (code === 'KeyW' || code === 'ArrowUp') this.input.up = true;
    else if (code === 'KeyS' || code === 'ArrowDown') this.input.down = true;
    else if (code === 'Space') this.input.boost = true;
    else if (code === 'KeyH') {
      this.input.horn = true;
      if (this.screen === 'playing') this.audio.setHorn(true);
    } else if (code === 'KeyC') {
      if (this.screen === 'playing') this.cycleCamera();
    } else if (code === 'KeyM') {
      this.toggleMute();
    } else if (code === 'KeyI') {
      if (this.screen === 'playing') this.toggleEngine();
    } else if (code === 'KeyP' || code === 'Escape') {
      if (this.screen === 'playing') {
        this.callbacks.onScreenChangeRequested('paused');
      } else if (this.screen === 'paused') {
        this.callbacks.onScreenChangeRequested('playing');
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = false;
    else if (code === 'KeyD' || code === 'ArrowRight') this.input.right = false;
    else if (code === 'KeyW' || code === 'ArrowUp') this.input.up = false;
    else if (code === 'KeyS' || code === 'ArrowDown') this.input.down = false;
    else if (code === 'Space') this.input.boost = false;
    else if (code === 'KeyH') {
      this.input.horn = false;
      this.audio.setHorn(false);
    }
  }

  private readonly loop = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    // Rolling FPS meter & adaptive quality downgrader
    this.fpsSamples++;
    this.fpsAccumTime += rawDt;
    if (this.fpsAccumTime >= 0.5) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAccumTime);
      this.fpsSamples = 0;
      this.fpsAccumTime = 0;

      if (this.screen === 'playing' && this.currentFps < 28 && this.quality !== 'low') {
        this.lowFpsDuration += 0.5;
        if (this.lowFpsDuration >= 3.5) {
          const nextQuality: QualityLevel = this.quality === 'high' ? 'medium' : 'low';
          this.setQuality(nextQuality);
          this.callbacks.onQualityAutoLowered(nextQuality);
          this.callbacks.onToast(`Graphics auto-adjusted to ${nextQuality.toUpperCase()} for smoothness`, true);
        }
      } else {
        this.lowFpsDuration = 0;
      }
    }

    if (this.screen === 'playing') {
      this.stepPlaying(dt);
    } else if (this.screen === 'paused') {
      // Hold frame frozen & quiet audio
      this.audio.update(0, false, false, false, this.weather);
      this.updateSpeedLines(0, false);
    } else {
      // Cinematic live attract drive behind Loading / Menu / Lobby / Game Over
      this.stepAttract(dt);
    }

    // Render frame
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  };

  private stepAttract(dt: number): void {
    const cruiseDz = 72 * KMH_TO_MS * dt;
    this.world.update(dt, cruiseDz);
    this.traffic.updateAttract(dt, cruiseDz);
    this.particles.update(dt, this.playerX, cruiseDz, this.weather === 'rain', 0.35);

    // Subtle weaving sway on player car in menu backdrop
    const menuX = Math.sin(this.elapsed * 0.42) * 2.8;
    this.playerRig.root.position.set(menuX, 0, 0);
    this.playerRig.root.visible = true;
    this.playerRig.bodyGroup.rotation.z = -Math.cos(this.elapsed * 0.42) * 0.04;
    if (this.playerRig.flameLeft && this.playerRig.flameRight) {
      this.playerRig.flameLeft.visible = false;
      this.playerRig.flameRight.visible = false;
    }

    const wheelSpin = cruiseDz / 0.36;
    for (let i = 0; i < this.playerRig.wheels.length; i++) {
      this.playerRig.wheels[i].rotation.x -= wheelSpin;
    }

    this.world.updatePlayerLightX(menuX, false);

    // Sweeping dramatic hero camera behind & slightly offset
    this.camera.fov += (58 - this.camera.fov) * Math.min(1, dt * 4);
    this.camera.updateProjectionMatrix();
    const orbitX = menuX + Math.sin(this.elapsed * 0.25) * 2.2;
    this.camera.position.set(orbitX, 3.05, 7.2);
    this.camera.lookAt(menuX * 0.35, 1.35, -22);

    this.audio.update(0, false, false, false, this.weather);
    this.updateSpeedLines(0, false);
    this.fxEl.className = '';
  }

  private stepPlaying(dt: number): void {
    const steerInput =
      (this.input.right || this.input.touchRight ? 1 : 0) -
      (this.input.left || this.input.touchLeft ? 1 : 0);
    const gasHeld = this.input.up || this.isTouchDevice;
    const brakeHeld = this.input.down || this.input.touchBrake;
    const boostHeld = this.input.boost || this.input.touchBoost;

    // Boost logic: drains 25/s, works while engine is ON and boost > 0
    if (this.engineOn && boostHeld && this.boost > 0.5 && !brakeHeld) {
      this.isBoosting = true;
      this.boost = Math.max(0, this.boost - BOOST_DRAIN_PER_S * dt);
    } else {
      this.isBoosting = false;
    }

    // Speed integration
    if (!this.engineOn) {
      this.speedKmh = Math.max(0, this.speedKmh - 38 * dt);
    } else if (this.isBoosting) {
      this.speedKmh = Math.min(BOOST_SPEED_KMH, this.speedKmh + BOOST_ACCEL_KMH_S * dt);
    } else if (brakeHeld) {
      this.speedKmh = Math.max(MIN_SPEED_KMH, this.speedKmh - BRAKE_DECEL_KMH_S * dt);
    } else if (gasHeld) {
      const targetMax = MAX_SPEED_KMH;
      if (this.speedKmh < targetMax) {
        this.speedKmh = Math.min(targetMax, this.speedKmh + MANUAL_ACCEL_KMH_S * dt);
      } else {
        this.speedKmh = Math.max(targetMax, this.speedKmh - COAST_DECEL_KMH_S * 1.8 * dt);
      }
    } else {
      // Gentle cruise-in acceleration up to 105 km/h so driving feels lively immediately
      if (this.speedKmh < 105) {
        this.speedKmh = Math.min(105, this.speedKmh + AUTO_ACCEL_KMH_S * dt);
      } else {
        this.speedKmh = Math.max(105, this.speedKmh - COAST_DECEL_KMH_S * dt);
      }
    }

    // Weather-aware lateral grip (Rain feels noticeably slicker & slidey)
    const grip = WEATHER_PRESETS[this.weather].gripFactor;
    const speedSteerScale = 0.78 + Math.min(0.45, this.speedKmh / 260);
    const maxLatVel = 12.2 * speedSteerScale;
    const targetLatVel = steerInput * maxLatVel;
    const response = (steerInput !== 0 ? 10.5 : 12.5) * grip;
    this.lateralVel += (targetLatVel - this.lateralVel) * Math.min(1, response * dt);

    this.playerX += this.lateralVel * dt;
    if (this.playerX < -PLAYER_MAX_X) {
      this.playerX = -PLAYER_MAX_X;
      this.lateralVel = Math.max(0, this.lateralVel * -0.2);
    } else if (this.playerX > PLAYER_MAX_X) {
      this.playerX = PLAYER_MAX_X;
      this.lateralVel = Math.min(0, this.lateralVel * -0.2);
    }

    // Advance world & distance
    const speedMs = this.speedKmh * KMH_TO_MS;
    const dz = speedMs * dt;
    this.distance += dz;

    // Combo timer decay (resets after 3 s without a near miss)
    if (this.combo > 1) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 1;
        this.comboTimer = 0;
      }
    }

    // Distance score accumulates with active combo multiplier
    this.score += dz * this.combo;

    // Difficulty tier notification every 500 m
    const diffLevel = Math.floor(this.distance / DIFFICULTY_STEP_METERS);
    if (diffLevel > this.lastDifficultyLevel) {
      this.lastDifficultyLevel = diffLevel;
      this.callbacks.onCallout(`ZONE ${diffLevel + 1} · FASTER TRAFFIC`, 'level');
    }

    // Invulnerability countdown
    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }

    // Update world, traffic & particles
    this.world.update(dt, dz);
    this.world.updatePlayerLightX(this.playerX, this.isBoosting);

    const trafficEvents = this.traffic.update(
      dt,
      dz,
      this.playerX,
      PLAYER_HALF_WIDTH,
      PLAYER_HALF_LENGTH,
      this.distance,
      this.invulnTimer <= 0,
    );

    if (trafficEvents.collided) {
      this.handleCollision(trafficEvents.collisionX, trafficEvents.collisionZ);
    }
    if (trafficEvents.nearMissCount > 0) {
      for (let i = 0; i < trafficEvents.nearMissCount; i++) {
        this.handleNearMiss();
      }
    }

    this.particles.update(
      dt,
      this.playerX,
      dz,
      this.weather === 'rain',
      Math.min(1, this.speedKmh / 220),
    );

    // Animate player car visuals (keep car always visible; pulse emissive tint during invulnerability)
    this.playerRig.root.position.set(this.playerX, 0, 0);
    this.playerRig.root.visible = true;
    if (this.invulnTimer > 0) {
      const pulse = Math.floor(this.invulnTimer * 12) % 2 === 0;
      this.playerRig.bodyMaterial.emissive.setHex(pulse ? 0x00d9ff : 0x000000);
      this.playerRig.bodyMaterial.emissiveIntensity = pulse ? 0.55 : 0;
    } else if (this.playerRig.bodyMaterial.emissiveIntensity !== 0) {
      this.playerRig.bodyMaterial.emissive.setHex(0x000000);
      this.playerRig.bodyMaterial.emissiveIntensity = 0;
    }

    const targetRoll = -this.lateralVel * 0.014;
    const targetYaw = -this.lateralVel * 0.016;
    this.playerRig.bodyGroup.rotation.z += (targetRoll - this.playerRig.bodyGroup.rotation.z) * Math.min(1, dt * 14);
    this.playerRig.bodyGroup.rotation.y += (targetYaw - this.playerRig.bodyGroup.rotation.y) * Math.min(1, dt * 14);
    // Slight squat on boost, dive on brake
    const targetPitch = this.isBoosting ? 0.032 : brakeHeld ? -0.042 : 0;
    this.playerRig.bodyGroup.rotation.x += (targetPitch - this.playerRig.bodyGroup.rotation.x) * Math.min(1, dt * 10);

    // Brake light brightness
    this.playerRig.tailLightMaterial.emissiveIntensity = brakeHeld ? 6.0 : this.isBoosting ? 4.4 : 2.6;

    // Exhaust boost flame cones
    if (this.playerRig.flameLeft && this.playerRig.flameRight) {
      this.playerRig.flameLeft.visible = this.isBoosting;
      this.playerRig.flameRight.visible = this.isBoosting;
      if (this.isBoosting) {
        const flicker = 0.8 + Math.random() * 0.55;
        this.playerRig.flameLeft.scale.set(1, 1, flicker);
        this.playerRig.flameRight.scale.set(1, 1, flicker);
      }
    }

    // Wheel spin & front wheel steering pivot
    const spin = dz / 0.36;
    for (let i = 0; i < this.playerRig.wheels.length; i++) {
      this.playerRig.wheels[i].rotation.x -= spin;
    }
    const steerAngle = -steerInput * 0.28;
    for (let i = 0; i < this.playerRig.frontWheelPivots.length; i++) {
      this.playerRig.frontWheelPivots[i].rotation.y +=
        (steerAngle - this.playerRig.frontWheelPivots[i].rotation.y) * Math.min(1, dt * 16);
    }

    // Update remote multiplayer cars + projected name tags
    this.updateRemoteCars(dt);

    // Update camera (dynamic FOV + subtle shake)
    this.updateCamera(dt);

    // Screen vignette FX
    if (this.hitFlashTimer > 0) {
      this.fxEl.className = 'fx-hit';
    } else if (this.isBoosting) {
      this.fxEl.className = 'fx-boost';
    } else {
      this.fxEl.className = '';
    }

    // Speed lines overlay
    const speedRatio = Math.max(0, (this.speedKmh - 135) / (BOOST_SPEED_KMH - 135));
    this.updateSpeedLines(speedRatio, this.isBoosting);

    // Audio
    this.audio.update(this.speedKmh, true, this.engineOn, this.isBoosting, this.weather);

    // Multiplayer state broadcast at 15 Hz
    if (this.mode === 'multi') {
      this.netSendTimer += dt;
      if (this.netSendTimer >= MP_SEND_INTERVAL_S) {
        this.netSendTimer -= MP_SEND_INTERVAL_S;
        const lane = Math.max(0, Math.min(3, Math.round((this.playerX + 5.25) / 3.5)));
        this.callbacks.onSendNetState({
          x: this.playerX,
          lane,
          zOffset: this.distance,
          speedKmh: this.speedKmh,
          steer: steerInput,
          braking: brakeHeld,
          boosting: this.isBoosting,
          invulnerable: this.invulnTimer > 0,
          score: Math.round(this.score),
          distance: Math.round(this.distance),
          alive: this.lives > 0,
        });
      }
    }

    // Throttled DOM HUD push (~20 Hz for silky numbers with low DOM cost)
    this.hudTimer += dt;
    if (this.hudTimer >= 0.05) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private handleNearMiss(): void {
    this.nearMisses++;
    this.combo = Math.min(COMBO_MAX, this.combo + 1);
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    this.comboTimer = COMBO_RESET_TIME;
    this.boost = Math.min(BOOST_MAX, this.boost + BOOST_NEAR_MISS_REFILL);
    const bonus = NEAR_MISS_BASE_POINTS * this.combo;
    this.score += bonus;
    this.audio.playNearMiss(this.combo);
    this.callbacks.onCallout(`NEAR MISS +${bonus} · x${this.combo}`, 'nearmiss');
  }

  private handleCollision(hitX: number, hitZ: number): void {
    this.lives = Math.max(0, this.lives - 1);
    this.speedKmh = Math.max(MIN_SPEED_KMH, this.speedKmh * HIT_SPEED_FACTOR);
    this.invulnTimer = INVULNERABLE_DURATION;
    this.hitFlashTimer = 0.28;
    this.shakeIntensity = 0.65;
    this.isBoosting = false;
    this.combo = 1;
    this.comboTimer = 0;

    this.particles.emitSparks(hitX, 0.72, hitZ, 36);
    this.audio.playCrash();

    if (this.lives <= 0) {
      this.finishGame();
    } else {
      this.callbacks.onCallout(`IMPACT · ${this.lives} ${this.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`, 'hit');
    }
    this.emitHud();
  }

  private finishGame(): void {
    const finalScore = Math.round(this.score);
    const isNewBest = finalScore > this.bestScore;
    if (isNewBest) {
      this.bestScore = finalScore;
      saveBestScore(finalScore);
    }

    // Send final alive:false state in multiplayer
    if (this.mode === 'multi') {
      this.callbacks.onSendNetState({
        x: this.playerX,
        lane: 0,
        zOffset: this.distance,
        speedKmh: 0,
        steer: 0,
        braking: true,
        boosting: false,
        invulnerable: false,
        score: finalScore,
        distance: Math.round(this.distance),
        alive: false,
      });
    }

    this.playerRig.root.visible = true;
    this.playerRig.bodyMaterial.emissive.setHex(0x000000);
    this.playerRig.bodyMaterial.emissiveIntensity = 0;
    this.audio.setHorn(false);
    this.screen = 'gameover';
    this.clearInputs();

    this.callbacks.onGameOver({
      score: finalScore,
      bestScore: this.bestScore,
      isNewBest,
      distance: Math.round(this.distance),
      nearMisses: this.nearMisses,
      maxCombo: this.maxCombo,
    });
  }

  private updateRemoteCars(dt: number): void {
    if (this.remoteCars.size === 0) return;

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const lerpFactor = Math.min(1, dt * 11);

    for (const entry of this.remoteCars.values()) {
      // Relative longitudinal offset from player (ahead = negative Z)
      const relDist = this.distance - entry.targetDistance;
      const clampedZ = Math.max(-180, Math.min(35, relDist));

      entry.currentX += (entry.targetX - entry.currentX) * lerpFactor;
      entry.currentZ += (clampedZ - entry.currentZ) * lerpFactor;

      entry.rig.root.position.set(entry.currentX, 0, entry.currentZ);
      entry.rig.root.visible = entry.alive;
      if (entry.invulnerable) {
        const pulse = Math.floor(this.elapsed * 12) % 2 === 0;
        entry.rig.bodyMaterial.emissive.setHex(pulse ? 0x00d9ff : 0x000000);
        entry.rig.bodyMaterial.emissiveIntensity = pulse ? 0.45 : 0;
      } else if (entry.rig.bodyMaterial.emissiveIntensity !== 0) {
        entry.rig.bodyMaterial.emissive.setHex(0x000000);
        entry.rig.bodyMaterial.emissiveIntensity = 0;
      }

      entry.rig.bodyGroup.rotation.z +=
        (-entry.targetSteer * 0.08 - entry.rig.bodyGroup.rotation.z) * lerpFactor;
      entry.rig.tailLightMaterial.emissiveIntensity = entry.braking ? 5.5 : 2.6;

      if (entry.rig.flameLeft && entry.rig.flameRight) {
        entry.rig.flameLeft.visible = entry.boosting;
        entry.rig.flameRight.visible = entry.boosting;
      }

      const wheelSpin = (entry.targetSpeedKmh * KMH_TO_MS * dt) / 0.36;
      for (let i = 0; i < entry.rig.wheels.length; i++) {
        entry.rig.wheels[i].rotation.x -= wheelSpin;
      }

      // Project 3D name tag position above roof
      if (!entry.alive || entry.currentZ > 4 || entry.currentZ < -140) {
        entry.tagEl.style.display = 'none';
        continue;
      }

      this.projVec.set(entry.currentX, 2.25, entry.currentZ);
      this.projVec.project(this.camera);

      if (this.projVec.z < -1 || this.projVec.z > 1) {
        entry.tagEl.style.display = 'none';
        continue;
      }

      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      entry.tagEl.style.display = 'flex';
      entry.tagEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  private updateCamera(dt: number): void {
    // Dynamic FOV widens with speed for thrilling velocity sensation
    const speedNorm = Math.min(1, Math.max(0, (this.speedKmh - 60) / (BOOST_SPEED_KMH - 60)));
    const targetFov = 58 + speedNorm * 20 + (this.isBoosting ? 4 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraMode === 'chase') {
      this.camTargetPos.set(this.playerX * 0.86, 3.12 - speedNorm * 0.28, 7.25 + speedNorm * 0.8);
      this.camLookAt.set(this.playerX * 0.62, 1.15, -24);
    } else if (this.cameraMode === 'bumper') {
      this.camTargetPos.set(this.playerX, 1.05, -1.65);
      this.camLookAt.set(this.playerX, 0.95, -42);
    } else {
      // overhead
      this.camTargetPos.set(this.playerX * 0.65, 11.4, 11.8);
      this.camLookAt.set(this.playerX * 0.45, 0.4, -18);
    }

    const follow = this.cameraMode === 'bumper' ? 1 : Math.min(1, dt * 9);
    this.camera.position.lerp(this.camTargetPos, follow);

    // Subtle boost micro-shake + hit shake decay
    let shake = this.shakeIntensity;
    if (this.isBoosting) shake = Math.max(shake, 0.055);
    else if (this.speedKmh > 185) shake = Math.max(shake, 0.015 * speedNorm);

    if (shake > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake * 0.7;
    }
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.1);

    this.camera.lookAt(this.camLookAt);
  }

  private updateSpeedLines(intensity: number, isBoosting: boolean): void {
    const ctx = this.speedCtx;
    const w = this.speedCanvas.width;
    const h = this.speedCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (intensity <= 0.02 && !isBoosting) return;

    const alpha = Math.min(0.75, intensity * 0.42 + (isBoosting ? 0.34 : 0));
    const cx = w * 0.5;
    const cy = h * 0.44;
    const maxR = Math.hypot(cx, cy);

    ctx.strokeStyle = isBoosting
      ? `rgba(88, 240, 255, ${alpha.toFixed(3)})`
      : `rgba(215, 236, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = isBoosting ? 2.1 : 1.4;

    ctx.beginPath();
    const lines = this.speedLines;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      l.radius += l.speed * (isBoosting ? 0.045 : 0.025);
      if (l.radius > 1.05) {
        l.radius = 0.25 + Math.random() * 0.2;
        l.angle = Math.random() * Math.PI * 2;
      }
      const r0 = l.radius * maxR;
      const r1 = (l.radius + l.len) * maxR;
      const cos = Math.cos(l.angle);
      const sin = Math.sin(l.angle);
      ctx.moveTo(cx + cos * r0, cy + sin * r0);
      ctx.lineTo(cx + cos * r1, cy + sin * r1);
    }
    ctx.stroke();
  }

  private emitHud(): void {
    const s = this.hudSnapshot;
    s.speedKmh = this.speedKmh;
    s.score = Math.round(this.score);
    s.distance = Math.round(this.distance);
    s.combo = this.combo;
    s.comboTimerRatio = this.combo > 1 ? Math.max(0, this.comboTimer / COMBO_RESET_TIME) : 0;
    s.lives = this.lives;
    s.maxLives = MAX_LIVES;
    s.boost = this.boost;
    s.isBoosting = this.isBoosting;
    s.engineOn = this.engineOn;
    s.cameraMode = this.cameraMode;
    s.weather = this.weather;
    s.invulnerable = this.invulnTimer > 0;
    s.fps = this.currentFps;
    s.nearMisses = this.nearMisses;
    s.maxCombo = this.maxCombo;
    s.difficultyLevel = this.lastDifficultyLevel;
    this.callbacks.onHudUpdate(s);
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    this.clearRemotePlayers();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
