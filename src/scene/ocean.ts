import * as THREE from 'three';
import { OCEAN_WAVES, sampleTerrainHeight } from '../sim/terrain';
import { SUN_DIRECTION } from './sky';

export interface OceanSystem {
  mesh: THREE.Mesh;
  update(t: number, cameraPos: THREE.Vector3): void;
}

/**
 * Generates a 512x512 bathymetry & shoreline texture covering [-680, 680]m
 * directly from sampleTerrainHeight(x, z) so turquoise shoals & white surf foam
 * align with millimeter precision to every single island shoreline!
 */
function buildBathymetryTexture(): THREE.DataTexture {
  const size = 512;
  const halfExtent = 680;
  const data = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    const z = ((py / (size - 1)) * 2 - 1) * halfExtent;
    for (let px = 0; px < size; px++) {
      const x = ((px / (size - 1)) * 2 - 1) * halfExtent;
      const terrainH = sampleTerrainHeight(x, z);
      const depth = -terrainH; // >0 water, <=0 land
      // Encode depth [0..16m] into R, coastal surf band into G
      const depthNorm = Math.max(0, Math.min(1, depth / 16.0));
      const shoalGlow = Math.max(0, Math.min(1, 1 - Math.abs(depth - 2.6) / 6.2));
      const surfBand = depth > -0.6 && depth < 3.4 ? Math.max(0, 1 - Math.abs(depth - 0.55) / 2.2) : 0;

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(depthNorm * 255);
      data[idx + 1] = Math.round(surfBand * 255);
      data[idx + 2] = Math.round(shoalGlow * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a high-craft polar/radial ocean mesh (radius 4600m) with dense near/mid-field
 * rings for crisp 3D Gerstner swells and smooth exponential radial spacing to the horizon.
 */
function buildRadialOceanGeometry(): THREE.BufferGeometry {
  const rings = 118;
  const sectors = 128;
  const maxRadius = 4600;

  const vertCount = 1 + rings * sectors;
  const positions = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  // Center vertex
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;

  let vIdx = 1;
  for (let r = 1; r <= rings; r++) {
    const f = r / rings;
    // Dense spacing up to 750m (~4-8m verts), expanding smoothly to 4600m horizon
    const radius = maxRadius * (0.14 * f + 0.86 * Math.pow(f, 2.75));
    for (let s = 0; s < sectors; s++) {
      const theta = (s / sectors) * Math.PI * 2;
      positions[vIdx * 3] = Math.cos(theta) * radius;
      positions[vIdx * 3 + 1] = 0;
      positions[vIdx * 3 + 2] = Math.sin(theta) * radius;
      vIdx++;
    }
  }

  // Center fan
  for (let s = 0; s < sectors; s++) {
    const next = (s + 1) % sectors;
    indices.push(0, 1 + next, 1 + s);
  }

  // Concentric quads
  for (let r = 0; r < rings - 1; r++) {
    const ringStart = 1 + r * sectors;
    const nextStart = ringStart + sectors;
    for (let s = 0; s < sectors; s++) {
      const next = (s + 1) % sectors;
      const a = ringStart + s;
      const b = ringStart + next;
      const c = nextStart + s;
      const d = nextStart + next;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function createOceanSystem(): OceanSystem {
  const geo = buildRadialOceanGeometry();
  const bathyTex = buildBathymetryTexture();

  // Pack our 5 shared Gerstner wave components into GLSL vec4 uniforms
  // uWaveDirAmp[i] = (dx, dz, amp, k = 2*PI/wavelength)
  // uWaveSpeed[i] = speed
  const waveDirAmp: THREE.Vector4[] = [];
  const waveSpeed: number[] = [];
  for (let i = 0; i < OCEAN_WAVES.length; i++) {
    const w = OCEAN_WAVES[i];
    waveDirAmp.push(new THREE.Vector4(w.dx, w.dz, w.amp, (Math.PI * 2) / w.wavelength));
    waveSpeed.push(w.speed);
  }

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIRECTION.clone() },
      uBathyTex: { value: bathyTex },
      uBathyHalfExtent: { value: 680.0 },
      uWaveDirAmp: { value: waveDirAmp },
      uWaveSpeed: { value: waveSpeed },
      uHorizonColor: { value: new THREE.Color(0.76, 0.90, 0.98) },
      uSkyZenith: { value: new THREE.Color(0.08, 0.36, 0.74) },
      uSkyMid: { value: new THREE.Color(0.28, 0.63, 0.91) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uWaveDirAmp[5];
      uniform float uWaveSpeed[5];

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vWaveCrest;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float distFromCenter = length(wp.xz);
        // Smooth far-field attenuation prevents aliasing near the horizon
        float atten = 1.0 - smoothstep(950.0, 3200.0, distFromCenter);

        float y = 0.0;
        float dYdX = 0.0;
        float dYdZ = 0.0;

        for (int i = 0; i < 5; i++) {
          vec4 w = uWaveDirAmp[i];
          float phase = w.w * (w.x * wp.x + w.y * wp.z) - uWaveSpeed[i] * uTime;
          float s = sin(phase);
          float c = cos(phase);
          float amp = w.z * atten;
          y += amp * s;
          float slope = amp * w.w * c;
          dYdX += slope * w.x;
          dYdZ += slope * w.y;
        }

        wp.y = y;
        vWorldPos = wp.xyz;
        vNormal = normalize(vec3(-dYdX, 1.0, -dYdZ));
        vWaveCrest = clamp((y + 0.55) / 1.65, 0.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform sampler2D uBathyTex;
      uniform float uBathyHalfExtent;
      uniform vec3 uHorizonColor;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyMid;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vWaveCrest;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = m * p * 2.04;
          a *= 0.5;
        }
        return v;
      }

      // High-frequency scrolling capillary wavelets for sparkling sunlit ocean glints
      vec3 computeMicroNormal(vec2 xz, float dist) {
        float fade = 1.0 - smoothstep(280.0, 2200.0, dist);
        float e = 0.35;
        vec2 p1 = xz * 0.19 + vec2(uTime * 0.42, -uTime * 0.28);
        vec2 p2 = xz * 0.41 + vec2(-uTime * 0.55, uTime * 0.36);
        vec2 p3 = xz * 0.88 + vec2(uTime * 0.72, uTime * 0.48);

        float h0 = noise(p1) * 0.52 + noise(p2) * 0.32 + noise(p3) * 0.16;
        float hx = noise(p1 + vec2(e * 0.19, 0.0)) * 0.52 + noise(p2 + vec2(e * 0.41, 0.0)) * 0.32 + noise(p3 + vec2(e * 0.88, 0.0)) * 0.16;
        float hz = noise(p1 + vec2(0.0, e * 0.19)) * 0.52 + noise(p2 + vec2(0.0, e * 0.41)) * 0.32 + noise(p3 + vec2(0.0, e * 0.88)) * 0.16;

        float strength = 0.58 * fade;
        return normalize(vec3((h0 - hx) * strength / e, 1.0, (h0 - hz) * strength / e));
      }

      void main() {
        vec3 viewVec = cameraPosition - vWorldPos;
        float dist = length(viewVec);
        vec3 V = viewVec / max(dist, 0.001);

        // Combine Gerstner normal + capillary micro-ripple normal
        vec3 microN = computeMicroNormal(vWorldPos.xz, dist);
        vec3 N = normalize(vec3(vNormal.x + microN.x * 0.65, vNormal.y, vNormal.z + microN.z * 0.65));

        // Sample bathymetry around islands
        vec2 bUV = vWorldPos.xz / (uBathyHalfExtent * 2.0) + 0.5;
        float inBathy = step(0.002, bUV.x) * step(bUV.x, 0.998) * step(0.002, bUV.y) * step(bUV.y, 0.998);
        vec4 bathy = mix(vec4(1.0, 0.0, 0.0, 1.0), texture2D(uBathyTex, clamp(bUV, 0.0, 1.0)), inBathy);
        float depthNorm = bathy.r;   // 0 = shoreline, 1 = deep ocean
        float surfBand = bathy.g;
        float shoalGlow = bathy.b;

        // Deep cobalt-indigo -> coastal sapphire -> glowing turquoise-emerald shallow water
        vec3 deepWater = vec3(0.014, 0.125, 0.285);
        vec3 midWater = vec3(0.025, 0.245, 0.435);
        vec3 shallowTurquoise = vec3(0.085, 0.62, 0.64);
        vec3 reefEmerald = vec3(0.18, 0.78, 0.72);

        vec3 waterBody = mix(midWater, deepWater, smoothstep(0.18, 0.88, depthNorm));
        waterBody = mix(waterBody, shallowTurquoise, (1.0 - smoothstep(0.05, 0.56, depthNorm)) * 0.86);
        waterBody = mix(waterBody, reefEmerald, shoalGlow * 0.45);

        // Subsurface sunlit emerald scatter inside wave crests
        float sss = pow(max(dot(V, -uSunDir + N * 0.45), 0.0), 3.0) * vWaveCrest;
        waterBody += vec3(0.04, 0.34, 0.36) * sss * 0.55;

        // Physically grounded Schlick Fresnel sky reflection
        float ndotv = max(dot(N, V), 0.0);
        float fresnel = 0.025 + 0.975 * pow(1.0 - ndotv, 4.5);

        vec3 R = reflect(-V, N);
        float rElev = clamp(R.y, 0.0, 1.0);
        vec3 reflSky = mix(uHorizonColor, uSkyMid, pow(rElev, 0.48));
        reflSky = mix(reflSky, uSkyZenith, pow(rElev, 1.25));
        // Subtle cloud reflection shimmer on ocean surface
        float reflCloud = smoothstep(0.56, 0.80, fbm(R.xz / (rElev + 0.25) * 0.65 + vec2(uTime * 0.005, 0.0)));
        reflSky = mix(reflSky, vec3(0.96, 0.98, 1.0), reflCloud * 0.42 * smoothstep(0.04, 0.25, rElev));

        vec3 color = mix(waterBody, reflSky, clamp(fresnel * 0.92, 0.06, 0.92));

        // Dual-lobe crisp sunlit golden-silver wave glints (GGX-like broad sheen + tight diamond sparkle)
        vec3 H = normalize(uSunDir + V);
        float ndoth = max(dot(N, H), 0.0);
        float specBroad = pow(ndoth, 95.0) * 0.42;
        float specSharp = pow(ndoth, 720.0) * 2.85;
        vec3 sunTint = vec3(1.0, 0.95, 0.84);
        color += sunTint * (specBroad + specSharp);

        // Lacy animated white coastal shoreline surf foam around island reefs
        if (surfBand > 0.01) {
          float foamNoise = fbm(vWorldPos.xz * 0.18 + vec2(uTime * 0.35, -uTime * 0.22));
          float wavePulse = 0.5 + 0.5 * sin(depthNorm * 28.0 - uTime * 2.6 + foamNoise * 4.5);
          float foamMask = smoothstep(0.28, 0.72, surfBand * (0.65 + 0.75 * wavePulse) * (0.55 + 0.85 * foamNoise));
          vec3 foamCol = vec3(0.93, 0.97, 1.0);
          color = mix(color, foamCol, clamp(foamMask * 0.88, 0.0, 0.9));
        }

        // Subtle open-ocean whitecap lace on steepest wave crests
        float crestNoise = noise(vWorldPos.xz * 0.28 + vec2(uTime * 0.5, uTime * 0.3));
        float whitecap = smoothstep(0.84, 0.97, vWaveCrest * 0.8 + crestNoise * 0.32) * (1.0 - smoothstep(220.0, 900.0, dist));
        color = mix(color, vec3(0.92, 0.96, 1.0), whitecap * 0.32);

        // Seamless atmospheric horizon mist (100% melts ocean into sky with ZERO boundary line)
        float fogAmt = 1.0 - exp(-pow(dist * 0.00054, 1.65));
        float horizonEdge = smoothstep(1900.0, 4200.0, dist);
        color = mix(color, uHorizonColor, clamp(max(fogAmt, horizonEdge), 0.0, 1.0));

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  return {
    mesh,
    update(t: number, _cameraPos: THREE.Vector3) {
      mat.uniforms.uTime.value = t;
    },
  };
}
