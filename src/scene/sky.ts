import * as THREE from 'three';

export const SUN_DIRECTION = new THREE.Vector3(0.54, 0.56, -0.63).normalize();

export interface SkySystem {
  group: THREE.Group;
  update(t: number, cameraPos: THREE.Vector3): void;
  generateEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture;
}

export function createSkySystem(): SkySystem {
  const group = new THREE.Group();

  // 1. Atmospheric Sunny Sky Dome (Rayleigh + Mie Horizon Glow, zero seams)
  const skyGeo = new THREE.SphereGeometry(4800, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: SUN_DIRECTION.clone() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldDir;

      // Fast smooth 2D hash noise for high-altitude cirrus wisps
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = clamp(dir.y, 0.0, 1.0);

        // Clear bright sunny daytime marine sky palette
        vec3 zenithCol = vec3(0.08, 0.36, 0.74);
        vec3 midSkyCol = vec3(0.28, 0.63, 0.91);
        vec3 horizonCol = vec3(0.76, 0.90, 0.98);
        vec3 lowerHaze = vec3(0.66, 0.83, 0.94);

        vec3 col = mix(horizonCol, midSkyCol, pow(elev, 0.44));
        col = mix(col, zenithCol, pow(elev, 1.15));
        if (dir.y < 0.0) {
          col = mix(horizonCol, lowerHaze, clamp(-dir.y * 5.0, 0.0, 1.0));
        }

        // Warm Mie sun scattering & crisp solar disc
        float sunCos = max(dot(dir, uSunDir), 0.0);
        col += vec3(1.0, 0.92, 0.76) * pow(sunCos, 9.0) * 0.28;
        col += vec3(1.0, 0.96, 0.88) * pow(sunCos, 64.0) * 0.45;
        float sunDisc = smoothstep(0.9986, 0.99945, sunCos);
        col += vec3(1.6, 1.5, 1.32) * sunDisc;

        // Soft organic domain-warped cumulus clouds projected onto sky vault
        if (dir.y > 0.015) {
          vec2 cloudUV = dir.xz / (dir.y + 0.22) * 0.48;
          vec2 wind = vec2(uTime * 0.004, uTime * 0.0018);
          vec2 warp = vec2(fbm(cloudUV * 1.1 + wind), fbm(cloudUV * 1.1 - wind + vec2(5.2, 1.3)));
          float c1 = fbm(cloudUV * 1.45 + warp * 0.65 + wind);
          float c2 = fbm(cloudUV * 3.1 - wind * 0.5 + warp * 0.35);
          float density = smoothstep(0.50, 0.78, c1 * 0.75 + c2 * 0.28);
          float horizonFade = smoothstep(0.015, 0.16, dir.y);
          float zenithFade = 1.0 - 0.32 * smoothstep(0.55, 0.94, dir.y);
          density *= horizonFade * zenithFade;

          vec2 sunOffset = uSunDir.xz * 0.05;
          float cLit = fbm((cloudUV + sunOffset) * 1.45 + warp * 0.65 + wind);
          float shade = clamp((c1 - cLit) * 3.2 + 0.65, 0.0, 1.0);
          vec3 cloudShadow = vec3(0.70, 0.81, 0.92);
          vec3 cloudBright = vec3(1.0, 0.995, 0.98) + vec3(0.12, 0.09, 0.05) * pow(sunCos, 4.0);
          vec3 cloudCol = mix(cloudShadow, cloudBright, shade);

          col = mix(col, cloudCol, density * 0.84);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  group.add(skyMesh);

  // 2. Sculpted Soft Volumetric Cumulus Cloud Puffs floating high around outer bay rim
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = 256;
  cloudCanvas.height = 256;
  const ctx = cloudCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const puffs = [
    { x: 128, y: 126, r: 78, a: 0.75 },
    { x: 84, y: 138, r: 58, a: 0.68 },
    { x: 174, y: 136, r: 62, a: 0.66 },
    { x: 112, y: 98, r: 56, a: 0.72 },
    { x: 152, y: 102, r: 52, a: 0.65 },
  ];
  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y - p.r * 0.18, p.r * 0.1, p.x, p.y, p.r);
    g.addColorStop(0, `rgba(255, 255, 255, ${p.a})`);
    g.addColorStop(0.55, `rgba(232, 243, 255, ${p.a * 0.55})`);
    g.addColorStop(1, 'rgba(205, 224, 244, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  const cloudTex = new THREE.CanvasTexture(cloudCanvas);
  cloudTex.colorSpace = THREE.SRGBColorSpace;

  const cloudSprites: Array<{ sprite: THREE.Sprite; baseX: number; baseZ: number; speed: number }> = [];
  const cloudRingCount = 18;
  for (let i = 0; i < cloudRingCount; i++) {
    const ang = (i / cloudRingCount) * Math.PI * 2 + (i % 3) * 0.21;
    const rad = 1150 + (i % 4) * 320;
    const mat = new THREE.SpriteMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.44 + (i % 3) * 0.1,
      depthWrite: false,
      fog: true,
    });
    const sprite = new THREE.Sprite(mat);
    const bx = Math.cos(ang) * rad;
    const bz = Math.sin(ang) * rad;
    const by = 265 + (i % 5) * 42;
    sprite.position.set(bx, by, bz);
    const sx = 340 + (i % 4) * 110;
    const sy = 145 + (i % 3) * 45;
    sprite.scale.set(sx, sy, 1);
    group.add(sprite);
    cloudSprites.push({ sprite, baseX: bx, baseZ: bz, speed: 3.2 + (i % 3) * 1.4 });
  }

  return {
    group,
    update(t: number, cameraPos: THREE.Vector3) {
      skyMat.uniforms.uTime.value = t;
      skyMesh.position.set(cameraPos.x, 0, cameraPos.z);
      for (let i = 0; i < cloudSprites.length; i++) {
        const c = cloudSprites[i];
        c.sprite.position.x = c.baseX + Math.sin(t * 0.012 + i) * 55 + ((t * c.speed) % 900) - 450;
      }
    },
    generateEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envSky = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 16), skyMat.clone());
      envScene.add(envSky);
      const rt = pmrem.fromScene(envScene, 0.03);
      pmrem.dispose();
      envSky.geometry.dispose();
      return rt.texture;
    },
  };
}
