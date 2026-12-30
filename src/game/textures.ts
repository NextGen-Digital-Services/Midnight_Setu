import * as THREE from 'three';

export interface RoadTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/**
 * Generates crisp procedural asphalt road texture with 4 lanes,
 * golden outer edge strips, subtle tire wear, and matching roughness map
 * so wet rain weather creates cinematic specular light streaks.
 */
export function createRoadTextures(): RoadTextureSet {
  const width = 512;
  const height = 1024;

  // Albedo Canvas
  const albedo = document.createElement('canvas');
  albedo.width = width;
  albedo.height = height;
  const ctx = albedo.getContext('2d')!;

  // Base dark coastal asphalt
  ctx.fillStyle = '#181c26';
  ctx.fillRect(0, 0, width, height);

  // Subtle shoulder concrete bands on far left and far right
  const shoulderPx = Math.round((1.6 / 17.2) * width);
  ctx.fillStyle = '#252b38';
  ctx.fillRect(0, 0, shoulderPx, height);
  ctx.fillRect(width - shoulderPx, 0, shoulderPx, height);

  // Asphalt micro-aggregate grain
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const px = (i / 4) % width;
    const isShoulder = px < shoulderPx || px > width - shoulderPx;
    const n = (Math.random() - 0.5) * (isShoulder ? 16 : 22);
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n + 2));
  }
  ctx.putImageData(img, 0, 0);

  // Dark subtle tire tracks down the 4 lanes
  const roadPx = width - shoulderPx * 2;
  const lanePx = roadPx / 4;
  for (let l = 0; l < 4; l++) {
    const cx = shoulderPx + l * lanePx + lanePx * 0.5;
    const grad = ctx.createLinearGradient(cx - lanePx * 0.38, 0, cx + lanePx * 0.38, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.24, 'rgba(6,8,12,0.42)');
    grad.addColorStop(0.5, 'rgba(20,24,34,0.08)');
    grad.addColorStop(0.76, 'rgba(6,8,12,0.42)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - lanePx * 0.4, 0, lanePx * 0.8, height);
  }

  // Emissive map for subtle glowing cat-eye road studs & edge lines
  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = width;
  emissiveCanvas.height = height;
  const eCtx = emissiveCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, width, height);

  // Outer golden-amber shoulder lines
  ctx.fillStyle = '#e8a848';
  ctx.fillRect(shoulderPx - 4, 0, 8, height);
  ctx.fillRect(width - shoulderPx - 4, 0, 8, height);
  eCtx.fillStyle = '#4a3210';
  eCtx.fillRect(shoulderPx - 3, 0, 6, height);
  eCtx.fillRect(width - shoulderPx - 3, 0, 6, height);

  // Subtle dashed cyan-white lane dividers (between lanes 0-1, 1-2, 2-3)
  const dashCount = 4;
  const step = height / dashCount;
  const dashLen = step * 0.42;
  for (let d = 1; d < 4; d++) {
    const x = shoulderPx + d * lanePx;
    ctx.fillStyle = 'rgba(225, 238, 255, 0.88)';
    for (let i = 0; i < dashCount; i++) {
      ctx.fillRect(x - 3, i * step + 28, 6, dashLen);
    }
    // Luminous cat-eye reflector studs
    eCtx.fillStyle = d === 2 ? '#55d8ff' : '#9cc8ff';
    for (let i = 0; i < dashCount; i++) {
      eCtx.fillRect(x - 2, i * step + step * 0.72, 4, 8);
    }
  }

  // Subtle concrete expansion joint lines
  ctx.fillStyle = 'rgba(8,10,16,0.55)';
  ctx.fillRect(0, 0, width, 4);
  ctx.fillRect(0, height * 0.5, width, 4);

  // Roughness Canvas (darker = shinier puddles)
  const rough = document.createElement('canvas');
  rough.width = width;
  rough.height = height;
  const rCtx = rough.getContext('2d')!;
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, width, height);

  // Tire tracks slightly glossier
  for (let l = 0; l < 4; l++) {
    const cx = shoulderPx + l * lanePx + lanePx * 0.5;
    rCtx.fillStyle = '#686868';
    rCtx.fillRect(cx - lanePx * 0.28, 0, lanePx * 0.14, height);
    rCtx.fillRect(cx + lanePx * 0.14, 0, lanePx * 0.14, height);
  }
  // Organic damp patch streaks
  for (let i = 0; i < 42; i++) {
    const px = Math.random() * width;
    const py = Math.random() * height;
    const rx = 18 + Math.random() * 44;
    const ry = 40 + Math.random() * 140;
    const g = rCtx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    g.addColorStop(0, 'rgba(30,30,30,0.65)');
    g.addColorStop(1, 'rgba(30,30,30,0)');
    rCtx.fillStyle = g;
    rCtx.beginPath();
    rCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    rCtx.fill();
  }

  const map = new THREE.CanvasTexture(albedo);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.wrapS = THREE.ClampToEdgeWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, roughnessMap, emissiveMap };
}

/**
 * Generates glowing radial sprite texture for lamp halos, stars, and moon aura.
 */
export function createGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,215,150,0.35)'): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.28, mid);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a soft forward headlight beam cone decal texture.
 */
export function createHeadlightBeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  const grad = ctx.createRadialGradient(128, 240, 6, 128, 210, 225);
  grad.addColorStop(0, 'rgba(225, 242, 255, 0.72)');
  grad.addColorStop(0.32, 'rgba(180, 225, 255, 0.28)');
  grad.addColorStop(0.75, 'rgba(130, 195, 255, 0.06)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(96, 256);
  ctx.lineTo(160, 256);
  ctx.lineTo(256, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a soft elliptical contact shadow under cars.
 */
export function createShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.88)');
  grad.addColorStop(0.65, 'rgba(0,0,0,0.45)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Generates emissive skyscraper window facade texture for distant skyline.
 */
export function createSkylineWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#060c18';
  ctx.fillRect(0, 0, 256, 512);

  const cols = 12;
  const rows = 44;
  const cellW = 256 / cols;
  const cellH = 512 / rows;

  const palette = ['#ffd89b', '#ffbe76', '#8be9fd', '#d6e9ff', '#ff7aa2'];

  for (let r = 1; r < rows - 1; r++) {
    // Cluster lit floors naturally
    const rowActivity = Math.random() * 0.65 + 0.12;
    for (let c = 1; c < cols - 1; c++) {
      if (Math.random() < rowActivity) {
        const pick = Math.random();
        ctx.fillStyle =
          pick < 0.5
            ? palette[0]
            : pick < 0.72
              ? palette[1]
              : pick < 0.88
                ? palette[2]
                : pick < 0.96
                  ? palette[3]
                  : palette[4];
        ctx.globalAlpha = 0.45 + Math.random() * 0.55;
        ctx.fillRect(c * cellW + 4, r * cellH + 3, cellW - 8, cellH - 5);
      }
    }
  }
  ctx.globalAlpha = 1;

  // Bright rooftop beacon stripe
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(0, 0, 256, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a lightweight procedural night-city environment map via PMREM
 * so metallic car bodies and wet asphalt reflect sky, moonlight, cyan skyline,
 * and warm sodium deck lights smoothly at zero runtime cost.
 */
export function createNightEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();

  // Gradient dome
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      topColor: { value: new THREE.Color(0x040b1f) },
      horizonColor: { value: new THREE.Color(0x1f3b66) },
      bottomColor: { value: new THREE.Color(0x02060f) },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vPos;
      void main() {
        float h = normalize(vPos).y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(h, 0.55))
          : mix(horizonColor, bottomColor, pow(-h, 0.4));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Luminous overhead streetlamp strip reflections (warm amber & cool cyan)
  const stripGeo = new THREE.BoxGeometry(1.2, 0.6, 26);
  const warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.0, 2.5, 1.2) });
  const coolMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 3.0, 4.2) });

  const leftStrip = new THREE.Mesh(stripGeo, warmMat);
  leftStrip.position.set(-7, 6.5, 0);
  envScene.add(leftStrip);

  const rightStrip = new THREE.Mesh(stripGeo, warmMat);
  rightStrip.position.set(7, 6.5, 0);
  envScene.add(rightStrip);

  const cyanStrip = new THREE.Mesh(new THREE.BoxGeometry(18, 1.2, 1.5), coolMat);
  cyanStrip.position.set(0, 2.2, -14);
  envScene.add(cyanStrip);

  const moonSphere = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 12, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 3.8, 4.5) }),
  );
  moonSphere.position.set(-8, 11, -13);
  envScene.add(moonSphere);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.04);

  domeGeo.dispose();
  domeMat.dispose();
  stripGeo.dispose();
  warmMat.dispose();
  coolMat.dispose();
  pmrem.dispose();

  return rt.texture;
}
