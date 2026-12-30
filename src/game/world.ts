import * as THREE from 'three';
import {
  BRIDGE_RECYCLE_BEHIND,
  BRIDGE_SEGMENT_COUNT,
  BRIDGE_SEGMENT_LENGTH,
  DECK_WIDTH,
  PYLON_INTERVAL_SEGMENTS,
  QUALITY_PRESETS,
  ROAD_WIDTH,
  WEATHER_PRESETS,
} from '../core/constants';
import type { QualityLevel, WeatherType } from '../core/types';
import { createGlowTexture, createRoadTextures, createSkylineWindowTexture } from './textures';

interface BridgeSegment {
  group: THREE.Group;
  z: number;
  hasPylon: boolean;
  pylonGroup: THREE.Group;
}

/**
 * Endless cable-stayed coastal sea bridge ("Midnight Setu") with recycled
 * segments, animated GLSL ocean shader, moon, stars, glowing skyline, and
 * weather-reactive lighting/rain particles.
 */
export class SeaBridgeWorld {
  public readonly group = new THREE.Group();

  private segments: BridgeSegment[] = [];
  private segmentCounter = 0;

  private roadMaterial: THREE.MeshStandardMaterial;
  private oceanMaterial: THREE.ShaderMaterial;
  private skyMaterial: THREE.ShaderMaterial;
  private fog: THREE.FogExp2;

  private moonSprite: THREE.Sprite;
  private moonMesh: THREE.Mesh;
  private starsPoints: THREE.Points;
  private lampBulbMat: THREE.MeshStandardMaterial;
  private lampHaloMat: THREE.SpriteMaterial;
  private beaconMat: THREE.MeshStandardMaterial;
  private hemiLight: THREE.HemisphereLight;
  private moonLight: THREE.DirectionalLight;
  private playerLight: THREE.PointLight;

  private rainGeometry: THREE.BufferGeometry;
  private rainMaterial: THREE.LineBasicMaterial;
  private rainLines: THREE.LineSegments;
  private rainPositions: Float32Array;
  private rainSpeeds: Float32Array;
  private maxRainDrops: number;
  private activeRainDrops = 850;
  private currentRainOpacity = 0;
  private currentWeather: WeatherType = 'clear';
  private elapsedTime = 0;
  private oceanScroll = 0;

  constructor(scene: THREE.Scene) {
    this.fog = new THREE.FogExp2(WEATHER_PRESETS.clear.fogColor, WEATHER_PRESETS.clear.fogDensity);
    scene.fog = this.fog;
    scene.background = new THREE.Color(WEATHER_PRESETS.clear.fogColor);

    // --- Minimal Real-Time Lights (fast on mobile) ---
    this.hemiLight = new THREE.HemisphereLight(0x5d88cc, 0x101c30, 1.08);
    scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight(0xb2d4ff, 1.15);
    this.moonLight.position.set(-42, 68, 55);
    scene.add(this.moonLight);

    // Subtle moving cool-cyan reflection light just above the player car (never blows out road)
    this.playerLight = new THREE.PointLight(0x6ad4ff, 1.25, 16, 2.0);
    this.playerLight.position.set(0, 3.6, 2.6);
    scene.add(this.playerLight);

    // --- Sky Dome ---
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(WEATHER_PRESETS.clear.skyTop) },
        horizonColor: { value: new THREE.Color(WEATHER_PRESETS.clear.skyHorizon) },
        cityGlowColor: { value: new THREE.Color(0x0c3e66) },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 cityGlowColor;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.45));
          // Subtle coastal city horizon band straight ahead (-Z)
          float ahead = max(0.0, -vDir.z);
          float band = exp(-abs(vDir.y - 0.03) * 9.0) * pow(ahead, 2.2);
          col += cityGlowColor * band * 0.72;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(520, 28, 16), this.skyMaterial);
    this.group.add(skyDome);

    // --- Stars ---
    const starCount = 900;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.14 + Math.random() * 0.86);
      const r = 460;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starsPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xdbeeff,
        size: 1.8,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.group.add(this.starsPoints);

    // --- Luminous Moon + Corona ---
    const moonGlowTex = createGlowTexture('rgba(235,245,255,0.95)', 'rgba(130,190,255,0.32)');
    this.moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(16, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xeaf4ff, fog: false }),
    );
    this.moonMesh.position.set(-130, 142, -390);
    this.group.add(this.moonMesh);

    this.moonSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: moonGlowTex,
        color: 0xb7d9ff,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.moonSprite.position.copy(this.moonMesh.position);
    this.moonSprite.scale.set(125, 125, 1);
    this.group.add(this.moonSprite);

    // --- Animated Ocean Plane with Moonlight & Horizon Reflections ---
    this.oceanMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uScroll: { value: 0 },
        uDeepColor: { value: new THREE.Color(0x020814) },
        uMidColor: { value: new THREE.Color(0x071a33) },
        uMoonColor: { value: new THREE.Color(0x9acaff) },
        uCityColor: { value: new THREE.Color(0x0f7aa8) },
        uFogColor: { value: new THREE.Color(WEATHER_PRESETS.clear.fogColor) },
        uFogDensity: { value: WEATHER_PRESETS.clear.fogDensity },
        uMoonOpacity: { value: 1.0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform float uScroll;
        void main() {
          vec3 p = position;
          float zCoord = p.z - uScroll;
          float wave = sin(p.x * 0.06 + uTime * 1.1) * 0.35
                     + cos(zCoord * 0.08 + uTime * 1.45) * 0.35;
          p.y += wave;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uScroll;
        uniform vec3 uDeepColor;
        uniform vec3 uMidColor;
        uniform vec3 uMoonColor;
        uniform vec3 uCityColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uMoonOpacity;
        varying vec3 vWorldPos;

        void main() {
          float zC = vWorldPos.z - uScroll;
          float ripple1 = sin(vWorldPos.x * 0.24 + uTime * 1.9 + sin(zC * 0.09) * 1.8);
          float ripple2 = cos(zC * 0.28 - uTime * 2.2 + vWorldPos.x * 0.07);
          float spec = pow(max(0.0, ripple1 * 0.5 + ripple2 * 0.5), 5.0);

          vec3 base = mix(uDeepColor, uMidColor, smoothstep(-10.0, -340.0, vWorldPos.z));

          // Moon reflection column across water
          float moonLane = exp(-pow((vWorldPos.x + 88.0) / 56.0, 2.0));
          base += uMoonColor * (moonLane * 0.28 + moonLane * spec * 0.72) * uMoonOpacity;

          // Subtle cyan/amber bridge deck light spill alongside bridge sides
          float bridgeSpill = exp(-pow(abs(vWorldPos.x) - 12.0, 2.0) / 140.0);
          base += vec3(0.45, 0.32, 0.14) * bridgeSpill * (0.14 + spec * 0.28);

          // Distant skyline cyan shimmer
          float dist = length(vWorldPos.xz);
          float cityBand = smoothstep(-120.0, -390.0, vWorldPos.z) * (0.15 + spec * 0.35);
          base += uCityColor * cityBand * 0.28;

          // Match scene exponential fog
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          vec3 finalCol = mix(base, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });

    const oceanGeo = new THREE.PlaneGeometry(1100, 960, 48, 48);
    oceanGeo.rotateX(-Math.PI * 0.5);
    const oceanMesh = new THREE.Mesh(oceanGeo, this.oceanMaterial);
    oceanMesh.position.set(0, -11.5, -240);
    this.group.add(oceanMesh);

    // --- Distant Coastal City Skyline (InstancedMesh) ---
    this.buildSkyline();

    // --- Road & Bridge Shared Materials ---
    const roadTex = createRoadTextures();
    this.roadMaterial = new THREE.MeshStandardMaterial({
      map: roadTex.map,
      roughnessMap: roadTex.roughnessMap,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: roadTex.emissiveMap,
      emissiveIntensity: 0.75,
      roughness: WEATHER_PRESETS.clear.roadRoughness,
      metalness: WEATHER_PRESETS.clear.roadMetalness,
      envMapIntensity: WEATHER_PRESETS.clear.roadEnvIntensity,
    });

    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe5b4,
      emissive: 0xffb24c,
      emissiveIntensity: 3.4,
      roughness: 0.15,
    });

    const lampGlowTex = createGlowTexture('rgba(255,228,175,0.95)', 'rgba(255,165,65,0.34)');
    this.lampHaloMat = new THREE.SpriteMaterial({
      map: lampGlowTex,
      color: 0xffbe6b,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff5268,
      emissive: 0xff2b48,
      emissiveIntensity: 3.6,
      roughness: 0.2,
    });

    // Build recycled bridge segment pool
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x263144,
      roughness: 0.8,
      metalness: 0.18,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x4b5c78,
      roughness: 0.45,
      metalness: 0.72,
    });
    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0x3b485e,
      roughness: 0.52,
      metalness: 0.42,
    });
    const pylonStripMat = new THREE.MeshStandardMaterial({
      color: 0x7ef2ff,
      emissive: 0x00d9ff,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const cableMat = new THREE.LineBasicMaterial({
      color: 0x8cb8e8,
      transparent: true,
      opacity: 0.42,
    });

    for (let i = 0; i < BRIDGE_SEGMENT_COUNT; i++) {
      const seg = this.createBridgeSegment(concreteMat, railMat, pylonMat, pylonStripMat, cableMat);
      seg.z = 24 - i * BRIDGE_SEGMENT_LENGTH;
      seg.group.position.z = seg.z;
      const shouldShowPylon = i > 0 && i % PYLON_INTERVAL_SEGMENTS === 0;
      seg.hasPylon = shouldShowPylon;
      seg.pylonGroup.visible = shouldShowPylon;
      this.segmentCounter = i + 1;
      this.segments.push(seg);
      this.group.add(seg.group);
    }

    // --- Rain Particle System (Pooled LineSegments) ---
    this.maxRainDrops = QUALITY_PRESETS.high.rainCount;
    this.rainPositions = new Float32Array(this.maxRainDrops * 6);
    this.rainSpeeds = new Float32Array(this.maxRainDrops);
    for (let i = 0; i < this.maxRainDrops; i++) {
      const rx = (Math.random() - 0.5) * 44;
      const ry = Math.random() * 26;
      const rz = -Math.random() * 68 + 10;
      this.rainSpeeds[i] = 32 + Math.random() * 14;
      const idx = i * 6;
      this.rainPositions[idx] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - 0.14;
      this.rainPositions[idx + 4] = ry - 1.55;
      this.rainPositions[idx + 5] = rz + 0.6;
    }
    this.rainGeometry = new THREE.BufferGeometry();
    this.rainGeometry.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainGeometry.setDrawRange(0, this.activeRainDrops * 2);

    this.rainMaterial = new THREE.LineBasicMaterial({
      color: 0xaad8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeometry, this.rainMaterial);
    this.rainLines.visible = false;
    this.rainLines.frustumCulled = false;
    scene.add(this.rainLines);

    scene.add(this.group);
    this.applyWeather('clear');
  }

  private buildSkyline(): void {
    const winTex = createSkylineWindowTexture();
    const bMat = new THREE.MeshStandardMaterial({
      color: 0x0b1526,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: winTex,
      emissiveIntensity: 0.72,
      roughness: 0.55,
      metalness: 0.35,
    });
    const bGeo = new THREE.BoxGeometry(1, 1, 1);

    const buildingCount = 96;
    const mesh = new THREE.InstancedMesh(bGeo, bMat, buildingCount);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < buildingCount; i++) {
      let x = 0;
      let z = 0;
      let h = 24 + Math.random() * 88;
      const w = 12 + Math.random() * 18;
      const d = 12 + Math.random() * 18;

      if (i < 50) {
        // Distant harbor skyline framing the sea bridge vanishing point cleanly
        const t = (i / 49) * 2 - 1;
        x = t * 320 + (Math.random() - 0.5) * 16;
        z = -405 - Math.abs(t) * 35 + (Math.random() - 0.5) * 25;
        const centerClear = Math.abs(x) < 38 ? 0.52 : 1.0;
        const centerFactor = Math.exp(-Math.pow(Math.abs(x) - 105, 2) / 11000);
        h = (22 + centerFactor * 64 + Math.random() * 24) * centerClear;
      } else {
        // Flanking distant bay headlands on left and right
        const side = i % 2 === 0 ? -1 : 1;
        x = side * (195 + Math.random() * 145);
        z = -85 - Math.random() * 290;
        h = 18 + Math.random() * 48;
      }

      dummy.position.set(x, -12 + h * 0.5, z);
      dummy.scale.set(w, h, d);
      dummy.rotation.y = (Math.random() - 0.5) * 0.25;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
  }

  private createBridgeSegment(
    concreteMat: THREE.Material,
    railMat: THREE.Material,
    pylonMat: THREE.Material,
    pylonStripMat: THREE.Material,
    cableMat: THREE.Material,
  ): BridgeSegment {
    const group = new THREE.Group();

    // Main asphalt road surface
    const roadGeo = new THREE.PlaneGeometry(DECK_WIDTH, BRIDGE_SEGMENT_LENGTH);
    roadGeo.rotateX(-Math.PI * 0.5);
    const road = new THREE.Mesh(roadGeo, this.roadMaterial);
    road.receiveShadow = false;
    group.add(road);

    // Underside bridge box girder deck
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(DECK_WIDTH + 1.2, 1.35, BRIDGE_SEGMENT_LENGTH),
      concreteMat,
    );
    deck.position.y = -0.72;
    group.add(deck);

    // Concrete support piers descending into ocean
    const pierGeo = new THREE.CylinderGeometry(1.15, 1.45, 13, 10);
    const pierL = new THREE.Mesh(pierGeo, concreteMat);
    pierL.position.set(-DECK_WIDTH * 0.34, -7.2, 0);
    const pierR = pierL.clone();
    pierR.position.x = DECK_WIDTH * 0.34;
    group.add(pierL, pierR);

    // Jersey side barriers + steel guard rails
    const barrierGeo = new THREE.BoxGeometry(0.65, 0.92, BRIDGE_SEGMENT_LENGTH);
    const bL = new THREE.Mesh(barrierGeo, concreteMat);
    bL.position.set(-DECK_WIDTH * 0.5 + 0.32, 0.46, 0);
    const bR = bL.clone();
    bR.position.x = DECK_WIDTH * 0.5 - 0.32;
    group.add(bL, bR);

    const railGeo = new THREE.BoxGeometry(0.16, 0.14, BRIDGE_SEGMENT_LENGTH);
    const rL = new THREE.Mesh(railGeo, railMat);
    rL.position.set(-DECK_WIDTH * 0.5 + 0.32, 1.28, 0);
    const rR = rL.clone();
    rR.position.x = DECK_WIDTH * 0.5 - 0.32;
    group.add(rL, rR);

    // Rail posts & glowing side edge reflectors
    const postGeo = new THREE.BoxGeometry(0.14, 0.42, 0.14);
    const reflGeo = new THREE.BoxGeometry(0.14, 0.18, 0.48);
    const reflMat = new THREE.MeshBasicMaterial({ color: 0xffa83c });
    for (let z = -BRIDGE_SEGMENT_LENGTH * 0.5 + 6; z < BRIDGE_SEGMENT_LENGTH * 0.5; z += 12) {
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, railMat);
        post.position.set(side * (DECK_WIDTH * 0.5 - 0.32), 1.08, z);
        group.add(post);

        const refl = new THREE.Mesh(reflGeo, reflMat);
        refl.position.set(side * (ROAD_WIDTH * 0.5 + 1.0), 0.7, z);
        group.add(refl);
      }
    }

    // Curved Street Lamps (2 pairs per segment = every 24m)
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.15, 7.6, 6);
    const armGeo = new THREE.BoxGeometry(2.3, 0.13, 0.16);
    const bulbGeo = new THREE.BoxGeometry(0.95, 0.12, 0.32);

    for (const z of [-BRIDGE_SEGMENT_LENGTH * 0.25, BRIDGE_SEGMENT_LENGTH * 0.25]) {
      for (const side of [-1, 1]) {
        const edgeX = side * (DECK_WIDTH * 0.5 - 0.25);
        const pole = new THREE.Mesh(poleGeo, railMat);
        pole.position.set(edgeX, 3.9, z);
        group.add(pole);

        const arm = new THREE.Mesh(armGeo, railMat);
        arm.position.set(edgeX - side * 1.1, 7.62, z);
        group.add(arm);

        const bulb = new THREE.Mesh(bulbGeo, this.lampBulbMat);
        bulb.position.set(edgeX - side * 1.85, 7.52, z);
        group.add(bulb);

        const halo = new THREE.Sprite(this.lampHaloMat);
        halo.position.set(edgeX - side * 1.85, 7.45, z);
        halo.scale.set(5.4, 3.6, 1);
        group.add(halo);
      }
    }

    // Iconic Cable-Stayed Pylon Tower (toggled per PYLON_INTERVAL_SEGMENTS)
    const pylonGroup = new THREE.Group();
    const towerH = 44;
    const legGeo = new THREE.BoxGeometry(1.75, towerH, 2.3);
    const legL = new THREE.Mesh(legGeo, pylonMat);
    legL.position.set(-DECK_WIDTH * 0.5 - 1.15, towerH * 0.5 - 4, 0);
    legL.rotation.z = -0.14;
    const legR = new THREE.Mesh(legGeo, pylonMat);
    legR.position.set(DECK_WIDTH * 0.5 + 1.15, towerH * 0.5 - 4, 0);
    legR.rotation.z = 0.14;
    pylonGroup.add(legL, legR);

    // Crossbeams
    const beamTop = new THREE.Mesh(new THREE.BoxGeometry(15.2, 1.8, 2.0), pylonMat);
    beamTop.position.set(0, 31.5, 0);
    const beamHigh = new THREE.Mesh(new THREE.BoxGeometry(11.8, 1.4, 1.8), pylonMat);
    beamHigh.position.set(0, 38.2, 0);
    pylonGroup.add(beamTop, beamHigh);

    // Glowing architectural cyan LED accents along legs & crossbeam
    const stripGeo = new THREE.BoxGeometry(0.24, 34, 0.24);
    const stL = new THREE.Mesh(stripGeo, pylonStripMat);
    stL.position.set(-DECK_WIDTH * 0.5 - 0.15, 19, 1.18);
    stL.rotation.z = -0.14;
    const stR = new THREE.Mesh(stripGeo, pylonStripMat);
    stR.position.set(DECK_WIDTH * 0.5 + 0.15, 19, 1.18);
    stR.rotation.z = 0.14;
    const stCross = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.28, 0.28), pylonStripMat);
    stCross.position.set(0, 31.5, 1.05);
    pylonGroup.add(stL, stR, stCross);

    // Red aviation warning beacons atop pylon
    const bknGeo = new THREE.SphereGeometry(0.45, 8, 8);
    const bknL = new THREE.Mesh(bknGeo, this.beaconMat);
    bknL.position.set(-5.8, 40.3, 0);
    const bknR = bknL.clone();
    bknR.position.x = 5.8;
    pylonGroup.add(bknL, bknR);

    // Fanned stay cables anchored fore and aft along deck edges
    const cablePts: number[] = [];
    for (const side of [-1, 1]) {
      const anchorX = side * (DECK_WIDTH * 0.5 - 0.2);
      for (let c = 0; c < 6; c++) {
        const topY = 23 + c * 2.55;
        const topX = side * (DECK_WIDTH * 0.5 - 0.7 - c * 0.45);
        const deckZ = 10 + c * 6.4;
        // Forward fan
        cablePts.push(topX, topY, 0, anchorX, 1.2, -deckZ);
        // Rear fan
        cablePts.push(topX, topY, 0, anchorX, 1.2, deckZ);
      }
    }
    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cablePts, 3));
    pylonGroup.add(new THREE.LineSegments(cableGeo, cableMat));

    pylonGroup.visible = false;
    group.add(pylonGroup);

    return { group, z: 0, hasPylon: false, pylonGroup };
  }

  public applyWeather(weather: WeatherType): void {
    this.currentWeather = weather;
    const p = WEATHER_PRESETS[weather];

    this.fog.color.setHex(p.fogColor);
    this.fog.density = p.fogDensity;

    const scene = this.group.parent;
    if (scene && scene instanceof THREE.Scene) {
      if (scene.background instanceof THREE.Color) {
        scene.background.setHex(p.fogColor);
      } else {
        scene.background = new THREE.Color(p.fogColor);
      }
    }

    this.skyMaterial.uniforms.topColor.value.setHex(p.skyTop);
    this.skyMaterial.uniforms.horizonColor.value.setHex(p.skyHorizon);

    this.oceanMaterial.uniforms.uFogColor.value.setHex(p.fogColor);
    this.oceanMaterial.uniforms.uFogDensity.value = p.fogDensity;
    this.oceanMaterial.uniforms.uMoonOpacity.value = p.moonOpacity;

    (this.moonSprite.material as THREE.SpriteMaterial).opacity = 0.72 * p.moonOpacity;
    this.moonMesh.visible = p.moonOpacity > 0.1;
    (this.starsPoints.material as THREE.PointsMaterial).opacity = 0.9 * p.starOpacity;

    this.roadMaterial.roughness = p.roadRoughness;
    this.roadMaterial.metalness = p.roadMetalness;
    this.roadMaterial.envMapIntensity = p.roadEnvIntensity;
    this.roadMaterial.needsUpdate = true;

    this.hemiLight.intensity = p.ambientIntensity;
    this.lampHaloMat.opacity = Math.min(0.92, 0.58 * p.lampGlowStrength);

    this.currentRainOpacity = p.rainOpacity;
    this.rainMaterial.opacity = p.rainOpacity;
    this.rainLines.visible = p.rainOpacity > 0.01;
  }

  public applyQuality(quality: QualityLevel): void {
    const preset = QUALITY_PRESETS[quality];
    this.activeRainDrops = Math.min(this.maxRainDrops, preset.rainCount);
    this.rainGeometry.setDrawRange(0, this.activeRainDrops * 2);
  }

  public updatePlayerLightX(x: number, isBoosting: boolean): void {
    this.playerLight.position.x = x;
    this.playerLight.color.setHex(isBoosting ? 0x3bf0ff : 0x70d8ff);
    this.playerLight.intensity = isBoosting ? 2.4 : 1.25;
  }

  public update(dt: number, dz: number): void {
    this.elapsedTime += dt;
    // Wrap ocean scroll to preserve float32 shader precision during endless runs
    this.oceanScroll = (this.oceanScroll + dz) % 628.3185307;

    this.oceanMaterial.uniforms.uTime.value = this.elapsedTime;
    this.oceanMaterial.uniforms.uScroll.value = this.oceanScroll;

    // Gentle beacon blink atop cable-stayed pylons
    const pulse = 0.55 + 0.45 * Math.sin(this.elapsedTime * 3.8);
    this.beaconMat.emissiveIntensity = 1.6 + pulse * 3.2;

    // Subtle star twinkle
    if (this.currentWeather === 'clear') {
      const mat = this.starsPoints.material as THREE.PointsMaterial;
      mat.opacity = 0.8 + Math.sin(this.elapsedTime * 1.3) * 0.12;
    }

    // Recycle bridge segments seamlessly (zero gap, exact back-to-front placement)
    let minZ = Infinity;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      seg.z += dz;
      if (seg.z < minZ) minZ = seg.z;
    }

    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (seg.z > BRIDGE_RECYCLE_BEHIND) {
        minZ -= BRIDGE_SEGMENT_LENGTH;
        seg.z = minZ;
        const showPylon = this.segmentCounter % PYLON_INTERVAL_SEGMENTS === 0;
        seg.hasPylon = showPylon;
        seg.pylonGroup.visible = showPylon;
        this.segmentCounter++;
      }
      seg.group.position.z = seg.z;
    }

    // Rain particle streak update (zero allocation)
    if (this.rainLines.visible && this.currentRainOpacity > 0.01) {
      const pos = this.rainPositions;
      const speeds = this.rainSpeeds;
      const count = this.activeRainDrops;
      for (let i = 0; i < count; i++) {
        const idx = i * 6;
        let x = pos[idx];
        let y = pos[idx + 1] - speeds[i] * dt;
        let z = pos[idx + 2] + dz * 0.72;

        if (y < 0 || z > 16) {
          x = (Math.random() - 0.5) * 44;
          y = 20 + Math.random() * 10;
          z = -Math.random() * 68;
        }

        const streakLen = 0.85 + dz * 0.25;
        pos[idx] = x;
        pos[idx + 1] = y;
        pos[idx + 2] = z;
        pos[idx + 3] = x - 0.08;
        pos[idx + 4] = y - Math.min(1.45, streakLen);
        pos[idx + 5] = z + Math.min(1.8, streakLen * 0.9);
      }
      (this.rainGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
