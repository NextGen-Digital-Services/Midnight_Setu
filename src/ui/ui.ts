import { CAR_COLORS, MAX_LIVES, getCarColor } from '../core/constants';
import { saveSettings } from '../core/storage';
import type {
  CarColorId,
  ConnectionStatus,
  GameMode,
  GameOverStats,
  GameScreen,
  HudSnapshot,
  PlayerPublicInfo,
  QualityLevel,
  RoomSnapshot,
  UserSettings,
  WeatherType,
} from '../core/types';
import { GameEngine } from '../game/engine';
import { MultiplayerClient } from '../game/multiplayer';

/**
 * Plain DOM UI Controller managing Loading, Menu, Multiplayer Lobby,
 * HUD, Pause, Settings, Controls Help, Game Over, and Mobile Multi-Touch.
 */
export class GameUI {
  private engine: GameEngine;
  private mp: MultiplayerClient;
  private settings: UserSettings;
  private selectedMode: GameMode = 'solo';
  private activeScreen: GameScreen = 'loading';
  private settingsReturnScreen: GameScreen = 'menu';

  // Cached DOM references
  private screens: Record<string, HTMLElement>;
  private modalSettings: HTMLElement;
  private modalControls: HTMLElement;
  private toastContainer: HTMLElement;
  private calloutsLayer: HTMLElement;

  // HUD refs
  private hudScore: HTMLElement;
  private hudDistance: HTMLElement;
  private hudComboWrap: HTMLElement;
  private hudCombo: HTMLElement;
  private hudComboFill: HTMLElement;
  private hudLives: HTMLElement;
  private hudSpeed: HTMLElement;
  private hudBoostVal: HTMLElement;
  private hudBoostFill: HTMLElement;
  private hudCamLabel: HTMLElement;
  private hudWeatherTag: HTMLElement;
  private hudEngineOff: HTMLElement;
  private hudRoomChip: HTMLElement;
  private hudRoomCode: HTMLElement;
  private hudLeaderboard: HTMLElement;
  private hudLeaderboardList: HTMLElement;
  private iconVolOn: HTMLElement;
  private iconVolOff: HTMLElement;
  private lifePips: HTMLElement[] = [];

  // Lobby refs
  private mpStatusBanner: HTMLElement;
  private lobbyEntryView: HTMLElement;
  private lobbyRoomView: HTMLElement;
  private lobbyRoomCode: HTMLElement;
  private lobbyPlayersList: HTMLElement;
  private lobbyWeatherWrap: HTMLElement;
  private btnMpStart: HTMLButtonElement;
  private btnCreateRoom: HTMLButtonElement;
  private btnJoinRoom: HTMLButtonElement;
  private inputRoomCode: HTMLInputElement;

  constructor(settings: UserSettings) {
    this.settings = settings;

    this.screens = {
      loading: this.el('screen-loading'),
      menu: this.el('screen-menu'),
      lobby: this.el('screen-lobby'),
      playing: this.el('screen-hud'),
      paused: this.el('screen-pause'),
      gameover: this.el('screen-gameover'),
    };
    this.modalSettings = this.el('screen-settings');
    this.modalControls = this.el('screen-controls');
    this.toastContainer = this.el('toast-container');
    this.calloutsLayer = this.el('callouts-layer');

    this.hudScore = this.el('hud-score');
    this.hudDistance = this.el('hud-distance');
    this.hudComboWrap = this.el('hud-combo-wrap');
    this.hudCombo = this.el('hud-combo');
    this.hudComboFill = this.el('hud-combo-fill');
    this.hudLives = this.el('hud-lives');
    this.hudSpeed = this.el('hud-speed');
    this.hudBoostVal = this.el('hud-boost-val');
    this.hudBoostFill = this.el('hud-boost-fill');
    this.hudCamLabel = this.el('hud-cam-label');
    this.hudWeatherTag = this.el('hud-weather-tag');
    this.hudEngineOff = this.el('hud-engine-off');
    this.hudRoomChip = this.el('hud-room-chip');
    this.hudRoomCode = this.el('hud-room-code');
    this.hudLeaderboard = this.el('hud-leaderboard');
    this.hudLeaderboardList = this.el('hud-leaderboard-list');
    this.iconVolOn = this.el('icon-vol-on');
    this.iconVolOff = this.el('icon-vol-off');

    this.mpStatusBanner = this.el('mp-status-banner');
    this.lobbyEntryView = this.el('lobby-entry-view');
    this.lobbyRoomView = this.el('lobby-room-view');
    this.lobbyRoomCode = this.el('lobby-room-code');
    this.lobbyPlayersList = this.el('lobby-players-list');
    this.lobbyWeatherWrap = this.el('lobby-weather-wrap');
    this.btnMpStart = this.el('btn-mp-start') as HTMLButtonElement;
    this.btnCreateRoom = this.el('btn-create-room') as HTMLButtonElement;
    this.btnJoinRoom = this.el('btn-join-room') as HTMLButtonElement;
    this.inputRoomCode = this.el('input-room-code') as HTMLInputElement;

    this.buildLivesPips();
    this.buildColorSwatches();

    this.mp = new MultiplayerClient({
      onStatusChange: (status) => this.updateMpStatus(status),
      onRoomUpdated: (room) => this.renderRoom(room),
      onRaceStarted: (seed, weather) => {
        this.settings.weather = weather;
        this.syncWeatherButtons();
        this.showScreen('playing');
        this.engine.startRun('multi', weather, seed);
        this.toast('Race started! Shared traffic seed synced.');
      },
      onRemoteState: (state) => this.engine.applyRemoteState(state),
      onPlayerJoined: (name) => this.toast(`${name} joined the bridge`),
      onPlayerLeft: (id, name) => {
        this.engine.removeRemotePlayer(id);
        this.toast(`${name} left`, true);
      },
      onLeaderboard: (board) => this.renderLeaderboard(board),
    });

    this.engine = new GameEngine(
      this.el('canvas-container'),
      this.el('speedlines-canvas') as HTMLCanvasElement,
      this.el('screen-fx'),
      this.el('nametags-layer'),
      settings,
      {
        onHudUpdate: (snap) => this.updateHud(snap),
        onGameOver: (stats) => this.showGameOver(stats),
        onCallout: (text, kind) => this.showCallout(text, kind),
        onToast: (msg, warn) => this.toast(msg, warn),
        onQualityAutoLowered: (q) => {
          this.settings.quality = q;
          saveSettings(this.settings);
          this.syncSettingsUI();
        },
        onSendNetState: (state) => this.mp.sendState(state),
        onScreenChangeRequested: (screen) => {
          if (screen === 'paused') this.pauseGame();
          else if (screen === 'playing') this.resumeGame();
        },
        onMuteChanged: (muted) => {
          this.settings.muted = muted;
          saveSettings(this.settings);
          this.syncSettingsUI();
        },
      },
    );

    this.bindEvents();
    this.syncMenuUI();
    this.syncSettingsUI();
    this.runLoadingSequence();
  }

  private el(id: string): HTMLElement {
    const node = document.getElementById(id);
    if (!node) throw new Error(`Missing DOM element: #${id}`);
    return node;
  }

  private runLoadingSequence(): void {
    const fill = this.el('loading-bar-fill');
    const status = this.el('loading-status');
    const bar = fill.parentElement;

    const steps = [
      { pct: 35, label: 'Generating coastal sea bridge…', delay: 140 },
      { pct: 72, label: 'Calibrating headlights & rain reflections…', delay: 320 },
      { pct: 100, label: 'Ready for midnight drive', delay: 540 },
    ];

    for (const s of steps) {
      window.setTimeout(() => {
        fill.style.width = `${s.pct}%`;
        bar?.setAttribute('aria-valuenow', String(s.pct));
        status.textContent = s.label;
      }, s.delay);
    }

    window.setTimeout(() => {
      this.showScreen('menu');
    }, 760);
  }

  private buildLivesPips(): void {
    this.hudLives.innerHTML = '';
    this.lifePips = [];
    for (let i = 0; i < MAX_LIVES; i++) {
      const span = document.createElement('span');
      span.className = 'life-pip';
      span.innerHTML =
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
      this.hudLives.appendChild(span);
      this.lifePips.push(span);
    }
  }

  private buildColorSwatches(): void {
    const wrap = this.el('menu-color-swatches');
    wrap.innerHTML = '';
    for (const opt of CAR_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch';
      btn.style.background = opt.css;
      btn.title = opt.label;
      btn.setAttribute('aria-label', opt.label);
      btn.dataset.color = opt.id;
      btn.addEventListener('click', () => {
        this.engine.audio.playUiClick();
        this.settings.carColor = opt.id as CarColorId;
        saveSettings(this.settings);
        this.engine.setCarColor(this.settings.carColor);
        this.syncColorSwatches();
      });
      wrap.appendChild(btn);
    }
  }

  private bindEvents(): void {
    // Mode selector
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.engine.audio.playUiClick();
        this.selectedMode = btn.dataset.mode === 'multi' ? 'multi' : 'solo';
        document.querySelectorAll('[data-mode]').forEach((b) => {
          b.classList.toggle('is-active', (b as HTMLElement).dataset.mode === this.selectedMode);
        });
      });
    });

    // Weather selector on Menu
    document.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.engine.audio.playUiClick();
        const w = (btn.dataset.weather as WeatherType) ?? 'clear';
        this.settings.weather = w;
        saveSettings(this.settings);
        this.engine.setWeather(w);
        this.syncWeatherButtons();
      });
    });

    // Weather selector in Multiplayer Lobby (host only)
    document.querySelectorAll<HTMLButtonElement>('[data-mp-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.mp.isHost()) return;
        this.engine.audio.playUiClick();
        const w = (btn.dataset.mpWeather as WeatherType) ?? 'clear';
        this.mp.setWeather(w);
      });
    });

    // Player Name input
    const nameInput = this.el('input-player-name') as HTMLInputElement;
    nameInput.addEventListener('input', () => {
      this.settings.playerName = nameInput.value.trim().slice(0, 14) || 'Driver';
      saveSettings(this.settings);
    });

    // Play CTA
    this.el('btn-play').addEventListener('click', () => {
      this.engine.audio.unlock();
      this.engine.audio.playUiClick();
      if (this.selectedMode === 'multi') {
        this.openLobby();
      } else {
        this.engine.clearRemotePlayers();
        this.showScreen('playing');
        this.engine.startRun('solo', this.settings.weather);
      }
    });

    // Lobby controls
    this.el('btn-lobby-close').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.mp.leaveRoom();
      this.engine.clearRemotePlayers();
      this.showScreen('menu');
    });

    this.el('btn-lobby-fallback-solo').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.mp.leaveRoom();
      this.engine.clearRemotePlayers();
      this.selectedMode = 'solo';
      this.showScreen('playing');
      this.engine.startRun('solo', this.settings.weather);
    });

    this.btnCreateRoom.addEventListener('click', async () => {
      this.engine.audio.playUiClick();
      this.btnCreateRoom.disabled = true;
      const res = await this.mp.createRoom(
        this.settings.playerName,
        this.settings.carColor,
        this.settings.weather,
      );
      this.btnCreateRoom.disabled = false;
      if (!res.ok) {
        this.toast(res.error ?? 'Could not create room', true);
      }
    });

    this.el('form-join-room').addEventListener('submit', async (e) => {
      e.preventDefault();
      this.engine.audio.playUiClick();
      const code = this.inputRoomCode.value.trim().toUpperCase();
      if (code.length !== 5) {
        this.toast('Enter a 5-letter room code', true);
        return;
      }
      this.btnJoinRoom.disabled = true;
      const res = await this.mp.joinRoom(code, this.settings.playerName, this.settings.carColor);
      this.btnJoinRoom.disabled = false;
      if (!res.ok) {
        this.toast(res.error ?? 'Could not join room', true);
      }
    });

    this.inputRoomCode.addEventListener('input', () => {
      this.inputRoomCode.value = this.inputRoomCode.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
    });

    this.el('btn-copy-code').addEventListener('click', async () => {
      const code = this.mp.getRoom()?.code;
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        this.toast(`Copied room code ${code}`);
      } catch {
        this.toast(`Room code: ${code}`);
      }
    });

    this.btnMpStart.addEventListener('click', () => {
      this.engine.audio.playUiClick();
      if (this.mp.isHost()) {
        this.mp.startRace();
      }
    });

    this.el('btn-mp-leave').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.mp.leaveRoom();
      this.engine.clearRemotePlayers();
    });

    // HUD buttons
    this.el('btn-hud-camera').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.engine.cycleCamera();
    });
    this.el('btn-hud-mute').addEventListener('click', () => {
      this.engine.toggleMute();
    });
    this.el('btn-hud-pause').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.pauseGame();
    });

    // Pause buttons
    this.el('btn-resume').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.resumeGame();
    });
    this.el('btn-pause-settings').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.openSettings('paused');
    });
    this.el('btn-pause-restart').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      if (this.mp.getRoom() && this.mp.isHost()) {
        this.mp.startRace();
      } else {
        this.showScreen('playing');
        this.engine.startRun(this.mp.getRoom() ? 'multi' : 'solo', this.settings.weather);
      }
    });
    this.el('btn-pause-menu').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.mp.leaveRoom();
      this.engine.clearRemotePlayers();
      this.showScreen('menu');
      this.syncMenuUI();
    });

    // Menu modal triggers
    this.el('btn-menu-settings').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.openSettings('menu');
    });
    this.el('btn-menu-controls').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.modalControls.classList.add('is-active');
    });
    this.el('btn-controls-close').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.modalControls.classList.remove('is-active');
    });
    this.el('btn-controls-done').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.modalControls.classList.remove('is-active');
    });

    // Settings modal controls
    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.engine.audio.playUiClick();
        const q = (btn.dataset.quality as QualityLevel) ?? 'medium';
        this.settings.quality = q;
        saveSettings(this.settings);
        this.engine.setQuality(q);
        this.syncSettingsUI();
      });
    });

    const volInput = this.el('input-volume') as HTMLInputElement;
    volInput.addEventListener('input', () => {
      const v = Number(volInput.value) / 100;
      this.settings.volume = v;
      this.engine.audio.setVolume(v);
      saveSettings(this.settings);
      this.el('settings-volume-val').textContent = `${Math.round(v * 100)}%`;
    });

    this.el('btn-settings-mute').addEventListener('click', () => {
      this.engine.toggleMute();
    });

    this.el('btn-reset-best').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.engine.resetBestScore();
      this.el('menu-best-score').textContent = '0';
      this.toast('Best score cleared');
    });

    const closeSettings = () => {
      this.engine.audio.playUiClick();
      this.modalSettings.classList.remove('is-active');
      if (this.settingsReturnScreen === 'paused') {
        this.screens.paused.classList.add('is-active');
      }
    };
    this.el('btn-settings-close').addEventListener('click', closeSettings);
    this.el('btn-settings-done').addEventListener('click', closeSettings);

    // Game Over buttons
    this.el('btn-restart').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      if (this.mp.getRoom() && this.mp.isHost()) {
        this.mp.startRace();
      } else if (this.mp.getRoom() && !this.mp.isHost()) {
        this.mp.leaveRoom();
        this.engine.clearRemotePlayers();
        this.showScreen('playing');
        this.engine.startRun('solo', this.settings.weather);
      } else {
        this.showScreen('playing');
        this.engine.startRun('solo', this.settings.weather);
      }
    });
    this.el('btn-gameover-menu').addEventListener('click', () => {
      this.engine.audio.playUiClick();
      this.mp.leaveRoom();
      this.engine.clearRemotePlayers();
      this.showScreen('menu');
      this.syncMenuUI();
    });

    // Multi-touch Mobile Controls using PointerEvent pointerId tracking
    this.bindTouchButton('touch-left', 'left');
    this.bindTouchButton('touch-right', 'right');
    this.bindTouchButton('touch-brake', 'brake');
    this.bindTouchButton('touch-boost', 'boost');
  }

  private bindTouchButton(id: string, control: 'left' | 'right' | 'brake' | 'boost'): void {
    const btn = this.el(id);
    const activePointers = new Set<number>();

    const update = () => {
      const pressed = activePointers.size > 0;
      btn.classList.toggle('is-pressed', pressed);
      this.engine.setTouchControl(control, pressed);
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      activePointers.add(e.pointerId);
      update();
    });

    const release = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      update();
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  }

  private openLobby(): void {
    this.showScreen('lobby');
    this.mp.connect();
    this.updateMpStatus(this.mp.getStatus());
    this.renderRoom(this.mp.getRoom());
  }

  private openSettings(returnScreen: GameScreen): void {
    this.settingsReturnScreen = returnScreen;
    if (returnScreen === 'paused') {
      this.screens.paused.classList.remove('is-active');
    }
    this.syncSettingsUI();
    this.modalSettings.classList.add('is-active');
  }

  private pauseGame(): void {
    if (this.activeScreen !== 'playing') return;
    this.showScreen('paused');
    const note = this.el('pause-note');
    note.textContent = this.mp.getRoom()
      ? 'Room traffic continues while paused.'
      : 'Take a breath above the tide.';
  }

  private resumeGame(): void {
    this.showScreen('playing');
  }

  private showScreen(screen: GameScreen): void {
    this.activeScreen = screen;
    for (const [key, el] of Object.entries(this.screens)) {
      const show = key === screen || (screen === 'paused' && key === 'playing');
      el.classList.toggle('is-active', show);
    }
    this.modalSettings.classList.remove('is-active');
    this.modalControls.classList.remove('is-active');

    const inMultiRoom = Boolean(this.mp.getRoom());
    this.hudRoomChip.classList.toggle('is-hidden', !inMultiRoom);
    this.hudLeaderboard.classList.toggle('is-hidden', !inMultiRoom || screen !== 'playing');
    if (inMultiRoom) {
      this.hudRoomCode.textContent = this.mp.getRoom()!.code;
    }

    this.engine.setScreen(screen);
  }

  private syncMenuUI(): void {
    (this.el('input-player-name') as HTMLInputElement).value = this.settings.playerName;
    this.el('menu-best-score').textContent = this.engine.getBestScore().toLocaleString();
    this.syncColorSwatches();
    this.syncWeatherButtons();
  }

  private syncColorSwatches(): void {
    document.querySelectorAll<HTMLElement>('.swatch').forEach((s) => {
      s.classList.toggle('is-active', s.dataset.color === this.settings.carColor);
    });
  }

  private syncWeatherButtons(): void {
    document.querySelectorAll<HTMLElement>('[data-weather]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.weather === this.settings.weather);
    });
  }

  private syncSettingsUI(): void {
    document.querySelectorAll<HTMLElement>('[data-quality]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.quality === this.settings.quality);
    });
    const volPct = Math.round(this.settings.volume * 100);
    (this.el('input-volume') as HTMLInputElement).value = String(volPct);
    this.el('settings-volume-val').textContent = `${volPct}%`;

    const muteBtn = this.el('btn-settings-mute');
    muteBtn.textContent = this.settings.muted ? 'ON' : 'OFF';
    muteBtn.classList.toggle('is-on', this.settings.muted);
    muteBtn.setAttribute('aria-pressed', String(this.settings.muted));

    this.iconVolOn.classList.toggle('is-hidden', this.settings.muted);
    this.iconVolOff.classList.toggle('is-hidden', !this.settings.muted);
  }

  private updateMpStatus(status: ConnectionStatus): void {
    this.mpStatusBanner.className = 'mp-banner';
    const online = status === 'connected';
    this.btnCreateRoom.disabled = !online;
    this.btnJoinRoom.disabled = !online;

    if (status === 'connected') {
      this.mpStatusBanner.classList.add('mp-banner--connected');
      this.mpStatusBanner.textContent = 'Connected — ready to drive with friends';
    } else if (status === 'offline') {
      this.mpStatusBanner.classList.add('mp-banner--offline');
      this.mpStatusBanner.textContent = 'Server unreachable. Solo mode still works!';
    } else {
      this.mpStatusBanner.classList.add('mp-banner--connecting');
      this.mpStatusBanner.textContent = 'Connecting to game server…';
    }
  }

  private renderRoom(room: RoomSnapshot | null): void {
    if (!room) {
      this.lobbyEntryView.classList.remove('is-hidden');
      this.lobbyRoomView.classList.add('is-hidden');
      this.hudRoomChip.classList.add('is-hidden');
      this.hudLeaderboard.classList.add('is-hidden');
      this.engine.clearRemotePlayers();
      return;
    }

    this.lobbyEntryView.classList.add('is-hidden');
    this.lobbyRoomView.classList.remove('is-hidden');
    this.lobbyRoomCode.textContent = room.code;
    this.hudRoomCode.textContent = room.code;

    const isHost = this.mp.isHost();
    this.lobbyWeatherWrap.style.opacity = isHost ? '1' : '0.6';
    document.querySelectorAll<HTMLButtonElement>('[data-mp-weather]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mpWeather === room.weather);
      b.disabled = !isHost;
    });

    this.lobbyPlayersList.innerHTML = '';
    for (const p of room.players) {
      const li = document.createElement('li');
      li.className = 'player-list__item';
      const dot = document.createElement('span');
      dot.className = 'player-list__dot';
      dot.style.background = getCarColor(p.color).css;
      const name = document.createElement('span');
      name.textContent = p.name;
      li.append(dot, name);
      if (p.isHost) {
        const badge = document.createElement('span');
        badge.className = 'player-list__host';
        badge.textContent = 'HOST';
        li.appendChild(badge);
      }
      this.lobbyPlayersList.appendChild(li);
    }

    this.btnMpStart.disabled = !isHost;
    this.btnMpStart.textContent = isHost ? 'Start Drive' : 'Waiting for Host…';

    // Sync 3D remote friend cars
    this.engine.syncRoomPlayers(room.players, this.mp.getSelfId());
  }

  private renderLeaderboard(board: PlayerPublicInfo[]): void {
    const selfId = this.mp.getSelfId();
    this.hudLeaderboardList.innerHTML = '';
    for (const entry of board) {
      const li = document.createElement('li');
      li.className = 'lb-row';
      if (entry.id === selfId) li.classList.add('is-me');
      if (!entry.alive) li.classList.add('is-out');

      const dot = document.createElement('span');
      dot.className = 'lb-row__dot';
      dot.style.background = getCarColor(entry.color).css;

      const name = document.createElement('span');
      name.className = 'lb-row__name';
      name.textContent = entry.name;

      const score = document.createElement('span');
      score.className = 'lb-row__score';
      score.textContent = entry.score.toLocaleString();

      li.append(dot, name, score);
      this.hudLeaderboardList.appendChild(li);
    }
  }

  private updateHud(snap: HudSnapshot): void {
    this.hudScore.textContent = snap.score.toLocaleString();
    this.hudDistance.textContent = `${snap.distance.toLocaleString()} m`;
    this.hudCombo.textContent = `x${snap.combo}`;
    this.hudComboWrap.classList.toggle('is-hot', snap.combo >= 2);
    this.hudComboFill.style.width = `${Math.round(snap.comboTimerRatio * 100)}%`;

    for (let i = 0; i < this.lifePips.length; i++) {
      this.lifePips[i].classList.toggle('is-lost', i >= snap.lives);
    }

    this.hudSpeed.textContent = String(Math.round(snap.speedKmh));
    this.hudSpeed.style.color = snap.isBoosting ? '#52f6ff' : '#ffffff';

    const boostPct = Math.round(snap.boost);
    this.hudBoostVal.textContent = `${boostPct}%`;
    this.hudBoostFill.style.width = `${boostPct}%`;

    this.hudCamLabel.textContent = snap.cameraMode.toUpperCase();
    this.hudWeatherTag.textContent = snap.weather.toUpperCase();
    this.hudEngineOff.classList.toggle('is-hidden', snap.engineOn || this.activeScreen !== 'playing');
  }

  private showGameOver(stats: GameOverStats): void {
    this.el('gameover-score').textContent = stats.score.toLocaleString();
    this.el('gameover-best').textContent = stats.bestScore.toLocaleString();
    this.el('gameover-distance').textContent = `${stats.distance.toLocaleString()} m`;
    this.el('gameover-nearmiss').textContent = String(stats.nearMisses);
    this.el('gameover-combo').textContent = `x${stats.maxCombo}`;
    this.el('gameover-newbest').classList.toggle('is-hidden', !stats.isNewBest);
    this.el('menu-best-score').textContent = stats.bestScore.toLocaleString();

    const restartBtn = this.el('btn-restart') as HTMLButtonElement;
    if (this.mp.getRoom() && !this.mp.isHost()) {
      restartBtn.textContent = 'Play Solo Now';
    } else {
      restartBtn.textContent = 'Race Again';
    }

    this.showScreen('gameover');
  }

  private showCallout(text: string, kind: 'nearmiss' | 'level' | 'hit'): void {
    const el = document.createElement('div');
    el.className = `callout-badge callout-badge--${kind}`;
    el.textContent = text;
    this.calloutsLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 980);
  }

  private toast(message: string, warn = false): void {
    const el = document.createElement('div');
    el.className = warn ? 'toast toast--warn' : 'toast';
    el.textContent = message;
    this.toastContainer.appendChild(el);
    window.setTimeout(() => el.remove(), 2750);
  }
}
