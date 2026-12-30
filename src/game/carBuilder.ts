import * as THREE from 'three';

export type TrafficKind = 'sedan' | 'suv' | 'hatch' | 'van';

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  bodyMaterial: THREE.MeshStandardMaterial;
  tailLightMaterial: THREE.MeshStandardMaterial;
  wheels: THREE.Mesh[];
  frontWheelPivots: THREE.Group[];
  flameLeft?: THREE.Mesh;
  flameRight?: THREE.Mesh;
  headlightBeam?: THREE.Mesh;
  underglow?: THREE.Mesh;
  underglowMaterial?: THREE.MeshBasicMaterial;
  halfWidth: number;
  halfLength: number;
  height: number;
}

// Shared wheel & glass geometries to minimize draw/memory overhead
let sharedGlassMat: THREE.MeshStandardMaterial | null = null;
let sharedTrimMat: THREE.MeshStandardMaterial | null = null;
let sharedTireMat: THREE.MeshStandardMaterial | null = null;
let sharedRimMat: THREE.MeshStandardMaterial | null = null;
let sharedHeadMat: THREE.MeshStandardMaterial | null = null;
let sharedWheelGeo: THREE.CylinderGeometry | null = null;
let sharedRimGeo: THREE.CylinderGeometry | null = null;

function ensureSharedMaterials(): void {
  if (sharedGlassMat) return;
  sharedGlassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1628,
    metalness: 0.9,
    roughness: 0.12,
    envMapIntensity: 1.5,
  });
  sharedTrimMat = new THREE.MeshStandardMaterial({
    color: 0x10131a,
    metalness: 0.4,
    roughness: 0.72,
  });
  sharedTireMat = new THREE.MeshStandardMaterial({
    color: 0x0e1015,
    metalness: 0.1,
    roughness: 0.9,
  });
  sharedRimMat = new THREE.MeshStandardMaterial({
    color: 0x9aa6b8,
    metalness: 0.85,
    roughness: 0.22,
  });
  sharedHeadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdff2ff,
    emissiveIntensity: 3.2,
    roughness: 0.15,
  });
  sharedWheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 14);
  sharedWheelGeo.rotateZ(Math.PI * 0.5);
  sharedRimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.3, 10);
  sharedRimGeo.rotateZ(Math.PI * 0.5);
}

function addWheel(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  radiusScale: number,
  wheelsOut: THREE.Mesh[],
  frontPivotsOut?: THREE.Group[],
): void {
  ensureSharedMaterials();
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);

  const tire = new THREE.Mesh(sharedWheelGeo!, sharedTireMat!);
  tire.scale.set(1, radiusScale, radiusScale);
  const rim = new THREE.Mesh(sharedRimGeo!, sharedRimMat!);
  rim.scale.set(1, radiusScale, radiusScale);
  tire.add(rim);

  pivot.add(tire);
  parent.add(pivot);
  wheelsOut.push(tire);
  if (frontPivotsOut) frontPivotsOut.push(pivot);
}

/**
 * Builds the player's (or remote multiplayer friend's) sleek procedural GT coupe.
 * Faces -Z in local space.
 */
export function buildHeroCar(
  colorHex: number,
  accentHex: number,
  shadowTex: THREE.Texture,
  beamTex: THREE.Texture,
  glowTex: THREE.Texture,
  isLocalPlayer: boolean,
): CarRig {
  ensureSharedMaterials();

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: colorHex,
    metalness: 0.72,
    roughness: 0.22,
    envMapIntensity: 1.45,
  });

  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff3b52,
    emissive: 0xff1e3c,
    emissiveIntensity: 2.8,
    roughness: 0.2,
  });

  // Ground contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.75, 5.4),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.position.y = 0.03;
  root.add(shadow);

  // Subtle neon underglow on wet deck
  const underglowMaterial = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: accentHex,
    transparent: true,
    opacity: isLocalPlayer ? 0.34 : 0.26,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const underglow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 5.9), underglowMaterial);
  underglow.rotation.x = -Math.PI * 0.5;
  underglow.position.y = 0.045;
  root.add(underglow);

  // Lower chassis skirt
  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.34, 4.46), sharedTrimMat!);
  lower.position.set(0, 0.42, 0);
  bodyGroup.add(lower);

  // Main sculpted body deck
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.46, 4.38), bodyMaterial);
  mainBody.position.set(0, 0.68, 0.04);
  bodyGroup.add(mainBody);

  // Sloped front hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.16, 1.55), bodyMaterial);
  hood.position.set(0, 0.89, -1.24);
  hood.rotation.x = 0.1;
  bodyGroup.add(hood);

  // Cabin greenhouse
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.48, 1.98), sharedGlassMat!);
  cabin.position.set(0, 1.08, 0.22);
  bodyGroup.add(cabin);

  // Roof cap painted
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 1.24), bodyMaterial);
  roof.position.set(0, 1.33, 0.28);
  bodyGroup.add(roof);

  // Rear deck fastback slope
  const rearSlope = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.14, 0.82), sharedGlassMat!);
  rearSlope.position.set(0, 1.1, 1.35);
  rearSlope.rotation.x = 0.42;
  bodyGroup.add(rearSlope);

  // Side fenders for muscular stance
  const fenderGeo = new THREE.BoxGeometry(0.12, 0.38, 0.98);
  const fL = new THREE.Mesh(fenderGeo, bodyMaterial);
  fL.position.set(-0.94, 0.72, -1.32);
  const fR = fL.clone();
  fR.position.x = 0.94;
  const rL = new THREE.Mesh(fenderGeo, bodyMaterial);
  rL.position.set(-0.95, 0.74, 1.34);
  const rR = rL.clone();
  rR.position.x = 0.95;
  bodyGroup.add(fL, fR, rL, rR);

  // Side mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.24, 0.1, 0.18);
  const mL = new THREE.Mesh(mirrorGeo, bodyMaterial);
  mL.position.set(-0.96, 0.98, -0.56);
  const mR = mL.clone();
  mR.position.x = 0.96;
  bodyGroup.add(mL, mR);

  // Rear GT spoiler wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.06, 0.34), sharedTrimMat!);
  wing.position.set(0, 1.22, 2.02);
  wing.rotation.x = -0.1;
  const wingEdge = new THREE.Mesh(
    new THREE.BoxGeometry(1.86, 0.03, 0.06),
    bodyMaterial,
  );
  wingEdge.position.set(0, 1.24, 2.16);
  const strutGeo = new THREE.BoxGeometry(0.08, 0.3, 0.2);
  const sL = new THREE.Mesh(strutGeo, sharedTrimMat!);
  sL.position.set(-0.56, 1.06, 1.98);
  const sR = sL.clone();
  sR.position.x = 0.56;
  bodyGroup.add(wing, wingEdge, sL, sR);

  // Emissive front LED headlights
  const headGeo = new THREE.BoxGeometry(0.46, 0.11, 0.08);
  const hL = new THREE.Mesh(headGeo, sharedHeadMat!);
  hL.position.set(-0.62, 0.73, -2.18);
  const hR = hL.clone();
  hR.position.x = 0.62;
  bodyGroup.add(hL, hR);

  // Signature continuous LED rear taillight bar
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.11, 0.09), tailLightMaterial);
  tailBar.position.set(0, 0.76, 2.24);
  bodyGroup.add(tailBar);

  // Subtle rear accent strip so car silhouette reads clearly at night
  const accentTrim = new THREE.Mesh(
    new THREE.BoxGeometry(1.56, 0.04, 0.06),
    new THREE.MeshBasicMaterial({ color: accentHex }),
  );
  accentTrim.position.set(0, 0.45, 2.29);
  bodyGroup.add(accentTrim);

  // Twin metallic exhaust rings
  const exhaustGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.14, 10);
  exhaustGeo.rotateX(Math.PI * 0.5);
  const exL = new THREE.Mesh(exhaustGeo, sharedRimMat!);
  exL.position.set(-0.46, 0.36, 2.27);
  const exR = exL.clone();
  exR.position.x = 0.46;
  bodyGroup.add(exL, exR);

  // Rear diffuser + twin exhaust pipes
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.18, 0.12), sharedTrimMat!);
  diffuser.position.set(0, 0.36, 2.24);
  bodyGroup.add(diffuser);

  const flameGeo = new THREE.ConeGeometry(0.11, 0.85, 8);
  flameGeo.rotateX(Math.PI * 0.5);
  flameGeo.translate(0, 0, 0.42);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x3be8ff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameLeft = new THREE.Mesh(flameGeo, flameMat);
  flameLeft.position.set(-0.46, 0.36, 2.28);
  flameLeft.visible = false;
  const flameRight = new THREE.Mesh(flameGeo, flameMat);
  flameRight.position.set(0.46, 0.36, 2.28);
  flameRight.visible = false;
  bodyGroup.add(flameLeft, flameRight);

  // Ground headlight beam projection decal
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    transparent: true,
    opacity: isLocalPlayer ? 0.55 : 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headlightBeam = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 17.5), beamMat);
  headlightBeam.rotation.x = -Math.PI * 0.5;
  headlightBeam.position.set(0, 0.07, -10.8);
  root.add(headlightBeam);

  // Wheels
  const wheels: THREE.Mesh[] = [];
  const frontWheelPivots: THREE.Group[] = [];
  addWheel(root, -0.94, 0.36, -1.36, 1.0, wheels, frontWheelPivots);
  addWheel(root, 0.94, 0.36, -1.36, 1.0, wheels, frontWheelPivots);
  addWheel(root, -0.95, 0.36, 1.38, 1.03, wheels);
  addWheel(root, 0.95, 0.36, 1.38, 1.03, wheels);

  return {
    root,
    bodyGroup,
    bodyMaterial,
    tailLightMaterial,
    wheels,
    frontWheelPivots,
    flameLeft,
    flameRight,
    headlightBeam,
    underglow,
    underglowMaterial,
    halfWidth: 0.96,
    halfLength: 2.25,
    height: 1.36,
  };
}

/**
 * Builds distinct procedural traffic vehicles facing -Z (same direction as player).
 */
export function buildTrafficCar(
  kind: TrafficKind,
  colorHex: number,
  shadowTex: THREE.Texture,
  beamTex: THREE.Texture,
): CarRig {
  ensureSharedMaterials();
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: colorHex,
    metalness: 0.52,
    roughness: 0.36,
    envMapIntensity: 1.0,
  });

  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff2b3d,
    emissive: 0xff1629,
    emissiveIntensity: 2.4,
    roughness: 0.25,
  });

  let width = 1.82;
  let length = 4.25;
  let height = 1.4;
  let bodyH = 0.54;
  let cabinW = 1.54;
  let cabinH = 0.54;
  let cabinL = 2.15;
  let cabinZ = 0.1;
  let wheelScale = 0.96;

  if (kind === 'suv') {
    width = 1.96;
    length = 4.55;
    height = 1.78;
    bodyH = 0.72;
    cabinW = 1.76;
    cabinH = 0.64;
    cabinL = 2.85;
    cabinZ = 0.32;
    wheelScale = 1.1;
  } else if (kind === 'hatch') {
    width = 1.72;
    length = 3.65;
    height = 1.38;
    bodyH = 0.52;
    cabinW = 1.5;
    cabinH = 0.52;
    cabinL = 1.95;
    cabinZ = 0.28;
    wheelScale = 0.88;
  } else if (kind === 'van') {
    width = 2.08;
    length = 5.15;
    height = 2.12;
    bodyH = 1.05;
    cabinW = 1.98;
    cabinH = 0.76;
    cabinL = 4.45;
    cabinZ = 0.22;
    wheelScale = 1.08;
  }

  // Contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.85, length + 0.9),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.position.y = 0.03;
  root.add(shadow);

  // Subtle forward headlight cast
  const beam = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 10.5),
    new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  beam.rotation.x = -Math.PI * 0.5;
  beam.position.set(0, 0.06, -(length * 0.5 + 5.1));
  root.add(beam);

  // Lower body
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(width, bodyH, length), bodyMaterial);
  chassis.position.set(0, 0.36 + bodyH * 0.5, 0);
  bodyGroup.add(chassis);

  // Cabin glass box
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabinW, cabinH, cabinL), sharedGlassMat!);
  cabin.position.set(0, 0.36 + bodyH + cabinH * 0.45, cabinZ);
  bodyGroup.add(cabin);

  // Painted roof slab
  const roof = new THREE.Mesh(new THREE.BoxGeometry(cabinW - 0.08, 0.08, cabinL - 0.2), bodyMaterial);
  roof.position.set(0, 0.36 + bodyH + cabinH * 0.92, cabinZ);
  bodyGroup.add(roof);

  // Headlights
  const hGeo = new THREE.BoxGeometry(0.36, 0.12, 0.08);
  const hL = new THREE.Mesh(hGeo, sharedHeadMat!);
  hL.position.set(-width * 0.34, 0.62, -length * 0.5 - 0.02);
  const hR = hL.clone();
  hR.position.x = width * 0.34;
  bodyGroup.add(hL, hR);

  // Taillights
  const tGeo = new THREE.BoxGeometry(kind === 'van' ? 0.2 : 0.44, kind === 'van' ? 0.46 : 0.14, 0.09);
  const tL = new THREE.Mesh(tGeo, tailLightMaterial);
  tL.position.set(-width * 0.36, kind === 'van' ? 0.92 : 0.68, length * 0.5 + 0.02);
  const tR = tL.clone();
  tR.position.x = width * 0.36;
  bodyGroup.add(tL, tR);

  // Wheels
  const wheels: THREE.Mesh[] = [];
  const wz = length * 0.31;
  const wx = width * 0.48;
  const wy = 0.36 * wheelScale;
  addWheel(root, -wx, wy, -wz, wheelScale, wheels);
  addWheel(root, wx, wy, -wz, wheelScale, wheels);
  addWheel(root, -wx, wy, wz, wheelScale, wheels);
  addWheel(root, wx, wy, wz, wheelScale, wheels);

  return {
    root,
    bodyGroup,
    bodyMaterial,
    tailLightMaterial,
    wheels,
    frontWheelPivots: [],
    headlightBeam: beam,
    halfWidth: width * 0.5,
    halfLength: length * 0.5,
    height,
  };
}
