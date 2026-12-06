import * as THREE from 'three';
import { sampleOceanSurface } from '../sim/terrain';

interface WakeNode {
  x: number;
  z: number;
  rx: number; // starboard unit right vector
  rz: number;
  speed: number;
}

/**
 * Photorealistic Dual V-Shaped Kelvin Wake + Churning Centerline Propwash Ribbon.
 * Hugs the live Gerstner wave heightfield at every vertex and uses a procedural
 * lacy sea-foam GLSL shader so there are ZERO stiff white bars or wave-clipping seams.
 */
export class VesselWakeRibbon {
  readonly mesh: THREE.Mesh;
  private readonly maxNodes = 64;
  private readonly nodes: WakeNode[] = [];
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly speeds: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private lastSampleX = 1e9;
  private lastSampleZ = 1e9;
  private readonly widthScale: number;

  constructor(widthScale = 1.0, isTarget = false) {
    this.widthScale = widthScale;
    const cols = 5; // 5 transverse columns across wake for silky curvature across wave slopes
    const vertCount = this.maxNodes * cols;
    this.positions = new Float32Array(vertCount * 3);
    this.uvs = new Float32Array(vertCount * 2);
    this.speeds = new Float32Array(vertCount);

    const indices: number[] = [];
    for (let i = 0; i < this.maxNodes - 1; i++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = i * cols + c;
        const b = a + 1;
        const d = (i + 1) * cols + c;
        const e = d + 1;
        indices.push(a, d, b);
        indices.push(b, d, e);
      }
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.geo.setAttribute('aSpeed', new THREE.BufferAttribute(this.speeds, 1));
    this.geo.setIndex(indices);

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: {
        uTime: { value: 0 },
        uTint: { value: isTarget ? new THREE.Color(0.95, 0.98, 1.0) : new THREE.Color(0.92, 0.98, 1.0) },
        uAeroTint: { value: new THREE.Color(0.46, 0.87, 0.90) },
      },
      vertexShader: /* glsl */ `
        attribute float aSpeed;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vSpeed;

        void main() {
          vUv = uv;
          vSpeed = aSpeed;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uTint;
        uniform vec3 uAeroTint;

        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vSpeed;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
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
            p = m * p * 2.1;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          // vUv.x in [0, 1] across wake (-1..+1 centered), vUv.y in [0=bow, 1=far tail]
          float lat = abs(vUv.x * 2.0 - 1.0); // 0 = centerline, 1 = outer edge
          float age = vUv.y;

          // Smooth bow entry & long soft downstream fade
          float bowFade = smoothstep(0.0, 0.045, age);
          float tailFade = pow(1.0 - smoothstep(0.05, 1.0, age), 1.55);
          float edgeFade = 1.0 - smoothstep(0.82, 1.0, lat);
          float speedFactor = clamp(vSpeed / 9.5, 0.15, 1.15);

          // Procedural lacy sea-foam textures anchored to world space so foam stays in water!
          float nLarge = fbm(vWorldPos.xz * 0.24 + vec2(uTime * 0.18, -uTime * 0.14));
          float nFine = fbm(vWorldPos.xz * 0.68 - vec2(uTime * 0.25, uTime * 0.20));
          float lace = smoothstep(0.28 + age * 0.26, 0.78, nLarge * 0.65 + nFine * 0.45);

          // 1. Symmetric Dual V-Shaped Kelvin Bow Arms (crisp near bow, widening & breaking into lace)
          float armCenter = mix(0.26, 0.72, pow(age, 0.75));
          float armWidth = mix(0.11, 0.24, age);
          float kelvinArm = exp(-pow((lat - armCenter) / armWidth, 2.0));
          // Subtle inner secondary Kelvin ripple chevron
          float rippleWave = 0.55 + 0.45 * sin(age * 46.0 - lat * 12.0 + nLarge * 3.0);
          float kelvinFoam = kelvinArm * (0.45 + 0.85 * lace) * (0.72 + 0.28 * rippleWave);

          // 2. Centerline Turbulent Propwash Trail (begins right behind stern, aerated turquoise + white churn)
          float sternStart = smoothstep(0.04, 0.12, age);
          float propWidth = mix(0.14, 0.34, age);
          float propEnv = exp(-pow(lat / propWidth, 2.0)) * sternStart;
          float propChurn = propEnv * (0.38 + 0.82 * lace);

          float foamStrength = clamp((kelvinFoam * 0.92 + propChurn * 0.78) * bowFade * tailFade * edgeFade * speedFactor, 0.0, 1.0);
          if (foamStrength < 0.015) discard;

          // Subtle turquoise aerated water glow around edges, bright sunlit white foam in dense crests
          float brightCore = smoothstep(0.25, 0.72, foamStrength * (0.7 + 0.5 * nFine));
          vec3 col = mix(uAeroTint, uTint, clamp(brightCore * 0.82 + 0.22, 0.0, 1.0));

          // Distance horizon fade so distant wakes melt gracefully into atmospheric perspective
          float camDist = length(cameraPosition - vWorldPos);
          float distFade = 1.0 - smoothstep(850.0, 2200.0, camDist);

          gl_FragColor = vec4(col, foamStrength * 0.82 * distFade);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  reset(): void {
    this.nodes.length = 0;
    this.lastSampleX = 1e9;
    this.lastSampleZ = 1e9;
    this.geo.setDrawRange(0, 0);
  }

  update(x: number, z: number, psi: number, speed: number, t: number): void {
    this.mat.uniforms.uTime.value = t;
    const fwdX = Math.cos(psi);
    const fwdZ = Math.sin(psi);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    // Anchor leading edge right at bow entry point
    const bowX = x + fwdX * 3.4;
    const bowZ = z + fwdZ * 3.4;

    const moved = Math.hypot(bowX - this.lastSampleX, bowZ - this.lastSampleZ);
    if (this.nodes.length === 0) {
      this.nodes.push({ x: bowX, z: bowZ, rx: rightX, rz: rightZ, speed });
      this.lastSampleX = bowX;
      this.lastSampleZ = bowZ;
    } else if (moved >= 1.85) {
      this.nodes.unshift({ x: bowX, z: bowZ, rx: rightX, rz: rightZ, speed });
      if (this.nodes.length > this.maxNodes) this.nodes.pop();
      this.lastSampleX = bowX;
      this.lastSampleZ = bowZ;
    } else {
      // Smoothly glue head node to moving bow every frame (zero gap!)
      this.nodes[0].x = bowX;
      this.nodes[0].z = bowZ;
      this.nodes[0].rx = rightX;
      this.nodes[0].rz = rightZ;
      this.nodes[0].speed = speed;
    }

    const n = this.nodes.length;
    if (n < 2) {
      this.geo.setDrawRange(0, 0);
      return;
    }

    const cols = 5;
    const invN = 1 / (n - 1);

    for (let i = 0; i < n; i++) {
      const node = this.nodes[i];
      const age = i * invN; // 0 = bow, 1 = tail
      // Kelvin wake V-angle expands cleanly from ~1.5m at bow to ~15m downstream
      const halfWidth = (1.6 + age * 15.8) * this.widthScale;

      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1); // 0..1
        const lat = (u * 2 - 1) * halfWidth;
        const vx = node.x + node.rx * lat;
        const vz = node.z + node.rz * lat;
        // Hug exact Gerstner wave height + tiny lift to avoid Z-fighting
        const wy = sampleOceanSurface(vx, vz, t).y + 0.16;

        const vIdx = i * cols + c;
        this.positions[vIdx * 3] = vx;
        this.positions[vIdx * 3 + 1] = wy;
        this.positions[vIdx * 3 + 2] = vz;
        this.uvs[vIdx * 2] = u;
        this.uvs[vIdx * 2 + 1] = age;
        this.speeds[vIdx] = node.speed;
      }
    }

    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aSpeed as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * (cols - 1) * 6);
  }
}

/**
 * Silky Translucent Aerial Flight Ribbon trailing gracefully behind each UAV in clear blue sky.
 */
export class UAVFlightTrail {
  readonly mesh: THREE.Mesh;
  private readonly maxNodes = 72;
  private readonly pts: Array<{ x: number; y: number; z: number; rx: number; rz: number }> = [];
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private lastX = 1e9;
  private lastY = 1e9;
  private lastZ = 1e9;

  constructor() {
    const vertCount = this.maxNodes * 2;
    this.positions = new Float32Array(vertCount * 3);
    this.uvs = new Float32Array(vertCount * 2);

    const indices: number[] = [];
    for (let i = 0; i < this.maxNodes - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.geo.setIndex(indices);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          float crossEdge = 1.0 - abs(vUv.x * 2.0 - 1.0);
          float silkProfile = pow(clamp(crossEdge, 0.0, 1.0), 1.45);
          float lengthFade = pow(1.0 - smoothstep(0.0, 1.0, vUv.y), 1.9);
          float headFade = smoothstep(0.0, 0.05, vUv.y);
          float alpha = silkProfile * lengthFade * headFade * 0.56;
          if (alpha < 0.008) discard;
          vec3 col = mix(vec3(0.45, 0.90, 1.0), vec3(0.95, 0.99, 1.0), silkProfile * 0.72);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  reset(): void {
    this.pts.length = 0;
    this.lastX = 1e9;
    this.geo.setDrawRange(0, 0);
  }

  update(x: number, y: number, z: number, vx: number, vz: number): void {
    const spd = Math.hypot(vx, vz) || 1;
    const rx = -vz / spd;
    const rz = vx / spd;

    const d = Math.hypot(x - this.lastX, y - this.lastY, z - this.lastZ);
    if (this.pts.length === 0) {
      this.pts.push({ x, y, z, rx, rz });
      this.lastX = x;
      this.lastY = y;
      this.lastZ = z;
    } else if (d >= 2.2) {
      this.pts.unshift({ x, y, z, rx, rz });
      if (this.pts.length > this.maxNodes) this.pts.pop();
      this.lastX = x;
      this.lastY = y;
      this.lastZ = z;
    } else {
      this.pts[0].x = x;
      this.pts[0].y = y;
      this.pts[0].z = z;
      this.pts[0].rx = rx;
      this.pts[0].rz = rz;
    }

    const n = this.pts.length;
    if (n < 2) {
      this.geo.setDrawRange(0, 0);
      return;
    }

    const invN = 1 / (n - 1);
    for (let i = 0; i < n; i++) {
      const p = this.pts[i];
      const age = i * invN;
      const hw = 0.85 * (1 - age * 0.65);

      const i2 = i * 2;
      this.positions[i2 * 3] = p.x - p.rx * hw;
      this.positions[i2 * 3 + 1] = p.y;
      this.positions[i2 * 3 + 2] = p.z - p.rz * hw;
      this.uvs[i2 * 2] = 0;
      this.uvs[i2 * 2 + 1] = age;

      this.positions[(i2 + 1) * 3] = p.x + p.rx * hw;
      this.positions[(i2 + 1) * 3 + 1] = p.y;
      this.positions[(i2 + 1) * 3 + 2] = p.z + p.rz * hw;
      this.uvs[(i2 + 1) * 2] = 1;
      this.uvs[(i2 + 1) * 2 + 1] = age;
    }

    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
  }
}
