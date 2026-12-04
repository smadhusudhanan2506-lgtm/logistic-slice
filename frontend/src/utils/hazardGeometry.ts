export type LatLngTuple = [number, number];

function degScale(centerLat: number, radiusKm: number) {
  const latPerKm = 1 / 111.0;
  const cosLat = Math.max(0.4, Math.cos((centerLat * Math.PI) / 180));
  const lngPerKm = 1 / (111.0 * cosLat);
  return {
    dLat: radiusKm * latPerKm,
    dLng: radiusKm * lngPerKm,
  };
}

/**
 * Generates an irregular multi-vertex realistic mountain landslide contour:
 * 1. Jagged upper Failure Scarp Crown (NW crest)
 * 2. Irregular natural sinuous Chute Track hugging hillside gully
 * 3. Realistic lobate Debris Runout Apron at valley base
 */
export function buildLandslideGeometry(
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  animProgress = 1
) {
  const p = Math.max(0.18, Math.min(1, animProgress));
  const { dLat, dLng } = degScale(centerLat, radiusKm);
  const pt = (northFrac: number, eastFrac: number): LatLngTuple => [
    centerLat + northFrac * dLat,
    centerLng + eastFrac * dLng,
  ];

  // Helper to generate jagged organic mountain contour around a spine or ellipse
  const buildJaggedRing = (
    cN: number,
    cE: number,
    rN: number,
    rE: number,
    rotRad: number,
    steps: number,
    seed: number,
    jaggedness = 0.22
  ): LatLngTuple[] => {
    const ring: LatLngTuple[] = [];
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    for (let i = 0; i < steps; i++) {
      const th = (i / steps) * Math.PI * 2;
      const n1 = Math.sin(th * 3 + seed) * 0.55;
      const n2 = Math.cos(th * 7 - seed * 1.7) * 0.35;
      const n3 = Math.sin(th * 13 + seed * 2.3) * 0.22;
      const radMult = 1 + jaggedness * (n1 + n2 + n3);
      const ln = Math.sin(th) * rN * radMult;
      const le = Math.cos(th) * rE * radMult;
      const rn = ln * cosR - le * sinR;
      const re = ln * sinR + le * cosR;
      ring.push(pt(cN + rn, cE + re));
    }
    return ring;
  };

  // 1. Irregular Craggy Upper Failure Scarp Zone (NW crest)
  const triggerPoly = buildJaggedRing(0.60, -0.50, 0.21, 0.25, -0.65, 24, 1.4, 0.24);
  const triggerCenter = pt(0.60, -0.50);

  // Downslope progression
  const pathT = Math.min(1, Math.max(0.16, (p - 0.1) / 0.65));
  const fanT = Math.min(1, Math.max(0.08, (p - 0.42) / 0.58));

  // Build meandering asymmetrical gully ribbon downslope (irregular widths along slope!)
  const spineFrac: [number, number, number][] = [
    [0.54, -0.44, 0.14],
    [0.40, -0.34, 0.12],
    [0.24, -0.20, 0.15],
    [0.10, -0.09, 0.11],
    [-0.04, 0.04, 0.17],
    [-0.18, 0.16, 0.19],
    [-0.30, 0.28, 0.23],
  ];
  const visibleCount = Math.max(2, Math.round(spineFrac.length * pathT));
  const activeSpine = spineFrac.slice(0, visibleCount);

  const leftBank: LatLngTuple[] = [];
  const rightBank: LatLngTuple[] = [];
  activeSpine.forEach(([n, e, w], idx) => {
    const jagL = w * (1 + 0.32 * Math.sin(idx * 2.4 + 0.5));
    const jagR = w * (1 + 0.32 * Math.cos(idx * 2.9 - 0.4));
    // Perpendicular to NW->SE vector is roughly (+0.7, +0.7) / (-0.7, -0.7)
    leftBank.push(pt(n + jagL * 0.72, e + jagL * 0.72));
    rightBank.unshift(pt(n - jagR * 0.72, e - jagR * 0.72));
  });
  const pathPoly: LatLngTuple[] = [...leftBank, ...rightBank];
  const pathCenter = pt(0.10, -0.09);

  // 3. Natural Lobate Debris Runout Toe Apron (at valley floor)
  const fanScale = 0.4 + 0.6 * fanT;
  const debrisFanPoly = buildJaggedRing(-0.34, 0.34, 0.32 * fanScale, 0.38 * fanScale, -0.55, 28, 4.2, 0.26);
  const innerDebrisLobe = buildJaggedRing(-0.33, 0.33, 0.20 * fanScale, 0.24 * fanScale, -0.45, 24, 2.7, 0.22);
  const fanCenter = pt(-0.34, 0.34);

  const flowLine: LatLngTuple[] = activeSpine.map(([n, e]) => pt(n, e));

  return {
    triggerPoly,
    triggerCenter,
    pathPoly,
    pathCenter,
    debrisFanPoly,
    innerDebrisLobe,
    fanCenter,
    flowLine,
    showFan: p > 0.38,
  };
}

/**
 * Generates smooth translucent undulating floodplain lobes + winding natural river channel
 * (Zero square grids, fully translucent over real terrain).
 */
export function buildFloodGeometry(
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  animProgress = 1
) {
  const p = Math.max(0.2, Math.min(1, animProgress));
  const { dLat, dLng } = degScale(centerLat, radiusKm);
  const pt = (n: number, e: number): LatLngTuple => [
    centerLat + n * dLat,
    centerLng + e * dLng,
  ];

  // Sinuous S-curved main river valley backbone
  const spine: [number, number][] = [
    [0.64, -0.76],
    [0.46, -0.34],
    [0.24, -0.32],
    [0.05, 0.08],
    [-0.14, 0.06],
    [-0.30, 0.48],
    [-0.48, 0.74],
  ];

  const makeOrganicValleyBand = (widthMult: number, seed: number): LatLngTuple[] => {
    const leftSide: LatLngTuple[] = [];
    const rightSide: LatLngTuple[] = [];
    spine.forEach(([n, e], i) => {
      const swell = 0.55 + 0.45 * Math.sin((i / (spine.length - 1)) * Math.PI);
      const jagL = widthMult * swell * (1 + 0.45 * Math.sin(i * 2.1 + seed));
      const jagR = widthMult * swell * (1 + 0.45 * Math.cos(i * 2.5 - seed));
      leftSide.push(pt(n + jagL * 0.78, e + jagL * 0.58));
      rightSide.unshift(pt(n - jagR * 0.78, e - jagR * 0.58));
    });
    return [...leftSide, ...rightSide];
  };

  const spread = 0.45 + 0.55 * p;
  const lowFloodPoly = makeOrganicValleyBand(0.56 * spread, 1.1);
  const moderateFloodPoly = makeOrganicValleyBand(0.36 * spread, 2.3);
  const highFloodPoly = makeOrganicValleyBand(0.20 * spread, 3.7);
  const riverCorePoly = makeOrganicValleyBand(0.085, 0.4);

  return {
    lowFloodPoly,
    moderateFloodPoly,
    highFloodPoly,
    riverCorePoly,
    alertPoint: pt(0.10, 0.04),
    spineLatLng: spine.map(([n, e]) => pt(n, e)),
  };
}
