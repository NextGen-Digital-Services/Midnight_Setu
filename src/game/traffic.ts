import * as THREE from 'three';
import {
  DIFFICULTY_STEP_METERS,
  KMH_TO_MS,
  LANE_CENTERS,
  LANE_COUNT,
  NEAR_MISS_GAP,
  TRAFFIC_DESPAWN_Z,
  TRAFFIC_POOL_SIZE,
  TRAFFIC_SPAWN_Z,
} from '../core/constants';
import { SeededRng } from '../core/rng';
import { buildTrafficCar, type CarRig, type TrafficKind } from './carBuilder';

interface TrafficSlot {
  active: boolean;
  lane: number;
  x: number;
  z: number;
  speedMs: number;
  rig: CarRig;
  nearMissed: boolean;
  hitAlready: boolean;
}

export interface TrafficStepEvents {
  collided: boolean;
  collisionX: number;
  collisionZ: number;
  nearMissCount: number;
}

const TRAFFIC_KINDS: readonly TrafficKind[] = ['sedan', 'suv', 'hatch', 'van'];
const TRAFFIC_COLORS: readonly number[] = [
  0x4f627a, // slate blue
  0x9aa4b2, // silver
  0x2c3747, // graphite
  0x8c3b3b, // muted maroon
  0x2c5e56, // dark teal
  0xc6c9cf, // warm white
  0x6d5234, // bronze
  0x413a5e, // dusky purple
];

/**
 * Zero-allocation pooled traffic manager with deterministic seeded spawning
 * and a strict invariant that every wave leaves at least one passable lane.
 */
export class TrafficManager {
  public readonly group = new THREE.Group();
  private pool: TrafficSlot[] = [];
  private rng: SeededRng;
  private distSinceLastWave = 0;
  private nextWaveSpacing = 38;
  private lastOpenLane = 1;

  // Reused per-frame return object (zero allocation)
  private readonly stepEvents: TrafficStepEvents = {
    collided: false,
    collisionX: 0,
    collisionZ: 0,
    nearMissCount: 0,
  };

  // Scratch array for shuffling lanes without allocation
  private readonly laneOrder: number[] = [0, 1, 2, 3];

  constructor(shadowTex: THREE.Texture, beamTex: THREE.Texture, seed = 133742) {
    this.rng = new SeededRng(seed);

    for (let i = 0; i < TRAFFIC_POOL_SIZE; i++) {
      const kind = TRAFFIC_KINDS[i % TRAFFIC_KINDS.length];
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const rig = buildTrafficCar(kind, color, shadowTex, beamTex);
      rig.root.visible = false;
      this.group.add(rig.root);

      this.pool.push({
        active: false,
        lane: 0,
        x: 0,
        z: 100,
        speedMs: 18,
        rig,
        nearMissed: false,
        hitAlready: false,
      });
    }
  }

  public reset(seed: number): void {
    this.rng.reseed(seed);
    this.distSinceLastWave = 0;
    this.nextWaveSpacing = 32;
    this.lastOpenLane = this.rng.int(0, LANE_COUNT - 1);

    for (let i = 0; i < this.pool.length; i++) {
      const slot = this.pool[i];
      slot.active = false;
      slot.nearMissed = false;
      slot.hitAlready = false;
      slot.rig.root.visible = false;
    }

    // Pre-populate road ahead so first 10 seconds immediately feel alive & exciting
    for (let z = -75; z >= TRAFFIC_SPAWN_Z + 25; z -= 48) {
      this.spawnWave(z, 0);
    }
  }

  private acquireSlot(): TrafficSlot | null {
    for (let i = 0; i < this.pool.length; i++) {
      if (!this.pool[i].active) return this.pool[i];
    }
    return null;
  }

  /**
   * Spawns 1–3 traffic cars in a wave while strictly keeping at least 1 open lane.
   * Ensures consecutive waves remain smoothly weaveable.
   */
  private spawnWave(zPos: number, difficultyLevel: number): void {
    // Shuffle lanes in place
    const order = this.laneOrder;
    order[0] = 0;
    order[1] = 1;
    order[2] = 2;
    order[3] = 3;
    for (let i = 3; i > 0; i--) {
      const j = this.rng.int(0, i);
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }

    // Guarantee one open lane adjacent or equal to previous open lane
    let guaranteedOpen = this.lastOpenLane;
    const shift = this.rng.int(-1, 1);
    guaranteedOpen = Math.max(0, Math.min(LANE_COUNT - 1, guaranteedOpen + shift));
    this.lastOpenLane = guaranteedOpen;

    // Decide how many cars to place (1..3, never 4!)
    const maxCars = Math.min(3, 1 + Math.floor((difficultyLevel + 1) * 0.65));
    const minCars = difficultyLevel >= 2 ? 2 : 1;
    const count = this.rng.int(minCars, maxCars);

    // Base traffic speed climbs every 500m (always slower than player top speed)
    const minKmh = Math.min(115, 62 + difficultyLevel * 7);
    const maxKmh = Math.min(148, 86 + difficultyLevel * 9);

    let spawned = 0;
    for (let i = 0; i < LANE_COUNT && spawned < count; i++) {
      const lane = order[i];
      if (lane === guaranteedOpen) continue;

      const slot = this.acquireSlot();
      if (!slot) break;

      const speedKmh = this.rng.range(minKmh, maxKmh);
      const zJitter = this.rng.range(-4.5, 4.5);

      slot.active = true;
      slot.lane = lane;
      slot.x = LANE_CENTERS[lane];
      slot.z = zPos + zJitter;
      slot.speedMs = speedKmh * KMH_TO_MS;
      slot.nearMissed = false;
      slot.hitAlready = false;

      slot.rig.root.position.set(slot.x, 0, slot.z);
      slot.rig.root.visible = true;
      spawned++;
    }
  }

  public update(
    dt: number,
    playerDz: number,
    playerX: number,
    playerHalfW: number,
    playerHalfL: number,
    distanceMeters: number,
    canInteract: boolean,
  ): TrafficStepEvents {
    const events = this.stepEvents;
    events.collided = false;
    events.collisionX = 0;
    events.collisionZ = 0;
    events.nearMissCount = 0;

    const difficultyLevel = Math.floor(distanceMeters / DIFFICULTY_STEP_METERS);

    // Spawn new waves as player covers distance
    this.distSinceLastWave += playerDz;
    if (this.distSinceLastWave >= this.nextWaveSpacing) {
      this.distSinceLastWave = 0;
      this.spawnWave(TRAFFIC_SPAWN_Z, difficultyLevel);

      const minGap = Math.max(24, 42 - difficultyLevel * 2.6);
      const maxGap = Math.max(32, 56 - difficultyLevel * 3.1);
      this.nextWaveSpacing = this.rng.range(minGap, maxGap);
    }

    // Update all active pooled cars + collision & near-miss detection
    for (let i = 0; i < this.pool.length; i++) {
      const slot = this.pool[i];
      if (!slot.active) continue;

      // Traffic moves forward (-Z) while world scrolls toward +Z by playerDz
      const relZ = playerDz - slot.speedMs * dt;
      slot.z += relZ;

      if (slot.z > TRAFFIC_DESPAWN_Z) {
        slot.active = false;
        slot.rig.root.visible = false;
        continue;
      }

      slot.rig.root.position.z = slot.z;

      // Spin traffic wheels proportionally to their forward speed
      const wheelSpin = (slot.speedMs * dt) / 0.36;
      const wheels = slot.rig.wheels;
      for (let w = 0; w < wheels.length; w++) {
        wheels[w].rotation.x -= wheelSpin;
      }

      if (!canInteract) continue;

      const carHalfW = slot.rig.halfWidth;
      const carHalfL = slot.rig.halfLength;

      const dx = Math.abs(playerX - slot.x);
      const dz = Math.abs(slot.z); // player is pinned at z = 0

      // Forgiving hitbox margin (0.14 width, 0.25 length) for crisp arcade fairness
      const hitX = playerHalfW + carHalfW - 0.14;
      const hitZ = playerHalfL + carHalfL - 0.25;

      if (!slot.hitAlready && dx < hitX && dz < hitZ) {
        slot.hitAlready = true;
        slot.nearMissed = true; // never award near-miss on a car you hit
        events.collided = true;
        events.collisionX = (playerX + slot.x) * 0.5;
        events.collisionZ = slot.z * 0.5;
        continue;
      }

      // Near-miss check: passing within NEAR_MISS_GAP (1.2 units) without touching
      if (!slot.nearMissed && !slot.hitAlready) {
        const edgeGapX = dx - (playerHalfW + carHalfW);
        const longitudinalOverlap = dz < playerHalfL + carHalfL + 0.6;
        if (longitudinalOverlap && edgeGapX >= -0.14 && edgeGapX <= NEAR_MISS_GAP) {
          slot.nearMissed = true;
          events.nearMissCount++;
        }
      }
    }

    return events;
  }

  /**
   * Gentle decorative traffic scrolling behind main menu.
   */
  public updateAttract(dt: number, scrollDz: number): void {
    this.update(dt, scrollDz, 999, 0, 0, 0, false);
  }
}
