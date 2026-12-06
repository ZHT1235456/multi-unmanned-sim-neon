import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ISLANDS, sampleTerrainHeight } from '../sim/terrain';
import { SUN_DIRECTION } from './sky';

/**
 * Builds a realistic 3-tier scalloped coastal pine / cypress canopy geometry
 * (compound organic stacked foliage crowns — zero blocky polyhedral balls!).
 */
function buildCoastalPineCanopyGeo(): THREE.BufferGeometry {
  const tiers: THREE.BufferGeometry[] = [];
  const specs = [
    { y: 1.55, r: 1.48, h: 1.65, rot: 0.0 },
    { y: 2.55, r: 1.18, h: 1.52, rot: 0.48 },
    { y: 3.42, r: 0.78, h: 1.32, rot: 1.05 },
  ];

  for (const sp of specs) {
    const g = new THREE.ConeGeometry(sp.r, sp.h, 9, 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const ang = Math.atan2(vz, vx);
      // Organic fluted bough droop & asymmetrical natural irregularity
      const radialWave = 0.84 + 0.24 * Math.sin(ang * 3.0 + sp.rot * 2.0) + 0.12 * Math.cos(ang * 5.0 - sp.rot);
      const droop = vy < 0 ? -0.18 * Math.hypot(vx, vz) : 0;
      pos.setXYZ(i, vx * radialWave, vy + droop + sp.y, vz * radialWave);
    }
    g.computeVertexNormals();
    tiers.push(g.toNonIndexed());
  }

  const merged = mergeGeometries(tiers, false);
  for (const g of tiers) g.dispose();
  return merged!;
}

/**
 * Builds an organic multi-lobe coastal broadleaf shrub / thicket cluster
 * (4 merged overlapping soft foliage puffs hugging cliff shoulders & hillside clearings).
 */
function buildCoastalShrubGeo(): THREE.BufferGeometry {
  const puffs: THREE.BufferGeometry[] = [];
  const offsets = [
    { x: 0.0, y: 0.65, z: 0.0, sx: 1.25, sy: 0.78, sz: 1.18 },
    { x: 0.82, y: 0.48, z: 0.32, sx: 0.92, sy: 0.62, sz: 0.88 },
    { x: -0.74, y: 0.52, z: 0.45, sx: 0.86, sy: 0.66, sz: 0.94 },
    { x: -0.18, y: 0.44, z: -0.78, sx: 0.96, sy: 0.58, sz: 0.84 },
  ];
  for (let p = 0; p < offsets.length; p++) {
    const o = offsets[p];
    const g = new THREE.SphereGeometry(1.0, 9, 7);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n = 0.86 + 0.24 * Math.sin(vx * 3.7 + p * 1.9) * Math.cos(vz * 3.3 - vy * 2.4);
      pos.setXYZ(i, vx * o.sx * n + o.x, vy * o.sy * n + o.y, vz * o.sz * n + o.z);
    }
    g.computeVertexNormals();
    puffs.push(g.toNonIndexed());
  }
  const merged = mergeGeometries(puffs, false);
  for (const g of puffs) g.dispose();
  return merged!;
}

/**
 * Builds an angular fractured coastal basalt boulder geometry for wet rocky shorelines.
 */
function buildCoastalBoulderGeo(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(1.5, 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const crag = 0.76 + 0.34 * Math.abs(Math.sin(vx * 2.4 + vz * 1.8) * Math.cos(vy * 3.1));
    pos.setXYZ(i, vx * crag * 1.25, vy * crag * 0.72 + 0.35, vz * crag * 1.05);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Photorealistic Coastal Archipelago Builder (matching docs/references/islands_terrain.png):
 * - High-resolution sculpted island meshes with procedural rocky strata & crag normal perturbation
 * - 3-tier coastal maritime pine trees (trunks + compound scalloped foliage canopies)
 * - Multi-lobe coastal broadleaf shrubs & thickets
 * - Wet basalt shoreline boulders breaking the surf along rocky headlands
 */
export function createArchipelagoGroup(): THREE.Group {
  const group = new THREE.Group();

  // Custom procedural coastal cliff, stratified limestone/basalt & verdant turf terrain shader
  const terrainMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: SUN_DIRECTION.clone() },
      uFogColor: { value: new THREE.Color(0xc2e6fa) },
      uFogDensity: { value: 0.00046 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vNormal;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec3 vNormal;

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
          p = m * p * 2.07;
          a *= 0.5;
        }
        return v;
      }
      float ridgedFbm(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
          v += a * n * n;
          p = m * p * 2.15;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 baseN = normalize(vNormal);
        float h = vWorldPos.y;

        // Multi-scale coastal rock fracture, horizontal sedimentary strata & turf variation
        float nMacro = fbm(vWorldPos.xz * 0.055);
        float nCrag = ridgedFbm(vWorldPos.xz * 0.16 + vec2(h * 0.12, -h * 0.09));
        float nRock = fbm(vWorldPos.xz * 0.28 + vec2(h * 0.22, -h * 0.16));
        float nFine = noise(vWorldPos.xz * 1.15 + vec2(h * 0.8, h * 0.5));
        float strata = 0.5 + 0.5 * sin(h * 1.65 + nMacro * 6.5 + nCrag * 2.0);

        // Crisp procedural cliff normal bump perturbation
        float e = 0.35;
        float r0 = nCrag * 0.55 + nRock * 0.30 + nFine * 0.15;
        float rx = ridgedFbm((vWorldPos.xz + vec2(e, 0.0)) * 0.16 + vec2(h * 0.12, -h * 0.09)) * 0.55
                 + fbm((vWorldPos.xz + vec2(e, 0.0)) * 0.28 + vec2(h * 0.22, -h * 0.16)) * 0.30
                 + noise((vWorldPos.xz + vec2(e, 0.0)) * 1.15) * 0.15;
        float rz = ridgedFbm((vWorldPos.xz + vec2(0.0, e)) * 0.16 + vec2(h * 0.12, -h * 0.09)) * 0.55
                 + fbm((vWorldPos.xz + vec2(0.0, e)) * 0.28 + vec2(h * 0.22, -h * 0.16)) * 0.30
                 + noise((vWorldPos.xz + vec2(0.0, e)) * 1.15) * 0.15;
        vec3 bump = vec3((r0 - rx) * 1.45, 0.0, (r0 - rz) * 1.45);
        vec3 N = normalize(baseN + bump * 0.55);

        float slope = clamp(N.y, 0.0, 1.0);

        // Documentary sunlit coastal archipelago biome palette (luminous sandy beaches + sunlit granite + lush emerald)
        vec3 cSeabed       = vec3(0.14, 0.44, 0.48);
        vec3 cWetSand      = vec3(0.68, 0.61, 0.47);
        vec3 cDryBeachSand = vec3(0.87, 0.81, 0.67);
        vec3 cDarkCliff    = vec3(0.48, 0.44, 0.38);
        vec3 cWarmCliff    = vec3(0.76, 0.70, 0.58);
        vec3 cSunLimestone = vec3(0.86, 0.80, 0.68);
        vec3 cMeadow       = vec3(0.40, 0.56, 0.20);
        vec3 cPineFloor    = vec3(0.16, 0.33, 0.14);
        vec3 cOliveTurf    = vec3(0.54, 0.65, 0.24);

        // 1. Sunlit weathered coastal granite & limestone cliff faces
        vec3 rockCol = mix(cDarkCliff, cWarmCliff, clamp(strata * 0.52 + nCrag * 0.55, 0.0, 1.0));
        rockCol = mix(rockCol, cSunLimestone, smoothstep(0.55, 0.88, nCrag * strata) * 0.48);
        rockCol *= (0.84 + 0.30 * nFine);

        // 2. Layered lush coastal meadow & deep pine understory above beach/rock belt
        vec3 vegCol = mix(cPineFloor, cMeadow, clamp(nMacro * 0.85 + nFine * 0.25, 0.0, 1.0));
        vegCol = mix(vegCol, cOliveTurf, smoothstep(0.50, 0.85, nRock) * smoothstep(4.2, 20.0, h) * 0.58);

        float vegMask = smoothstep(0.62, 0.80, slope + (nMacro - 0.5) * 0.16) * smoothstep(3.1, 6.0, h);
        vec3 albedo = mix(rockCol, vegCol, vegMask);

        // 3. Bright sunlit sandy beach belt around coastal coves & gently sloping shorelines!
        float beachElev = smoothstep(-1.4, 0.2, h) * (1.0 - smoothstep(2.6, 5.0 + nMacro * 1.4, h));
        float beachSlope = smoothstep(0.54, 0.78, baseN.y + (nMacro - 0.5) * 0.22);
        float beachMask = beachElev * beachSlope;
        float wetWash = 1.0 - smoothstep(0.05, 1.25 + nFine * 0.35, h);
        vec3 sandCol = mix(cDryBeachSand, cWetSand, wetWash * 0.72) * (0.90 + 0.18 * nFine);

        albedo = mix(albedo, sandCol, clamp(beachMask * 0.96, 0.0, 0.96));
        // Subtle damp rock sheen right at waterline on steep rocky headlands (warm dark granite, never muddy black)
        float rockWetMask = (1.0 - smoothstep(0.1, 1.65 + nRock * 0.6, h)) * (1.0 - beachMask);
        albedo = mix(albedo, cDarkCliff * 0.76, rockWetMask * 0.65);

        if (h < -0.5) {
          albedo = mix(albedo, cSeabed, smoothstep(-0.5, -3.8, h));
        }

        // 4. Crisp sunlit lighting, crevice AO, cool azure sky bounce & subtle wet-sand/waterline shimmer
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotl = max(dot(N, uSunDir), 0.0);
        float creviceAO = clamp(0.68 + 0.32 * nCrag * 0.65 + 0.22 * nMacro, 0.58, 1.0);

        vec3 sunCol = vec3(1.24, 1.16, 1.00);
        vec3 skyFill = vec3(0.46, 0.66, 0.86) * (0.5 + 0.5 * N.y);
        vec3 oceanBounce = vec3(0.14, 0.42, 0.48) * max(0.0, -N.y * 0.35 + 0.34) * (1.0 - smoothstep(0.0, 12.0, h));

        vec3 lit = albedo * (sunCol * ndotl * 1.08 + skyFill * 0.56 + oceanBounce * 0.34) * creviceAO;

        float specMask = max(wetWash * beachMask * 0.65, rockWetMask * 0.85);
        if (specMask > 0.04) {
          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 44.0) * specMask * 0.42;
          lit += vec3(0.98, 0.97, 0.94) * spec;
        }

        // Seamless coastal atmospheric haze
        float dist = length(cameraPosition - vWorldPos);
        float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 1.55));
        vec3 finalCol = mix(lit, uFogColor, clamp(fogAmt, 0.0, 0.95));

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });

  const pinePlacements: Array<{ x: number; y: number; z: number; s: number; sy: number; rot: number; tint: number }> = [];
  const shrubPlacements: Array<{ x: number; y: number; z: number; sx: number; sy: number; rot: number; tint: number }> = [];
  const boulderPlacements: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; tint: number }> = [];

  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    const span = isl.baseRadius * 3.1;
    const segs = isl.baseRadius > 55 ? 104 : 64;
    const geo = new THREE.PlaneGeometry(span, span, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const wx = isl.cx + pos.getX(v);
      const wz = isl.cz + pos.getZ(v);
      let h = sampleTerrainHeight(wx, wz);
      // Subtle high-frequency coastal rock ledge crags (visually sharpens cliffs without changing LOS macro-envelope)
      if (h > -1.0) {
        const crag =
          Math.sin(wx * 0.22 + wz * 0.19) * Math.cos(wx * 0.14 - wz * 0.25) * 0.68 +
          Math.sin(wx * 0.41 - wz * 0.37) * 0.28;
        h += crag * Math.min(1, (h + 1.0) * 0.25);
      }
      pos.setY(v, h);
    }
    geo.computeVertexNormals();

    const norm = geo.attributes.normal as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const wx = isl.cx + pos.getX(v);
      const wy = pos.getY(v);
      const wz = isl.cz + pos.getZ(v);
      const ny = norm.getY(v);

      const hHash = Math.abs(Math.sin(wx * 12.9898 + wz * 78.233) * 43758.5453) % 1;
      const h2 = Math.abs(Math.sin(wx * 39.346 + wz * 11.135) * 24634.6345) % 1;

      // 1. Shoreline wet basalt boulders & coastal rocks along tidal surf belt
      if (wy > -0.35 && wy < 2.6 && ny < 0.90 && hHash > 0.87) {
        const s = 0.72 + h2 * 1.15;
        boulderPlacements.push({
          x: wx,
          y: wy - 0.35,
          z: wz,
          sx: s * (0.9 + ((hHash * 7.3) % 1) * 0.5),
          sy: s * (0.62 + ((hHash * 13.1) % 1) * 0.45),
          sz: s * (0.85 + ((h2 * 9.7) % 1) * 0.5),
          rx: (hHash - 0.5) * 0.5,
          ry: h2 * Math.PI * 2,
          tint: h2,
        });
      }

      // 2. Multi-tier coastal maritime pines on mid-to-upper slopes & ridges
      if (wy > 4.2 && ny > 0.65 && hHash > 0.74) {
        const jx = (h2 - 0.5) * 2.6;
        const jz = (((hHash * 29.7) % 1) - 0.5) * 2.6;
        const tx = wx + jx;
        const tz = wz + jz;
        const ty = sampleTerrainHeight(tx, tz);
        if (ty > 3.8) {
          const s = 0.72 + ((hHash * 31.7) % 1) * 0.92;
          pinePlacements.push({
            x: tx,
            y: ty - 0.35,
            z: tz,
            s,
            sy: s * (0.88 + h2 * 0.42),
            rot: (hHash * 97.3) % (Math.PI * 2),
            tint: h2,
          });
        }
      }
      // 3. Low lush coastal broadleaf shrubs & thickets along lower slopes & clearings
      else if (wy > 2.6 && ny > 0.60 && hHash > 0.56 && hHash <= 0.74) {
        const s = 0.68 + h2 * 0.85;
        shrubPlacements.push({
          x: wx,
          y: wy - 0.25,
          z: wz,
          sx: s * (0.95 + ((hHash * 11.3) % 1) * 0.45),
          sy: s * (0.72 + ((h2 * 7.7) % 1) * 0.38),
          rot: (hHash * 63.1) % (Math.PI * 2),
          tint: (hHash * 19.7) % 1,
        });
      }
    }

    const mesh = new THREE.Mesh(geo, terrainMat);
    mesh.position.set(isl.cx, 0, isl.cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  // Instanced Layer A: 3-Tier Coastal Maritime Pines (Trunks + Scalloped Canopies)
  if (pinePlacements.length > 0) {
    const count = Math.min(1350, pinePlacements.length);
    const canopyGeo = buildCoastalPineCanopyGeo();
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 1.85, 6);
    trunkGeo.translate(0, 0.92, 0);

    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.02,
      flatShading: false,
    });
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4b3827,
      roughness: 0.95,
    });

    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, count);
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    canopyInst.castShadow = true;
    canopyInst.receiveShadow = true;

    const cPine1 = new THREE.Color(0x1b4520);
    const cPine2 = new THREE.Color(0x2a5e27);
    const cPine3 = new THREE.Color(0x3e742b);

    for (let k = 0; k < count; k++) {
      const p = pinePlacements[k];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.s, p.sy, p.s);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(k, dummy.matrix);
      trunkInst.setMatrixAt(k, dummy.matrix);

      if (p.tint < 0.5) col.copy(cPine1).lerp(cPine2, p.tint * 2);
      else col.copy(cPine2).lerp(cPine3, (p.tint - 0.5) * 2);
      canopyInst.setColorAt(k, col);
    }
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.instanceMatrix.needsUpdate = true;

    group.add(canopyInst);
    group.add(trunkInst);
  }

  // Instanced Layer B: Multi-Lobe Coastal Broadleaf Shrubs & Thickets
  if (shrubPlacements.length > 0) {
    const count = Math.min(1150, shrubPlacements.length);
    const shrubGeo = buildCoastalShrubGeo();
    const shrubMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.90,
      metalness: 0.02,
      flatShading: false,
    });
    const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, count);
    shrubInst.castShadow = true;
    shrubInst.receiveShadow = true;

    const cS1 = new THREE.Color(0x366424);
    const cS2 = new THREE.Color(0x52802b);
    const cS3 = new THREE.Color(0x6c9134);

    for (let k = 0; k < count; k++) {
      const s = shrubPlacements[k];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.rot, 0);
      dummy.scale.set(s.sx, s.sy, s.sx);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(k, dummy.matrix);

      if (s.tint < 0.5) col.copy(cS1).lerp(cS2, s.tint * 2);
      else col.copy(cS2).lerp(cS3, (s.tint - 0.5) * 2);
      shrubInst.setColorAt(k, col);
    }
    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    group.add(shrubInst);
  }

  // Instanced Layer C: Wet Basalt Shoreline Boulders & Sea-Rocks
  if (boulderPlacements.length > 0) {
    const count = Math.min(480, boulderPlacements.length);
    const boulderGeo = buildCoastalBoulderGeo();
    const boulderMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0.08,
      flatShading: true,
    });
    const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, count);
    boulderInst.castShadow = true;
    boulderInst.receiveShadow = true;

    const cR1 = new THREE.Color(0x6e6559);
    const cR2 = new THREE.Color(0x8e8372);
    const cR3 = new THREE.Color(0xada18d);

    for (let k = 0; k < count; k++) {
      const b = boulderPlacements[k];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(b.rx, b.ry, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      boulderInst.setMatrixAt(k, dummy.matrix);

      if (b.tint < 0.5) col.copy(cR1).lerp(cR2, b.tint * 2);
      else col.copy(cR2).lerp(cR3, (b.tint - 0.5) * 2);
      boulderInst.setColorAt(k, col);
    }
    boulderInst.instanceMatrix.needsUpdate = true;
    if (boulderInst.instanceColor) boulderInst.instanceColor.needsUpdate = true;
    group.add(boulderInst);
  }

  return group;
}
