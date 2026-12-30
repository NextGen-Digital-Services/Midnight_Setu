import * as THREE from 'three';
import { QUALITY_PRESETS } from '../core/constants';
import type { QualityLevel } from '../core/types';

/**
 * Pooled spark & rain tire-spray particles.
 * Zero allocations in the animation loop.
 */
export class ParticleSystem {
  public readonly group = new THREE.Group();

  // Collision sparks (LineSegments stretched by velocity)
  private readonly maxSparks = QUALITY_PRESETS.high.sparkCount;
  private sparkLimit = QUALITY_PRESETS.medium.sparkCount;
  private sparkPos: Float32Array;
  private sparkVel: Float32Array;
  private sparkLife: Float32Array;
  private sparkGeo: THREE.BufferGeometry;
  private sparkMesh: THREE.LineSegments;
  private sparkCursor = 0;

  // Rain tire spray (Points behind player rear tires)
  private readonly maxSpray = QUALITY_PRESETS.high.sprayCount;
  private sprayLimit = QUALITY_PRESETS.medium.sprayCount;
  private sprayPos: Float32Array;
  private sprayVel: Float32Array;
  private sprayLife: Float32Array;
  private sprayGeo: THREE.BufferGeometry;
  private sprayMesh: THREE.Points;
  private sprayCursor = 0;
  private sprayTimer = 0;

  constructor(glowTex: THREE.Texture) {
    // Sparks setup
    this.sparkPos = new Float32Array(this.maxSparks * 6);
    this.sparkVel = new Float32Array(this.maxSparks * 3);
    this.sparkLife = new Float32Array(this.maxSparks);

    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    const sparkMat = new THREE.LineBasicMaterial({
      color: 0xffc65c,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.LineSegments(this.sparkGeo, sparkMat);
    this.sparkMesh.frustumCulled = false;
    this.group.add(this.sparkMesh);

    // Spray setup with soft radial sprite texture (no square pixels!)
    this.sprayPos = new Float32Array(this.maxSpray * 3);
    this.sprayVel = new Float32Array(this.maxSpray * 3);
    this.sprayLife = new Float32Array(this.maxSpray);
    for (let i = 0; i < this.maxSpray; i++) {
      this.sprayPos[i * 3 + 1] = -99;
    }

    this.sprayGeo = new THREE.BufferGeometry();
    this.sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPos, 3));
    const sprayMat = new THREE.PointsMaterial({
      map: glowTex,
      color: 0x9cd2ff,
      size: 0.62,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sprayMesh = new THREE.Points(this.sprayGeo, sprayMat);
    this.sprayMesh.frustumCulled = false;
    this.group.add(this.sprayMesh);
  }

  public applyQuality(quality: QualityLevel): void {
    const p = QUALITY_PRESETS[quality];
    this.sparkLimit = p.sparkCount;
    this.sprayLimit = p.sprayCount;
  }

  public emitSparks(x: number, y: number, z: number, count = 28): void {
    const limit = this.sparkLimit;
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor % limit;
      this.sparkCursor++;
      const pIdx = idx * 6;
      const vIdx = idx * 3;

      this.sparkPos[pIdx] = x;
      this.sparkPos[pIdx + 1] = y;
      this.sparkPos[pIdx + 2] = z;
      this.sparkPos[pIdx + 3] = x;
      this.sparkPos[pIdx + 4] = y;
      this.sparkPos[pIdx + 5] = z;

      const angle = Math.random() * Math.PI * 2;
      const speed = 5 + Math.random() * 14;
      this.sparkVel[vIdx] = Math.cos(angle) * speed;
      this.sparkVel[vIdx + 1] = 3.5 + Math.random() * 8.5;
      this.sparkVel[vIdx + 2] = Math.sin(angle) * speed + 6;
      this.sparkLife[idx] = 0.28 + Math.random() * 0.36;
    }
  }

  public update(dt: number, playerX: number, playerDz: number, isRaining: boolean, speedNorm: number): void {
    // Update sparks
    let sparkDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      if (this.sparkLife[i] <= 0) continue;
      sparkDirty = true;
      this.sparkLife[i] -= dt;
      const pIdx = i * 6;
      const vIdx = i * 3;
      if (this.sparkLife[i] <= 0) {
        this.sparkPos[pIdx + 1] = -99;
        this.sparkPos[pIdx + 4] = -99;
        continue;
      }

      const vx = this.sparkVel[vIdx];
      let vy = this.sparkVel[vIdx + 1] - 22 * dt;
      const vz = this.sparkVel[vIdx + 2];
      this.sparkVel[vIdx + 1] = vy;

      const x = this.sparkPos[pIdx] + vx * dt;
      let y = this.sparkPos[pIdx + 1] + vy * dt;
      const z = this.sparkPos[pIdx + 2] + vz * dt + playerDz * 0.35;
      if (y < 0.05) {
        y = 0.05;
        vy = -vy * 0.45;
        this.sparkVel[vIdx + 1] = vy;
      }

      this.sparkPos[pIdx] = x;
      this.sparkPos[pIdx + 1] = y;
      this.sparkPos[pIdx + 2] = z;
      this.sparkPos[pIdx + 3] = x - vx * 0.045;
      this.sparkPos[pIdx + 4] = y - vy * 0.045;
      this.sparkPos[pIdx + 5] = z - vz * 0.045;
    }
    if (sparkDirty) {
      (this.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Emit & update wet-road tire spray
    if (isRaining && speedNorm > 0.12) {
      this.sprayTimer += dt;
      if (this.sprayTimer >= 0.025) {
        this.sprayTimer = 0;
        for (const side of [-0.95, 0.95]) {
          const idx = this.sprayCursor % this.sprayLimit;
          this.sprayCursor++;
          const vIdx = idx * 3;
          this.sprayPos[vIdx] = playerX + side + (Math.random() - 0.5) * 0.25;
          this.sprayPos[vIdx + 1] = 0.22;
          this.sprayPos[vIdx + 2] = 1.85;
          this.sprayVel[vIdx] = side * (0.9 + Math.random() * 1.4);
          this.sprayVel[vIdx + 1] = 1.2 + Math.random() * 1.6 * speedNorm;
          this.sprayVel[vIdx + 2] = 8 + speedNorm * 14;
          this.sprayLife[idx] = 0.28 + Math.random() * 0.22;
        }
      }
    }

    let sprayDirty = false;
    for (let i = 0; i < this.maxSpray; i++) {
      if (this.sprayLife[i] <= 0) continue;
      sprayDirty = true;
      this.sprayLife[i] -= dt;
      const vIdx = i * 3;
      if (this.sprayLife[i] <= 0) {
        this.sprayPos[vIdx + 1] = -99;
        continue;
      }
      this.sprayPos[vIdx] += this.sprayVel[vIdx] * dt;
      this.sprayPos[vIdx + 1] += this.sprayVel[vIdx + 1] * dt;
      this.sprayPos[vIdx + 2] += this.sprayVel[vIdx + 2] * dt;
      this.sprayVel[vIdx + 1] -= 4.2 * dt;
    }
    if (sprayDirty) {
      (this.sprayGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
