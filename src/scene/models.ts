import * as THREE from 'three';

/**
 * High-Craft Industrial CAD 3D Models faithful to docs/references/usv_multiview.png
 * and docs/references/uav_multiview.png.
 * Local coordinate convention: +X = forward (bow / nose), +Y = up, +Z = starboard (right).
 */

export interface USVVisualRig {
  root: THREE.Group;
  radarBar: THREE.Object3D;
  beaconMat: THREE.MeshBasicMaterial;
}

export interface UAVVisualRig {
  root: THREE.Group;
  rotors: THREE.Object3D[];
  gimbal: THREE.Object3D;
  strobeMat: THREE.MeshBasicMaterial;
}

// ============================================================================
//  SHARED HIGH-CRAFT PBR MATERIALS
// ============================================================================
const matNavyHull = new THREE.MeshPhysicalMaterial({
  color: 0x0b2547,
  roughness: 0.22,
  metalness: 0.28,
  clearcoat: 0.85,
  clearcoatRoughness: 0.14,
});

const matLowerHullDark = new THREE.MeshPhysicalMaterial({
  color: 0x071a33,
  roughness: 0.30,
  metalness: 0.22,
  clearcoat: 0.6,
});

const matWhiteDeck = new THREE.MeshPhysicalMaterial({
  color: 0xe6eff7,
  roughness: 0.28,
  metalness: 0.16,
  clearcoat: 0.55,
  clearcoatRoughness: 0.2,
});

const matDeckNonSkid = new THREE.MeshStandardMaterial({
  color: 0xc2d0de,
  roughness: 0.72,
  metalness: 0.08,
});

const matRubberFender = new THREE.MeshStandardMaterial({
  color: 0x161b22,
  roughness: 0.84,
  metalness: 0.06,
});

const matCarbon = new THREE.MeshStandardMaterial({
  color: 0x1c222c,
  roughness: 0.38,
  metalness: 0.54,
});

const matBrushedAlloy = new THREE.MeshStandardMaterial({
  color: 0x7c8ea3,
  roughness: 0.32,
  metalness: 0.86,
});

const matDarkMetal = new THREE.MeshStandardMaterial({
  color: 0x283240,
  roughness: 0.30,
  metalness: 0.82,
});

const matCopperCoil = new THREE.MeshStandardMaterial({
  color: 0xb86832,
  roughness: 0.28,
  metalness: 0.90,
});

const matGlassLens = new THREE.MeshPhysicalMaterial({
  color: 0x061424,
  roughness: 0.05,
  metalness: 0.18,
  clearcoat: 1.0,
  emissive: 0x0a4468,
  emissiveIntensity: 0.42,
});

const matTintedVisor = new THREE.MeshPhysicalMaterial({
  color: 0x091726,
  roughness: 0.08,
  metalness: 0.35,
  clearcoat: 1.0,
});

const matCyanTrim = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
const matAmberTrim = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
const matNavRed = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
const matNavGreen = new THREE.MeshBasicMaterial({ color: 0x22e564 });
const matNavWhite = new THREE.MeshBasicMaterial({ color: 0xebf7ff });

const matTargetHull = new THREE.MeshPhysicalMaterial({
  color: 0x18202c,
  roughness: 0.24,
  metalness: 0.38,
  clearcoat: 0.72,
  clearcoatRoughness: 0.16,
});

const matTargetAccent = new THREE.MeshPhysicalMaterial({
  color: 0xff4926,
  roughness: 0.22,
  metalness: 0.20,
  clearcoat: 0.75,
});

const matTargetStripe = new THREE.MeshBasicMaterial({ color: 0xff7043 });

// ============================================================================
//  SCULPTED 10-STATION TWIN-STEPPED DEEP-V NAVAL HULL & STEALTH CABIN BUILDERS
// ============================================================================
interface HullStation {
  x: number;
  w: number;
  keelY: number;
  chineY: number;
  deckY: number;
  flare: number;
}

const USV_HULL_STATIONS: readonly HullStation[] = [
  { x: -0.50, w: 0.84, keelY: -0.48, chineY: -0.06, deckY: 0.42, flare: 1.02 },
  { x: -0.34, w: 0.94, keelY: -0.52, chineY: -0.06, deckY: 0.44, flare: 1.04 },
  // Aft planing step
  { x: -0.18, w: 1.00, keelY: -0.60, chineY: -0.09, deckY: 0.46, flare: 1.06 },
  { x: -0.02, w: 0.98, keelY: -0.58, chineY: -0.07, deckY: 0.48, flare: 1.08 },
  // Forward planing step
  { x: 0.12, w: 0.90, keelY: -0.56, chineY: -0.04, deckY: 0.51, flare: 1.12 },
  { x: 0.24, w: 0.74, keelY: -0.44, chineY: 0.04, deckY: 0.54, flare: 1.16 },
  { x: 0.35, w: 0.52, keelY: -0.26, chineY: 0.14, deckY: 0.58, flare: 1.20 },
  { x: 0.44, w: 0.26, keelY: -0.04, chineY: 0.28, deckY: 0.62, flare: 1.22 },
  { x: 0.50, w: 0.07, keelY: 0.22, chineY: 0.42, deckY: 0.66, flare: 1.15 },
  { x: 0.53, w: 0.008, keelY: 0.48, chineY: 0.56, deckY: 0.68, flare: 1.00 },
];

/**
 * Builds a precision twin-stepped deep-V hull with sharp flared bow, spray chines,
 * recessed gunwale edge, and optional closed deck cap.
 */
function buildSculptedDeepVHull(length: number, beam: number, depth: number): {
  hullGeo: THREE.BufferGeometry;
  deckGeo: THREE.BufferGeometry;
  fenderCurvePts: THREE.Vector3[];
} {
  const halfB = beam * 0.5;
  const verts: number[] = [];
  const indices: number[] = [];

  // 7-point cross-section per station for crisp chine & flared sheer:
  // 0: keel, 1: stbd lower chine, 2: stbd spray rail, 3: stbd sheer, 4: port sheer, 5: port spray rail, 6: port lower chine
  const ringPts = 7;
  for (const st of USV_HULL_STATIONS) {
    const x = st.x * length;
    const hw = st.w * halfB;
    const hwFlare = hw * st.flare;
    const ky = st.keelY * depth;
    const cy = st.chineY * depth;
    const dy = st.deckY * depth;
    const midY = cy + (dy - cy) * 0.48;

    verts.push(
      x, ky, 0,
      x, cy, hw * 0.78,
      x, midY, hw * 0.96,
      x, dy, hwFlare,
      x, dy, -hwFlare,
      x, midY, -hw * 0.96,
      x, cy, -hw * 0.78,
    );
  }

  for (let i = 0; i < USV_HULL_STATIONS.length - 1; i++) {
    const a = i * ringPts;
    const b = (i + 1) * ringPts;
    for (let k = 0; k < ringPts; k++) {
      const kn = (k + 1) % ringPts;
      indices.push(a + k, b + k, b + kn);
      indices.push(a + k, b + kn, a + kn);
    }
  }

  // Cap stern transom
  indices.push(0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 5, 4, 0, 6, 5);
  // Cap sharp bow stem
  const last = (USV_HULL_STATIONS.length - 1) * ringPts;
  indices.push(last, last + 1, last + 2, last, last + 2, last + 3, last, last + 3, last + 4, last, last + 4, last + 5, last, last + 5, last + 6);

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  hullGeo.setIndex(indices);
  hullGeo.computeVertexNormals();

  // Matching contoured upper deck cap following exact sheer line
  const deckVerts: number[] = [];
  const deckIndices: number[] = [];
  for (const st of USV_HULL_STATIONS) {
    const x = st.x * length;
    const hwFlare = st.w * halfB * st.flare * 0.98;
    const dy = st.deckY * depth + 0.05;
    deckVerts.push(x, dy, hwFlare, x, dy + 0.06, 0, x, dy, -hwFlare);
  }
  for (let i = 0; i < USV_HULL_STATIONS.length - 1; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    deckIndices.push(a, a + 1, b + 1, a, b + 1, b);
    deckIndices.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckVerts, 3));
  deckGeo.setIndex(deckIndices);
  deckGeo.computeVertexNormals();

  // Contoured perimeter gunwale path for rubber rub-rail fender + waterline trim stripes
  const fenderCurvePts: THREE.Vector3[] = [];
  for (let i = 0; i < USV_HULL_STATIONS.length; i++) {
    const st = USV_HULL_STATIONS[i];
    fenderCurvePts.push(new THREE.Vector3(st.x * length, st.deckY * depth, st.w * halfB * st.flare * 1.01));
  }
  for (let i = USV_HULL_STATIONS.length - 2; i >= 0; i--) {
    const st = USV_HULL_STATIONS[i];
    fenderCurvePts.push(new THREE.Vector3(st.x * length, st.deckY * depth, -st.w * halfB * st.flare * 1.01));
  }

  return { hullGeo, deckGeo, fenderCurvePts };
}

/**
 * Builds a multi-faceted stealth tumblehome superstructure matching usv_multiview.png
 * (wide chamfered base tapering inward to an angular crown and forward diamond bow fairing).
 */
function buildStealthSuperstructureGeo(): THREE.BufferGeometry {
  // 5 cross-sectional stations along superstructure: stern bulkhead -> aft peak -> mid bridge -> fwd slope -> nose
  const sections = [
    { x: -2.45, baseW: 1.08, topW: 0.72, baseY: 0.0, topY: 1.18 },
    { x: -1.45, baseW: 1.12, topW: 0.76, baseY: 0.0, topY: 1.38 },
    { x: 0.25, baseW: 1.06, topW: 0.68, baseY: 0.0, topY: 1.32 },
    { x: 1.55, baseW: 0.88, topW: 0.44, baseY: 0.0, topY: 0.82 },
    { x: 3.15, baseW: 0.46, topW: 0.06, baseY: 0.0, topY: 0.34 },
  ];

  // 4-point ring per section: stbd base -> stbd crown -> port crown -> port base
  const verts: number[] = [];
  const indices: number[] = [];
  for (const s of sections) {
    verts.push(
      s.x, s.baseY, s.baseW,
      s.x, s.topY, s.topW,
      s.x, s.topY, -s.topW,
      s.x, s.baseY, -s.baseW,
    );
  }

  for (let i = 0; i < sections.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      indices.push(a + k, b + k, b + kn);
      indices.push(a + k, b + kn, a + kn);
    }
  }
  // Aft & forward end caps
  indices.push(0, 1, 2, 0, 2, 3);
  const last = (sections.length - 1) * 4;
  indices.push(last, last + 2, last + 1, last, last + 3, last + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const usvHullAssets = buildSculptedDeepVHull(11.0, 3.45, 1.9);
const targetHullAssets = buildSculptedDeepVHull(12.4, 3.7, 2.02);
const sharedStealthCabinGeo = buildStealthSuperstructureGeo();

const sharedUsvFenderCurve = new THREE.CatmullRomCurve3(usvHullAssets.fenderCurvePts);
const sharedUsvFenderGeo = new THREE.TubeGeometry(sharedUsvFenderCurve, 44, 0.085, 6, false);
const sharedUsvStripeGeo = new THREE.TubeGeometry(sharedUsvFenderCurve, 44, 0.042, 5, false);

const sharedTargetFenderCurve = new THREE.CatmullRomCurve3(targetHullAssets.fenderCurvePts);
const sharedTargetFenderGeo = new THREE.TubeGeometry(sharedTargetFenderCurve, 44, 0.09, 6, false);
const sharedTargetStripeGeo = new THREE.TubeGeometry(sharedTargetFenderCurve, 44, 0.055, 5, false);

/**
 * Industrial Autonomous USV matching docs/references/usv_multiview.png
 */
export function createUSVModel(groupId: 0 | 1 | 2): USVVisualRig {
  const root = new THREE.Group();

  // 1. Sculpted Twin-Stepped Deep-V Navy Planing Hull + Contoured White Deck
  const hull = new THREE.Mesh(usvHullAssets.hullGeo, matNavyHull);
  hull.position.y = 0.25;
  hull.castShadow = true;
  hull.receiveShadow = true;
  root.add(hull);

  const deck = new THREE.Mesh(usvHullAssets.deckGeo, matWhiteDeck);
  deck.position.y = 0.25;
  deck.receiveShadow = true;
  root.add(deck);

  // Contoured black perimeter rubber rub-rail fender + crisp amber & cyan hull stripes
  const fender = new THREE.Mesh(sharedUsvFenderGeo, matRubberFender);
  fender.position.y = 0.23;
  root.add(fender);

  const stripeAmber = new THREE.Mesh(sharedUsvStripeGeo, matAmberTrim);
  stripeAmber.position.y = 0.32;
  stripeAmber.scale.set(0.996, 1, 0.996);
  root.add(stripeAmber);

  const stripeCyan = new THREE.Mesh(sharedUsvStripeGeo, matCyanTrim);
  stripeCyan.position.y = 0.14;
  stripeCyan.scale.set(0.99, 1, 0.985);
  root.add(stripeCyan);

  // Recessed aft working deck non-skid pad + service hatch + stainless bollards
  const aftPad = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.08, 2.2), matDeckNonSkid);
  aftPad.position.set(-3.75, 1.12, 0);
  root.add(aftPad);

  const fwdHatch = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 0.95), matDeckNonSkid);
  fwdHatch.position.set(3.55, 1.38, 0);
  fwdHatch.rotation.z = 0.04;
  root.add(fwdHatch);

  for (const [bx, bz] of [[-4.7, 0.95], [-4.7, -0.95], [3.9, 0.55], [3.9, -0.55]]) {
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.24, 8), matBrushedAlloy);
    bollard.position.set(bx, bx > 0 ? 1.44 : 1.20, bz);
    root.add(bollard);
  }

  // 2. Sculpted Multi-Faceted Stealth Superstructure
  const cabin = new THREE.Mesh(sharedStealthCabinGeo, matWhiteDeck);
  cabin.position.set(0.1, 1.14, 0);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  root.add(cabin);

  // Forward dark recessed bridge sensor visor + side louver vents
  const fwdVisor = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 1.12), matTintedVisor);
  fwdVisor.position.set(1.12, 2.02, 0);
  fwdVisor.rotation.z = -0.44;
  root.add(fwdVisor);

  for (const side of [-1, 1]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.26, 0.06), matDarkMetal);
    vent.position.set(-0.95, 1.68, side * 0.98);
    vent.rotation.x = side * 0.24;
    root.add(vent);

    // Port red / Starboard green recessed navigation sidelights
    const navLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.10, 0.07),
      side > 0 ? matNavGreen : matNavRed,
    );
    navLight.position.set(0.55, 2.26, side * 0.72);
    root.add(navLight);
  }

  // 3. Forward Tri-Aperture Stabilized Electro-Optical Turret (exact match to front view)
  const eoBase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.26, 14), matWhiteDeck);
  eoBase.position.set(0.58, 2.55, 0);
  root.add(eoBase);

  const eoYokeL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.10), matWhiteDeck);
  eoYokeL.position.set(0.58, 2.82, 0.28);
  root.add(eoYokeL);
  const eoYokeR = eoYokeL.clone();
  eoYokeR.position.z = -0.28;
  root.add(eoYokeR);

  const eoBall = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), matDarkMetal);
  eoBall.position.set(0.60, 2.94, 0);
  root.add(eoBall);

  const eoMainLens = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 12), matGlassLens);
  eoMainLens.rotation.z = Math.PI / 2;
  eoMainLens.position.set(0.84, 2.96, 0.06);
  root.add(eoMainLens);

  const eoIrLens = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.08, 10), matGlassLens);
  eoIrLens.rotation.z = Math.PI / 2;
  eoIrLens.position.set(0.84, 2.93, -0.09);
  root.add(eoIrLens);

  // 4. Raked Airfoil Radar Mast + Rotating Marine X-Band Scanner Bar + SATCOM Dome + Whip
  const mastShape = new THREE.Shape();
  mastShape.moveTo(-0.48, 0);
  mastShape.lineTo(0.42, 0);
  mastShape.lineTo(0.08, 1.32);
  mastShape.lineTo(-0.42, 1.32);
  mastShape.closePath();
  const mastGeo = new THREE.ExtrudeGeometry(mastShape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelSize: 0.05,
    bevelThickness: 0.05,
    bevelSegments: 2,
  });
  mastGeo.center();
  const mast = new THREE.Mesh(mastGeo, matWhiteDeck);
  mast.position.set(-1.35, 3.08, 0);
  mast.castShadow = true;
  root.add(mast);

  // Mast side winglet holding comms whip
  const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.16), matWhiteDeck);
  winglet.position.set(-1.76, 3.56, 0);
  root.add(winglet);

  const radarPivot = new THREE.Group();
  radarPivot.position.set(-1.38, 3.80, 0);
  const radarPed = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.26, 0.28, 12), matWhiteDeck);
  radarPivot.add(radarPed);
  const radarBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 1.88), matWhiteDeck);
  radarBar.position.y = 0.19;
  radarPivot.add(radarBar);
  // Subtle dark waveguide strip on radar scanner face
  const radarStrip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 1.72), matDarkMetal);
  radarStrip.position.y = 0.19;
  radarPivot.add(radarStrip);
  root.add(radarPivot);

  const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.042, 1.35, 6), matCarbon);
  whip.position.set(-1.98, 4.22, 0);
  root.add(whip);

  // 5. Twin Detailed Stern Waterjet Thrusters + Steering Nozzles + Trim Tabs
  for (const side of [-0.72, 0.72]) {
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.58, 12), matDarkMetal);
    shroud.rotation.z = Math.PI / 2;
    shroud.position.set(-5.68, 0.36, side);
    root.add(shroud);

    const nozzleTip = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.32, 12), matBrushedAlloy);
    nozzleTip.rotation.z = Math.PI / 2;
    nozzleTip.position.set(-6.08, 0.36, side);
    root.add(nozzleTip);

    const trimTab = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.52), matDarkMetal);
    trimTab.position.set(-5.72, -0.18, side);
    trimTab.rotation.z = 0.12;
    root.add(trimTab);
  }

  // 6. Group-coded subtle tactical beacon LED on masthead
  const groupColors = [0x00e5ff, 0x38bdf8, 0x2dd4bf];
  const beaconMat = new THREE.MeshBasicMaterial({ color: groupColors[groupId] });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), beaconMat);
  beacon.position.set(-1.98, 4.92, 0);
  root.add(beacon);

  return { root, radarBar: radarPivot, beaconMat };
}

/**
 * High-Contrast Agile Evasion Stealth Fast-Craft Target Vessel
 */
export function createTargetModel(): THREE.Group {
  const root = new THREE.Group();

  const hull = new THREE.Mesh(targetHullAssets.hullGeo, matTargetHull);
  hull.position.y = 0.25;
  hull.castShadow = true;
  root.add(hull);

  const deck = new THREE.Mesh(targetHullAssets.deckGeo, matLowerHullDark);
  deck.position.y = 0.25;
  root.add(deck);

  const fender = new THREE.Mesh(sharedTargetFenderGeo, matRubberFender);
  fender.position.y = 0.24;
  root.add(fender);

  // Bold high-visibility international vermilion waterline racing stripe
  const stripe = new THREE.Mesh(sharedTargetStripeGeo, matTargetStripe);
  stripe.position.y = 0.34;
  stripe.scale.set(0.996, 1, 0.996);
  root.add(stripe);

  // Vermilion faceted bow deck spear accent
  const bowSpearGeo = new THREE.ConeGeometry(1.15, 4.2, 4);
  bowSpearGeo.rotateY(Math.PI / 4);
  bowSpearGeo.rotateZ(-Math.PI / 2);
  bowSpearGeo.scale(1, 0.08, 0.95);
  const bowSpear = new THREE.Mesh(bowSpearGeo, matTargetAccent);
  bowSpear.position.set(3.5, 1.48, 0);
  root.add(bowSpear);

  // Sleek angular stealth interceptor superstructure
  const cabin = new THREE.Mesh(sharedStealthCabinGeo, matTargetHull);
  cabin.position.set(-0.35, 1.18, 0);
  cabin.scale.set(1.06, 0.88, 1.02);
  cabin.castShadow = true;
  root.add(cabin);

  // Vermilion cockpit roof stripe
  const roofAccent = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 1.08), matTargetAccent);
  roofAccent.position.set(-0.85, 2.38, 0);
  root.add(roofAccent);

  // Wrap-around smoked armored interceptor canopy glass
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.42, 1.62), matTintedVisor);
  canopy.position.set(0.95, 1.98, 0);
  canopy.rotation.z = -0.40;
  root.add(canopy);

  // Aggressive forward-swept twin radar/exhaust arch
  for (const side of [-0.72, 0.72]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.35, 0.16), matTargetAccent);
    pillar.position.set(-2.3, 2.72, side);
    pillar.rotation.z = -0.32;
    root.add(pillar);
  }
  const archBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 1.62), matTargetAccent);
  archBar.position.set(-2.08, 3.36, 0);
  root.add(archBar);

  // Twin stern titanium waterjet exhaust nozzles
  for (const side of [-0.78, 0.78]) {
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.78, 12), matBrushedAlloy);
    jet.rotation.z = Math.PI / 2;
    jet.position.set(-6.32, 0.38, side);
    root.add(jet);
  }

  return root;
}

// ============================================================================
//  PRECISION INDUSTRIAL QUADROTOR UAV (matching docs/references/uav_multiview.png)
// ============================================================================

/**
 * Builds a realistic tapered swept airfoil twin-blade composite propeller geometry.
 */
function buildSweptPropellerGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-1.38, 0.01);
  shape.quadraticCurveTo(-0.82, 0.17, -0.18, 0.12);
  shape.lineTo(0.18, 0.12);
  shape.quadraticCurveTo(0.82, 0.17, 1.38, 0.01);
  shape.quadraticCurveTo(1.42, -0.04, 1.32, -0.07);
  shape.quadraticCurveTo(0.74, -0.08, 0.18, -0.07);
  shape.lineTo(-0.18, -0.07);
  shape.quadraticCurveTo(-0.74, -0.08, -1.32, -0.07);
  shape.quadraticCurveTo(-1.42, -0.04, -1.38, 0.01);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.025,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    bevelSegments: 1,
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

/**
 * Builds the sculpted hexagonal-faceted navy carapace fuselage matching uav_multiview.png
 */
function buildUAVCarapaceGeo(): THREE.BufferGeometry {
  const sections = [
    { x: -1.85, bw: 0.64, tw: 0.42, by: -0.32, ty: 0.24 },
    { x: -0.95, bw: 1.02, tw: 0.68, by: -0.44, ty: 0.48 },
    { x: 0.35, bw: 1.06, tw: 0.70, by: -0.44, ty: 0.50 },
    { x: 1.42, bw: 0.72, tw: 0.44, by: -0.30, ty: 0.24 },
    { x: 1.92, bw: 0.34, tw: 0.18, by: -0.14, ty: 0.08 },
  ];
  const verts: number[] = [];
  const indices: number[] = [];
  for (const s of sections) {
    verts.push(
      s.x, s.by, s.bw,
      s.x, s.ty, s.tw,
      s.x, s.ty, -s.tw,
      s.x, s.by, -s.bw,
    );
  }
  for (let i = 0; i < sections.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      indices.push(a + k, b + k, b + kn, a + k, b + kn, a + kn);
    }
  }
  indices.push(0, 1, 2, 0, 2, 3);
  const last = (sections.length - 1) * 4;
  indices.push(last, last + 2, last + 1, last, last + 3, last + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const sharedPropGeo = buildSweptPropellerGeo();
const sharedUavCarapaceGeo = buildUAVCarapaceGeo();

/**
 * Heavy-Duty Maritime Reconnaissance Quadrotor UAV (exact silhouette from uav_multiview.png)
 */
export function createUAVModel(): UAVVisualRig {
  const root = new THREE.Group();

  // 1. Sculpted Deep-Navy Aerodynamic Carapace + Cool-White Chamfered Side Cheek Fairings
  const carapace = new THREE.Mesh(sharedUavCarapaceGeo, matNavyHull);
  carapace.castShadow = true;
  root.add(carapace);

  for (const side of [-1, 1]) {
    // Contoured cool-white side fairing pod
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.56, 0.34), matWhiteDeck);
    cheek.position.set(-0.08, -0.06, side * 0.98);
    root.add(cheek);

    const cheekFwd = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.44, 0.26), matWhiteDeck);
    cheekFwd.position.set(1.18, -0.08, side * 0.74);
    cheekFwd.rotation.y = side * -0.42;
    root.add(cheekFwd);

    // Recessed glowing cyan accent light-pipe tracing carapace seam
    const lightPipe = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.085, 0.08), matCyanTrim);
    lightPipe.position.set(-0.02, 0.28, side * 0.88);
    root.add(lightPipe);
  }

  // Matte-carbon underbelly smart battery bay & avionics tray
  const batteryBay = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.38, 1.24), matCarbon);
  batteryBay.position.set(-0.22, -0.58, 0);
  root.add(batteryBay);

  // 2. Top Contoured RTK/GNSS Mushroom Dome + Offset High-Gain Telemetry Whip
  const gpsStem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.16, 14), matDarkMetal);
  gpsStem.position.set(-0.08, 0.56, 0);
  root.add(gpsStem);

  const gpsDome = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), matWhiteDeck);
  gpsDome.scale.set(1, 0.55, 1);
  gpsDome.position.set(-0.08, 0.62, 0);
  root.add(gpsDome);

  const antBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.24, 8), matDarkMetal);
  antBase.position.set(-0.72, 0.58, 0.42);
  root.add(antBase);
  const antWhip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.068, 1.38, 8), matCarbon);
  antWhip.position.set(-0.72, 1.25, 0.42);
  root.add(antWhip);

  // 3. Vibration-Damped 3-Axis Stabilized Under-Nose EO/IR Gimbal Payload
  const gimbal = new THREE.Group();
  gimbal.position.set(1.05, -0.78, 0);

  // Damper isolation plate + 4 rubber damper spheres
  const dampPlate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.10, 0.62), matCarbon);
  dampPlate.position.y = 0.44;
  gimbal.add(dampPlate);
  for (const dx of [-0.22, 0.22]) {
    for (const dz of [-0.22, 0.22]) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), matRubberFender);
      ball.position.set(dx, 0.34, dz);
      gimbal.add(ball);
    }
  }
  const gArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.48, 0.56), matDarkMetal);
  gArm.position.set(-0.18, 0.12, 0);
  gimbal.add(gArm);

  const gHousing = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), matDarkMetal);
  gimbal.add(gHousing);

  const gBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.30, 0.14, 14), matCarbon);
  gBezel.rotation.z = Math.PI / 2;
  gBezel.position.set(0.32, -0.02, 0);
  gimbal.add(gBezel);

  const gLens = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 14), matGlassLens);
  gLens.rotation.z = Math.PI / 2;
  gLens.position.set(0.38, -0.02, 0);
  gimbal.add(gLens);
  root.add(gimbal);

  // 4. Dual Curved-Tip Carbon Landing Skids (exact match to side profile in uav_multiview.png)
  for (const side of [-1, 1]) {
    const skidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.62, -1.56, side * 1.38),
      new THREE.Vector3(-0.2, -1.56, side * 1.38),
      new THREE.Vector3(1.18, -1.56, side * 1.38),
      new THREE.Vector3(1.56, -1.34, side * 1.38),
    ]);
    const skid = new THREE.Mesh(new THREE.TubeGeometry(skidCurve, 18, 0.068, 8, false), matCarbon);
    root.add(skid);

    for (const sx of [-0.78, 0.48]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.065, 1.32, 8), matCarbon);
      strut.position.set(sx, -1.00, side * 1.04);
      strut.rotation.x = side * 0.42;
      root.add(strut);
    }
  }

  // 5. Four Tapered Carbon-Fiber Diagonal Arms + CNC Brushless Motors + Swept Airfoil Props + Nav LEDs
  const armAngles = [
    { ang: Math.PI * 0.25, navMat: matNavGreen },
    { ang: -Math.PI * 0.25, navMat: matNavRed },
    { ang: Math.PI * 0.75, navMat: matNavWhite },
    { ang: -Math.PI * 0.75, navMat: matNavWhite },
  ];

  const rotorBlurMat = new THREE.MeshBasicMaterial({
    color: 0xdcf0ff,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const rotorOuterRingMat = new THREE.MeshBasicMaterial({
    color: 0xa8dfff,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const rotors: THREE.Object3D[] = [];
  const strobeMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });

  for (let i = 0; i < armAngles.length; i++) {
    const { ang, navMat } = armAngles[i];
    const armLen = 3.35;
    const mx = Math.cos(ang) * armLen;
    const mz = Math.sin(ang) * armLen;

    // Molded arm root clamp
    const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.22, 0.55, 8), matDarkMetal);
    clamp.position.set(Math.cos(ang) * 1.1, 0.04, Math.sin(ang) * 1.1);
    clamp.rotation.z = Math.PI / 2;
    clamp.rotation.y = -ang;
    root.add(clamp);

    // Tapered carbon-fiber arm boom
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.155, armLen, 10), matCarbon);
    arm.position.set(mx * 0.5, 0.06, mz * 0.5);
    arm.rotation.z = Math.PI / 2;
    arm.rotation.y = -ang;
    root.add(arm);

    // CNC Brushless Motor Assembly: lower ESC pod + copper stator ring + anodized motor bell
    const escPod = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.34, 12), matCarbon);
    escPod.position.set(mx, -0.06, mz);
    root.add(escPod);

    const stator = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.14, 14), matCopperCoil);
    stator.position.set(mx, 0.18, mz);
    root.add(stator);

    const motorBell = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 16), matDarkMetal);
    motorBell.position.set(mx, 0.32, mz);
    root.add(motorBell);

    // Recessed arm-tip aviation LED lens bar
    const navLed = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.10, 0.22), navMat);
    navLed.position.set(mx * 1.09, 0.06, mz * 1.09);
    navLed.rotation.y = -ang;
    root.add(navLed);

    // Spinning Swept Airfoil Propeller + Hub Spinner + Dual-Ring Translucent Motion Blur Disc
    const rotorPivot = new THREE.Group();
    rotorPivot.position.set(mx, 0.50, mz);

    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.18, 12), matBrushedAlloy);
    spinner.position.y = 0.08;
    rotorPivot.add(spinner);

    const blade = new THREE.Mesh(sharedPropGeo, matCarbon);
    rotorPivot.add(blade);

    const blurDisc = new THREE.Mesh(new THREE.RingGeometry(0.26, 1.34, 28), rotorBlurMat);
    blurDisc.rotation.x = -Math.PI / 2;
    rotorPivot.add(blurDisc);

    const blurRim = new THREE.Mesh(new THREE.RingGeometry(1.30, 1.44, 28), rotorOuterRingMat);
    blurRim.rotation.x = -Math.PI / 2;
    rotorPivot.add(blurRim);

    root.add(rotorPivot);
    rotors.push(rotorPivot);
  }

  // Aft anti-collision telemetry strobe
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), strobeMat);
  strobe.position.set(-1.90, 0.06, 0);
  root.add(strobe);

  return { root, rotors, gimbal, strobeMat };
}
