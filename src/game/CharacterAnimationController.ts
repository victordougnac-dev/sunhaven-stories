import * as THREE from 'three';

export type AnimState = 'idle' | 'walk' | 'run' | 'sprint' | 'jump' | 'fall' | 'swim' | 'sit';

export interface HumanoidAppearance {
  skinColor: number;
  shirtColor: number;
  jacketColor?: number;
  pantsColor: number;
  shoeColor: number;
  hairColor: number;
  sunglasses?: boolean;
  hatColor?: number;
}

export interface HumanoidRig {
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  forearmL: THREE.Group;
  armR: THREE.Group;
  forearmR: THREE.Group;
  thighL: THREE.Group;
  shinL: THREE.Group;
  thighR: THREE.Group;
  shinR: THREE.Group;
}

/**
 * Creates a smooth contoured anatomical limb/torso geometry with elliptical cross-section.
 */
function createContouredProfile(
  rings: { y: number; rx: number; rz: number; ox?: number; oz?: number }[],
  radialSegs = 16
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const invR = Math.max(1, rings.length - 1);

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const ox = ring.ox ?? 0;
    const oz = ring.oz ?? 0;
    const v = r / invR;
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2;
      const x = ox + Math.cos(theta) * ring.rx;
      const z = oz + Math.sin(theta) * ring.rz;
      positions.push(x, ring.y, z);
      uvs.push(u, v);
    }
  }

  const ascending = rings.length < 2 || rings[rings.length - 1].y >= rings[0].y;
  const stride = radialSegs + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      if (ascending) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Vertex-sculpts a realistic anatomical head (brow ridge, cheekbones, tapered jaw & chin).
 */
function createSculptedHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.112, 26, 22);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Narrow temple/jaw width subtly
    x *= 0.88;
    // Elongate cranium vertically
    y *= 1.12;

    // Taper lower face into realistic jawline & chin
    if (y < 0.01) {
      const jawT = Math.min(1, (-y + 0.01) / 0.13);
      x *= 1 - jawT * 0.32;
      if (z > 0) {
        z *= 1 - jawT * 0.14;
        // Subtle chin protrusion
        if (y < -0.06 && Math.abs(x) < 0.04) {
          z += 0.012;
        }
      } else {
        // Back of skull curve into neck
        z *= 1 - jawT * 0.38;
      }
    }

    // Cheekbone & brow contour on front face (+Z)
    if (z > 0.04) {
      if (y > 0.015 && y < 0.045) z += 0.008; // brow ridge
      if (y > -0.025 && y < 0.008 && Math.abs(x) > 0.03 && Math.abs(x) < 0.075) z += 0.009; // cheekbones
      if (y > -0.01 && y < 0.025 && Math.abs(x) > 0.018 && Math.abs(x) < 0.055) z -= 0.007; // eye sockets
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Vertex-sculpts layered natural hair locks with irregular strand relief (not a smooth helmet dome).
 */
function createSculptedHairGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.116, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const ang = Math.atan2(x, z);
    // Natural lock ridges & ruffled volume toward front crown
    const wave =
      Math.sin(ang * 9 + y * 24) * 0.0045 +
      Math.cos(ang * 5 - y * 14) * 0.0035;
    x *= 0.91 + wave * 2.2;
    y *= 1.1;
    z *= 1.02 + wave * 2.2;

    if (z > 0.03 && y > 0.03) {
      y += 0.014 * Math.sin(z * 18); // swept front volume
      z += 0.008;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

interface HumanoidTextures {
  clothMap: THREE.CanvasTexture;
  clothBump: THREE.CanvasTexture;
  denimMap: THREE.CanvasTexture;
  denimBump: THREE.CanvasTexture;
  hairMap: THREE.CanvasTexture;
  hairBump: THREE.CanvasTexture;
  hairFadeAlpha: THREE.CanvasTexture;
  irisMap: THREE.CanvasTexture;
  skinMap: THREE.CanvasTexture;
}

let cachedHumanoidTex: HumanoidTextures | null = null;

function getHumanoidTextures(): HumanoidTextures {
  if (cachedHumanoidTex) return cachedHumanoidTex;

  const mkTex = (w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, srgb: boolean) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    draw(ctx);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  };

  const clothMap = mkTex(1024, 1024, (ctx) => {
    ctx.fillStyle = '#efefef';
    ctx.fillRect(0, 0, 1024, 1024);
    for (let y = 0; y < 1024; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.035)';
      ctx.fillRect(0, y, 1024, 1.5);
    }
    for (let x = 0; x < 1024; x += 3) {
      ctx.fillStyle = x % 6 === 0 ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.02)';
      ctx.fillRect(x, 0, 1.5, 1024);
    }
    // Natural linen weave slubbing & soft tension drapes
    for (let k = 0; k < 14; k++) {
      ctx.strokeStyle = k % 2 === 0 ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(80 + k * 64, 90);
      ctx.quadraticCurveTo(512, 460 + (k - 7) * 44, 920 - k * 42, 920);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(510, 0, 4, 1024);
    ctx.fillRect(0, 840, 1024, 4);
  }, true);

  const clothBump = mkTex(128, 128, (ctx) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2400; i++) {
      const v = 108 + Math.floor(Math.random() * 44);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 1);
    }
  }, false);

  const denimMap = mkTex(256, 256, (ctx) => {
    ctx.fillStyle = '#eaedf2';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(0,0,0,0.075)';
    ctx.lineWidth = 1.5;
    for (let i = -256; i < 512; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();
    }
    // Subtle knee & thigh fabric wash highlight
    const grd = ctx.createRadialGradient(128, 128, 12, 128, 128, 105);
    grd.addColorStop(0, 'rgba(255,255,255,0.12)');
    grd.addColorStop(1, 'rgba(0,0,0,0.06)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 256);
    ctx.stroke();
  }, true);

  const denimBump = mkTex(128, 128, (ctx) => {
    ctx.fillStyle = '#7c7c7c';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#9e9e9e';
    for (let i = -128; i < 256; i += 3) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
    }
  }, false);

  const hairMap = mkTex(128, 128, (ctx) => {
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 2) {
      const v = 155 + Math.floor(Math.random() * 90);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, 1.5, 128);
    }
  }, true);

  const hairBump = mkTex(128, 128, (ctx) => {
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 2) {
      const v = 80 + Math.floor(Math.random() * 95);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, 1.5, 128);
    }
  }, false);

  const hairFadeAlpha = mkTex(128, 128, (ctx) => {
    const grd = ctx.createLinearGradient(0, 0, 0, 128);
    grd.addColorStop(0.0, '#ffffff');
    grd.addColorStop(0.45, '#cccccc');
    grd.addColorStop(0.85, '#333333');
    grd.addColorStop(1.0, '#000000');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 128, 128);
  }, false);

  const irisMap = mkTex(128, 128, (ctx) => {
    ctx.fillStyle = '#1b3545';
    ctx.fillRect(0, 0, 128, 128);
    const grd = ctx.createRadialGradient(64, 64, 14, 64, 64, 60);
    grd.addColorStop(0, '#5a9cb8');
    grd.addColorStop(0.6, '#2d5c73');
    grd.addColorStop(1, '#10202b');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 128, 128);
  }, true);

  const skinMap = mkTex(128, 128, (ctx) => {
    ctx.fillStyle = '#f8f2ee';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,235,220,0.08)' : 'rgba(180,105,85,0.055)';
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
    }
  }, true);

  cachedHumanoidTex = {
    clothMap,
    clothBump,
    denimMap,
    denimBump,
    hairMap,
    hairBump,
    hairFadeAlpha,
    irisMap,
    skinMap,
  };
  return cachedHumanoidTex;
}

export function buildHumanoidRig(appearance: HumanoidAppearance): HumanoidRig {
  const root = new THREE.Group();
  const tex = getHumanoidTextures();

  const skinMat = new THREE.MeshStandardMaterial({
    color: appearance.skinColor,
    map: tex.skinMap,
    roughness: 0.58,
    metalness: 0.02,
  });
  const lipMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(appearance.skinColor).multiplyScalar(0.74),
    roughness: 0.42,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: appearance.shirtColor,
    map: tex.clothMap,
    bumpMap: tex.clothBump,
    bumpScale: 0.012,
    roughness: 0.84,
    metalness: 0.02,
  });
  const jacketMat = new THREE.MeshStandardMaterial({
    color: appearance.jacketColor ?? appearance.shirtColor,
    map: tex.clothMap,
    bumpMap: tex.clothBump,
    bumpScale: 0.016,
    roughness: 0.72,
    metalness: 0.04,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: appearance.pantsColor,
    map: tex.denimMap,
    bumpMap: tex.denimBump,
    bumpScale: 0.014,
    roughness: 0.86,
    metalness: 0.02,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: appearance.shoeColor,
    roughness: 0.44,
    metalness: 0.1,
  });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xefefef, roughness: 0.78 });
  const hairMat = new THREE.MeshStandardMaterial({
    color: appearance.hairColor,
    map: tex.hairMap,
    bumpMap: tex.hairBump,
    bumpScale: 0.022,
    roughness: 0.62,
    metalness: 0.08,
  });
  const hairFadeMat = new THREE.MeshStandardMaterial({
    color: appearance.hairColor,
    map: tex.hairMap,
    alphaMap: tex.hairFadeAlpha,
    transparent: true,
    roughness: 0.72,
    depthWrite: false,
  });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf6f6f4, roughness: 0.14 });
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: tex.irisMap,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x07090d, roughness: 0.08 });

  // Pelvis / Hips (~0.94m) with natural posterior glute curve
  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  const pelvisGeo = createContouredProfile([
    { y: -0.1, rx: 0.168, rz: 0.118, oz: -0.01 },
    { y: -0.02, rx: 0.178, rz: 0.128, oz: -0.016 }, // glute fullness
    { y: 0.06, rx: 0.164, rz: 0.116, oz: -0.008 },
    { y: 0.11, rx: 0.154, rz: 0.108, oz: 0.0 },
  ]);
  const pelvis = new THREE.Mesh(pelvisGeo, pantsMat);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const belt = new THREE.Mesh(
    createContouredProfile([
      { y: 0.065, rx: 0.167, rz: 0.118, oz: -0.005 },
      { y: 0.105, rx: 0.16, rz: 0.112, oz: 0.0 },
    ]),
    new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.36, metalness: 0.38 })
  );
  hips.add(belt);

  const buckle = new THREE.Mesh(
    new THREE.BoxGeometry(0.054, 0.042, 0.018),
    new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.2, metalness: 0.9 })
  );
  buckle.position.set(0, 0.085, 0.114);
  hips.add(buckle);

  for (const side of [-1, 1]) {
    const pocket = new THREE.Mesh(
      new THREE.BoxGeometry(0.088, 0.086, 0.014),
      pantsMat
    );
    pocket.position.set(side * 0.072, 0.008, -0.126);
    pocket.rotation.y = side * -0.16;
    hips.add(pocket);
  }

  // Spine & Anatomical S-Curve Athletic Torso
  const spine = new THREE.Group();
  spine.position.y = 0.09;
  hips.add(spine);

  const abdomenGeo = createContouredProfile([
    { y: 0.0, rx: 0.156, rz: 0.112, oz: 0.002 },   // slight relaxed shirt blouse over belt
    { y: 0.09, rx: 0.152, rz: 0.108, oz: 0.008 },  // natural lumbar curve forward
    { y: 0.19, rx: 0.168, rz: 0.118, oz: 0.01 },
  ]);
  const abdomen = new THREE.Mesh(abdomenGeo, appearance.jacketColor !== undefined ? jacketMat : shirtMat);
  abdomen.castShadow = true;
  spine.add(abdomen);

  const chest = new THREE.Group();
  chest.position.y = 0.18;
  spine.add(chest);

  // Muscular upper torso / ribcage / broad sloped trapezius seamlessly meeting sleeves
  const torsoMat = appearance.jacketColor !== undefined ? jacketMat : shirtMat;
  const chestGeo = createContouredProfile([
    { y: -0.01, rx: 0.168, rz: 0.118, oz: 0.01 },
    { y: 0.1, rx: 0.19, rz: 0.132, oz: 0.016 },   // pectoral depth
    { y: 0.2, rx: 0.205, rz: 0.125, oz: 0.004 },  // broad lats / shoulder line
    { y: 0.265, rx: 0.166, rz: 0.102, oz: -0.002 },
    { y: 0.305, rx: 0.106, rz: 0.082, oz: -0.002 }, // trapezius taper
    { y: 0.335, rx: 0.064, rz: 0.064, oz: 0.0 },
  ], 24);
  const chestMesh = new THREE.Mesh(chestGeo, torsoMat);
  chestMesh.castShadow = true;
  chest.add(chestMesh);

  // Inner open-collar shirt V-panel on chest (+Z)
  if (appearance.jacketColor !== undefined) {
    const vShirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.05, 0.27, 12, 1, false, -0.55, 1.1),
      shirtMat
    );
    vShirt.position.set(0, 0.17, 0.072);
    chest.add(vShirt);

    // Tailored collar around base of neck
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 8, 18), jacketMat);
    collar.rotation.x = Math.PI * 0.5 + 0.18;
    collar.position.set(0, 0.322, 0.002);
    chest.add(collar);

    // Coastal silver necklace chain visible inside open linen collar
    const chain = new THREE.Mesh(
      new THREE.TorusGeometry(0.064, 0.0032, 6, 18),
      new THREE.MeshStandardMaterial({ color: 0xe2e6eb, metalness: 0.92, roughness: 0.18 })
    );
    chain.rotation.x = Math.PI * 0.5 + 0.42;
    chain.position.set(0, 0.295, 0.014);
    chest.add(chain);
  }

  // Anatomical Neck + Vertex-Sculpted Head
  const head = new THREE.Group();
  head.position.y = 0.32;
  chest.add(head);

  const neckGeo = createContouredProfile([
    { y: -0.015, rx: 0.064, rz: 0.062, oz: -0.002 },
    { y: 0.04, rx: 0.055, rz: 0.056, oz: 0.004 },
    { y: 0.095, rx: 0.054, rz: 0.058, oz: 0.006 },
  ], 16);
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.castShadow = true;
  head.add(neck);

  const cranium = new THREE.Mesh(createSculptedHeadGeometry(), skinMat);
  cranium.position.set(0, 0.175, 0.006);
  cranium.castShadow = true;
  head.add(cranium);

  // Ears
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), skinMat);
    ear.scale.set(0.38, 1.2, 0.72);
    ear.position.set(side * 0.096, 0.175, -0.004);
    ear.rotation.z = side * -0.1;
    head.add(ear);
  }

  // Sculpted Nose & Subtle Nostril Base
  const noseBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.015, 0.044, 8), skinMat);
  noseBridge.position.set(0, 0.178, 0.105);
  noseBridge.rotation.x = -0.34;
  head.add(noseBridge);
  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), skinMat);
  noseTip.position.set(0, 0.159, 0.114);
  head.add(noseTip);

  // Lips (Upper + Lower lip definition)
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.021, 10, 8), lipMat);
  mouth.scale.set(1.35, 0.34, 0.5);
  mouth.position.set(0, 0.124, 0.095);
  head.add(mouth);

  // Realistic Recessed Eyes with Eyelids & Glossy Irises
  for (const side of [-1, 1]) {
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 10, 8), eyeWhiteMat);
    sclera.scale.set(1.15, 0.68, 0.58);
    sclera.position.set(side * 0.036, 0.192, 0.095);
    head.add(sclera);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0082, 12, 10), irisMat);
    iris.scale.set(1, 1, 0.45);
    iris.position.set(side * 0.036, 0.192, 0.102);
    head.add(iris);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 8), pupilMat);
    pupil.position.set(side * 0.036, 0.192, 0.105);
    head.add(pupil);

    const eyelid = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.006, 10, 1, false, 0, Math.PI), skinMat);
    eyelid.rotation.z = Math.PI * 0.5;
    eyelid.rotation.y = Math.PI * 0.5;
    eyelid.position.set(side * 0.036, 0.196, 0.097);
    head.add(eyelid);

    const brow = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0032, 0.034, 6), hairMat);
    brow.rotation.z = Math.PI * 0.5 + side * -0.1;
    brow.position.set(side * 0.036, 0.21, 0.099);
    head.add(brow);
  }

  // Sculpted Tousled Hair Crown + Tapered Nape & Sideburn Fade (NO smooth helmet sphere!)
  const hairCrown = new THREE.Mesh(createSculptedHairGeometry(), hairMat);
  hairCrown.position.set(0, 0.186, -0.003);
  hairCrown.rotation.x = -0.22;
  hairCrown.castShadow = true;
  head.add(hairCrown);

  // Overlapping back/crown hair locks breaking up silhouette
  for (let l = 0; l < 5; l++) {
    const a = -0.95 + l * 0.48;
    const lock = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), hairMat);
    lock.scale.set(0.85, 1.45, 0.65);
    lock.position.set(Math.sin(a) * 0.072, 0.158 + (l % 2) * 0.012, -Math.cos(a) * 0.088);
    lock.rotation.set(0.24, a, 0);
    head.add(lock);
  }

  // Tapered hairline nape fade onto skin
  const hairFade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.082, 0.068, 0.092, 18, 1, true, Math.PI * 0.55, Math.PI * 0.9),
    hairFadeMat
  );
  hairFade.position.set(0, 0.125, -0.01);
  head.add(hairFade);

  // Subtle sideburns
  for (const side of [-1, 1]) {
    const sb = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.042, 0.024), hairMat);
    sb.position.set(side * 0.091, 0.172, 0.02);
    head.add(sb);
  }

  if (appearance.sunglasses) {
    const shadeMat = new THREE.MeshPhysicalMaterial({
      color: 0x0e131a,
      roughness: 0.06,
      metalness: 0.9,
      clearcoat: 1.0,
    });
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), shadeMat);
      lens.scale.set(1.18, 0.7, 0.3);
      lens.position.set(side * 0.037, 0.192, 0.109);
      head.add(lens);
    }
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.026, 6), shadeMat);
    bridge.rotation.z = Math.PI * 0.5;
    bridge.position.set(0, 0.195, 0.111);
    head.add(bridge);
  }

  if (appearance.hatColor !== undefined) {
    const hatMat = new THREE.MeshStandardMaterial({ color: appearance.hatColor, roughness: 0.72 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.185, 0.014, 20), hatMat);
    brim.position.set(0, 0.27, 0.012);
    head.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.118, 0.085, 20), hatMat);
    crown.position.set(0, 0.308, 0);
    head.add(crown);
  }

  // Seamless Arms: Short-Sleeve Shirt Cuff tucked inside Shoulder Slope + Real Skin Biceps & Sculpted Hands
  const makeArm = (side: -1 | 1): [THREE.Group, THREE.Group] => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.176, 0.214, -0.002);
    chest.add(shoulder);

    const sleeveGeo = createContouredProfile([
      { y: 0.016, rx: 0.018, rz: 0.018, ox: -side * 0.022 },
      { y: -0.012, rx: 0.048, rz: 0.052, ox: -side * 0.008 },
      { y: -0.058, rx: 0.054, rz: 0.056 },
      { y: -0.142, rx: 0.051, rz: 0.053 }, // crisp short-sleeve hem at mid-bicep
      { y: -0.15, rx: 0.032, rz: 0.032 },
    ], 16);
    const sleeve = new THREE.Mesh(sleeveGeo, torsoMat);
    sleeve.castShadow = true;
    shoulder.add(sleeve);

    const lowerBicepGeo = createContouredProfile([
      { y: -0.132, rx: 0.044, rz: 0.046 }, // bare skin emerging from sleeve cuff
      { y: -0.2, rx: 0.043, rz: 0.045 },   // lower bicep / tricep taper
      { y: -0.26, rx: 0.037, rz: 0.038 },  // elbow
      { y: -0.274, rx: 0.022, rz: 0.022 },
    ], 16);
    const bicepSkin = new THREE.Mesh(lowerBicepGeo, skinMat);
    bicepSkin.castShadow = true;
    shoulder.add(bicepSkin);

    const elbow = new THREE.Group();
    elbow.position.y = -0.262;
    shoulder.add(elbow);

    const forearmGeo = createContouredProfile([
      { y: 0.018, rx: 0.022, rz: 0.022 },
      { y: 0.002, rx: 0.037, rz: 0.038 },
      { y: -0.075, rx: 0.04, rz: 0.041 }, // forearm muscle
      { y: -0.23, rx: 0.027, rz: 0.029 }, // wrist
    ], 16);
    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    forearm.castShadow = true;
    elbow.add(forearm);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), skinMat);
    palm.scale.set(0.65, 1.15, 0.92);
    palm.position.y = -0.258;
    elbow.add(palm);

    // Sculpted relaxed curled fingers + thumb
    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.056, 0.048), skinMat);
    fingers.position.set(side * 0.003, -0.304, 0.008);
    fingers.rotation.z = side * 0.12;
    elbow.add(fingers);

    const thumb = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.036, 8), skinMat);
    thumb.position.set(-side * 0.016, -0.26, 0.025);
    thumb.rotation.z = side * 0.36;
    elbow.add(thumb);

    if (side === -1) {
      const watch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.033, 0.033, 0.018, 12),
        new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.3, metalness: 0.8 })
      );
      watch.position.y = -0.21;
      elbow.add(watch);
      const face = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.022, 0.022),
        new THREE.MeshStandardMaterial({ color: 0xd9e1e8, roughness: 0.15, metalness: 0.9 })
      );
      face.position.set(-0.029, -0.21, 0);
      elbow.add(face);
    }

    return [shoulder, elbow];
  };

  const [armL, forearmL] = makeArm(-1);
  const [armR, forearmR] = makeArm(1);
  armL.rotation.z = -0.085;
  armR.rotation.z = 0.085;

  // Seamless Contoured Legs (natural thigh quad -> knee -> calf -> ankle -> sculpted sneaker)
  const makeLeg = (side: -1 | 1): [THREE.Group, THREE.Group] => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.1, -0.035, -0.004);
    thigh.rotation.y = side * -0.045; // natural relaxed stance splay
    hips.add(thigh);

    const thighGeo = createContouredProfile([
      { y: 0.038, rx: 0.044, rz: 0.044, oz: -0.006 },
      { y: 0.012, rx: 0.085, rz: 0.09, oz: -0.004 },
      { y: -0.14, rx: 0.079, rz: 0.084, oz: 0.008 }, // quadriceps sweep
      { y: -0.32, rx: 0.064, rz: 0.066, oz: 0.004 },
      { y: -0.43, rx: 0.056, rz: 0.058, oz: 0.0 },
      { y: -0.448, rx: 0.035, rz: 0.035 },
    ], 16);
    const upperLeg = new THREE.Mesh(thighGeo, pantsMat);
    upperLeg.castShadow = true;
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.y = -0.43;
    thigh.add(shin);

    const shinGeo = createContouredProfile([
      { y: 0.024, rx: 0.036, rz: 0.036 },
      { y: 0.002, rx: 0.056, rz: 0.058 },
      { y: -0.14, rx: 0.06, rz: 0.066, oz: -0.012 }, // gastrocnemius calf belly
      { y: -0.34, rx: 0.044, rz: 0.048, oz: -0.002 }, // Achilles ankle
      { y: -0.42, rx: 0.041, rz: 0.045 },
    ], 16);
    const lowerLeg = new THREE.Mesh(shinGeo, pantsMat);
    lowerLeg.castShadow = true;
    shin.add(lowerLeg);

    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.435, 0.035);
    shin.add(shoeGroup);

    const shoeUpper = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), shoeMat);
    shoeUpper.scale.set(0.84, 0.65, 1.78);
    shoeUpper.position.y = 0.02;
    shoeUpper.castShadow = true;
    shoeGroup.add(shoeUpper);

    const heelCounter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.052, 0.058, 12, 1, false, Math.PI * 0.55, Math.PI * 0.9),
      new THREE.MeshStandardMaterial({ color: 0x202731, roughness: 0.65 })
    );
    heelCounter.position.set(0, 0.028, -0.064);
    shoeGroup.add(heelCounter);

    const sole = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.06, 0.028, 14), soleMat);
    sole.scale.set(0.88, 1, 1.9);
    sole.position.y = -0.018;
    shoeGroup.add(sole);

    return [thigh, shin];
  };

  const [thighL, shinL] = makeLeg(-1);
  const [thighR, shinR] = makeLeg(1);

  return {
    root,
    hips,
    spine,
    chest,
    head,
    armL,
    forearmL,
    armR,
    forearmR,
    thighL,
    shinL,
    thighR,
    shinR,
  };
}

export class CharacterAnimationController {
  private rig: HumanoidRig;
  private cycle = 0;
  private idleTime = 0;
  private blendWeight = 0;

  constructor(rig: HumanoidRig) {
    this.rig = rig;
  }

  update(dt: number, state: AnimState, speed: number): void {
    this.idleTime += dt;

    const isMoving = state === 'walk' || state === 'run' || state === 'sprint';
    const targetMoveWeight = isMoving ? 1 : 0;
    this.blendWeight = THREE.MathUtils.lerp(this.blendWeight, targetMoveWeight, Math.min(1, dt * 11));

    if (isMoving) {
      const freq = state === 'sprint' ? 11.5 : state === 'run' ? 9.0 : 6.4;
      this.cycle += dt * freq * Math.max(0.55, Math.min(1.4, speed / 5.5));
    }

    const strideAmp = state === 'sprint' ? 0.85 : state === 'run' ? 0.68 : 0.48;
    const armAmp = state === 'sprint' ? 0.92 : state === 'run' ? 0.72 : 0.44;
    const s = Math.sin(this.cycle);
    const c = Math.cos(this.cycle);

    const idleW = 1 - this.blendWeight;
    let thighLX = s * strideAmp * this.blendWeight + idleW * -0.05;
    let thighRX = -s * strideAmp * this.blendWeight + idleW * 0.04;
    let shinLX = Math.max(0, -c * 0.75 + 0.12) * this.blendWeight + idleW * 0.06;
    let shinRX = Math.max(0, c * 0.75 + 0.12) * this.blendWeight + idleW * 0.02;

    let armLX = -s * armAmp * this.blendWeight;
    let armRX = s * armAmp * this.blendWeight;
    let forearmLX = (-0.35 - Math.max(0, s) * 0.45) * this.blendWeight;
    let forearmRX = (-0.35 - Math.max(0, -s) * 0.45) * this.blendWeight;

    let hipsY = 0.94 + Math.abs(c) * 0.05 * this.blendWeight;
    const hipsYaw = idleW * Math.sin(this.idleTime * 0.45) * 0.035;
    let spineX = (state === 'sprint' ? 0.2 : state === 'run' ? 0.1 : 0.03) * this.blendWeight;
    let chestY = s * 0.09 * this.blendWeight;
    let headY = Math.sin(this.idleTime * 0.75) * 0.11 * idleW;

    const breathe = Math.sin(this.idleTime * 2.1);
    armLX += idleW * (0.04 + breathe * 0.02);
    armRX += idleW * (-0.04 - breathe * 0.02);
    forearmLX += idleW * -0.22;
    forearmRX += idleW * -0.18;

    if (state === 'jump' || state === 'fall') {
      thighLX = -0.35;
      thighRX = 0.22;
      shinLX = 0.55;
      shinRX = 0.25;
      armLX = -0.85;
      armRX = -0.65;
      forearmLX = -0.5;
      forearmRX = -0.5;
      spineX = 0.1;
    } else if (state === 'swim') {
      const swimSin = Math.sin(this.idleTime * 6.0);
      hipsY = 0.55;
      spineX = 1.15;
      thighLX = swimSin * 0.45;
      thighRX = -swimSin * 0.45;
      armLX = -1.3 + Math.cos(this.idleTime * 6.0) * 0.7;
      armRX = -1.3 - Math.cos(this.idleTime * 6.0) * 0.7;
      headY = 0;
    } else if (state === 'sit') {
      hipsY = 0.54;
      thighLX = -1.45;
      thighRX = -1.45;
      shinLX = 1.45;
      shinRX = 1.45;
      armLX = -0.25;
      armRX = -0.25;
      forearmLX = -0.65;
      forearmRX = -0.65;
      spineX = -0.05;
    }

    const lerpRate = Math.min(1, dt * 14);
    this.rig.hips.position.y = THREE.MathUtils.lerp(this.rig.hips.position.y, hipsY, lerpRate);
    this.rig.hips.rotation.y = THREE.MathUtils.lerp(this.rig.hips.rotation.y, hipsYaw, lerpRate);
    this.rig.spine.rotation.x = THREE.MathUtils.lerp(this.rig.spine.rotation.x, spineX, lerpRate);
    this.rig.chest.rotation.y = THREE.MathUtils.lerp(this.rig.chest.rotation.y, chestY, lerpRate);
    this.rig.head.rotation.y = THREE.MathUtils.lerp(this.rig.head.rotation.y, headY, lerpRate);

    this.rig.thighL.rotation.x = THREE.MathUtils.lerp(this.rig.thighL.rotation.x, thighLX, lerpRate);
    this.rig.thighR.rotation.x = THREE.MathUtils.lerp(this.rig.thighR.rotation.x, thighRX, lerpRate);
    this.rig.shinL.rotation.x = THREE.MathUtils.lerp(this.rig.shinL.rotation.x, shinLX, lerpRate);
    this.rig.shinR.rotation.x = THREE.MathUtils.lerp(this.rig.shinR.rotation.x, shinRX, lerpRate);

    this.rig.armL.rotation.x = THREE.MathUtils.lerp(this.rig.armL.rotation.x, armLX, lerpRate);
    this.rig.armR.rotation.x = THREE.MathUtils.lerp(this.rig.armR.rotation.x, armRX, lerpRate);
    this.rig.forearmL.rotation.x = THREE.MathUtils.lerp(this.rig.forearmL.rotation.x, forearmLX, lerpRate);
    this.rig.forearmR.rotation.x = THREE.MathUtils.lerp(this.rig.forearmR.rotation.x, forearmRX, lerpRate);
  }
}
