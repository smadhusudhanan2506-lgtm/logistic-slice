import * as turf from '@turf/turf';
import { DigitalTwinHub, DigitalTwinRoad } from '../data/digitalTwinRoads';

export interface ActiveScenarioShape {
  scenario_code?: string;
  name?: string;
  disaster_type?: string;
  intensity?: number;
  center_lat?: number;
  center_lng?: number;
  radius_km?: number;
  polygon_geojson?: { type?: string; coordinates?: number[][][] };
}

export interface SplitRoadResult {
  safeSegments: [number, number][][];
  hazardSegments: [number, number][][];
  hasHazardSlice: boolean;
}

export interface SafeAvoidancePath {
  id: string;
  originName: string;
  destName: string;
  coords: [number, number][];
  distanceKm: number;
  reason: string;
}

const haversineKm = (a: [number, number], b: [number, number]): number => {
  const R = 6371.0;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * Builds tight core hazard zones around active Disasters or Riots so ONLY the road
 * immediately passing through or right next to the epicenter turns red — never entire highways.
 */
export const buildTightHazardPolygons = (scenarios: ActiveScenarioShape[] = []) => {
  const polys: any[] = [];
  for (const sc of scenarios) {
    if (typeof sc.center_lat === 'number' && typeof sc.center_lng === 'number') {
      const baseR = Number(sc.radius_km || 20);
      const tightKm = Math.max(4.5, Math.min(22.0, baseR * 0.56));
      polys.push(turf.circle([sc.center_lng, sc.center_lat], tightKm, { units: 'kilometers', steps: 28 }));
    } else if (sc.polygon_geojson?.coordinates?.[0]?.length) {
      try {
        polys.push(turf.polygon(sc.polygon_geojson.coordinates));
      } catch {
        // ignore invalid polygon
      }
    }
  }
  return polys;
};

/** Subdivides coarse consecutive road points so hazard-boundary clipping is exact. */
const densifyCoords = (coords: [number, number][], maxStepKm = 3.0): [number, number][] => {
  if (coords.length < 2) return coords;
  const dense: [number, number][] = [coords[0]];
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const d = haversineKm(a, b);
    if (d > maxStepKm) {
      const steps = Math.min(24, Math.ceil(d / maxStepKm));
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    dense.push(b);
  }
  return dense;
};

const isPointInAnyPoly = (pt: [number, number], polys: any[]): boolean => {
  if (polys.length === 0) return false;
  const tPt = turf.point([pt[1], pt[0]]);
  return polys.some((poly) => {
    try {
      return turf.booleanPointInPolygon(tPt, poly);
    } catch {
      return false;
    }
  });
};

/**
 * Splits a single highway into safe blue segments (outside hazard/riot zone) and localized
 * red segments (only the slice right inside/near the disaster or riot epicenter).
 */
export const splitRoadByHazards = (
  coords: [number, number][],
  hazardPolys: any[]
): SplitRoadResult => {
  if (coords.length < 2 || hazardPolys.length === 0) {
    return { safeSegments: coords.length >= 2 ? [coords] : [], hazardSegments: [], hasHazardSlice: false };
  }
  const dense = densifyCoords(coords, 3.0);
  const safeSegments: [number, number][][] = [];
  const hazardSegments: [number, number][][] = [];

  let curRun: [number, number][] = [];
  let curIsHaz: boolean | null = null;

  for (let i = 0; i < dense.length - 1; i++) {
    const a = dense[i];
    const b = dense[i + 1];
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const segHaz = isPointInAnyPoly(mid, hazardPolys);

    if (curIsHaz === null) {
      curIsHaz = segHaz;
      curRun = [a, b];
    } else if (curIsHaz === segHaz) {
      curRun.push(b);
    } else {
      if (curIsHaz) hazardSegments.push(curRun);
      else safeSegments.push(curRun);
      curIsHaz = segHaz;
      curRun = [a, b];
    }
  }
  if (curRun.length >= 2 && curIsHaz !== null) {
    if (curIsHaz) hazardSegments.push(curRun);
    else safeSegments.push(curRun);
  }

  return {
    safeSegments,
    hazardSegments,
    hasHazardSlice: hazardSegments.length > 0,
  };
};

/**
 * Computes real curved green traffic-free & hazard-free delivery avoidance paths across
 * actual open state roadways avoiding the disaster / riot perimeter.
 */
export const computeSafeAvoidanceRoutes = (
  stateRoads: DigitalTwinRoad[],
  hubs: DigitalTwinHub[],
  scenarios: ActiveScenarioShape[],
  depots: any[] = [],
  destinations: any[] = []
): SafeAvoidancePath[] => {
  if (!scenarios.length || !stateRoads.length) return [];

  // Slightly wider safety buffer (~1.05x core hazard polygon) so green safe paths steer well clear
  const avoidancePolys: any[] = [];
  for (const sc of scenarios) {
    if (typeof sc.center_lat === 'number' && typeof sc.center_lng === 'number') {
      const rKm = Math.max(6.5, Math.min(26.0, Number(sc.radius_km || 20) * 0.68));
      avoidancePolys.push(turf.circle([sc.center_lng, sc.center_lat], rKm, { units: 'kilometers', steps: 28 }));
    } else if (sc.polygon_geojson?.coordinates?.[0]?.length) {
      try {
        avoidancePolys.push(turf.polygon(sc.polygon_geojson.coordinates));
      } catch {
        // ignore
      }
    }
  }

  // Build spatial road graph over open segments
  interface Node {
    id: number;
    coord: [number, number];
  }
  interface Edge {
    to: number;
    distKm: number;
  }
  const nodes: Node[] = [];
  const adj: Edge[][] = [];

  const snapOrCreateNode = (pt: [number, number], snapKm = 2.4): number => {
    let bestId = -1;
    let bestD = snapKm;
    for (let i = 0; i < nodes.length; i++) {
      const d = haversineKm(nodes[i].coord, pt);
      if (d < bestD) {
        bestD = d;
        bestId = i;
      }
    }
    if (bestId !== -1) return bestId;
    const nid = nodes.length;
    nodes.push({ id: nid, coord: pt });
    adj.push([]);
    return nid;
  };

  for (const rd of stateRoads) {
    const dense = densifyCoords(rd.coords, 4.5);
    const tierFactor = rd.tier === 'nh' ? 0.92 : rd.tier === 'sh' ? 1.05 : 1.18;
    const segIds: number[] = [];
    for (let i = 0; i < dense.length; i++) {
      segIds.push(snapOrCreateNode(dense[i], 2.2));
    }
    for (let i = 0; i < dense.length - 1; i++) {
      const u = segIds[i];
      const v = segIds[i + 1];
      if (u === v) continue;
      const mid: [number, number] = [(dense[i][0] + dense[i + 1][0]) / 2, (dense[i][1] + dense[i + 1][1]) / 2];
      if (isPointInAnyPoly(mid, avoidancePolys)) {
        // Disallow hazard/riot epicenter road edges in safe delivery path
        continue;
      }
      const dKm = Math.max(0.4, haversineKm(dense[i], dense[i + 1])) * tierFactor;
      adj[u].push({ to: v, distKm: dKm });
      adj[v].push({ to: u, distKm: dKm });
    }
  }

  // Connect closely adjacent road intersections within 4.5 km if safe
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = haversineKm(nodes[i].coord, nodes[j].coord);
      if (d > 0.2 && d <= 4.5) {
        const mid: [number, number] = [
          (nodes[i].coord[0] + nodes[j].coord[0]) / 2,
          (nodes[i].coord[1] + nodes[j].coord[1]) / 2,
        ];
        if (!isPointInAnyPoly(mid, avoidancePolys)) {
          adj[i].push({ to: j, distKm: d * 1.1 });
          adj[j].push({ to: i, distKm: d * 1.1 });
        }
      }
    }
  }

  const findNearestSafeGraphNode = (lat: number, lng: number): number | null => {
    let best = -1;
    let bestD = 32.0;
    for (let i = 0; i < nodes.length; i++) {
      if (adj[i].length === 0) continue;
      if (isPointInAnyPoly(nodes[i].coord, avoidancePolys)) continue;
      const d = haversineKm([lat, lng], nodes[i].coord);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best === -1 ? null : best;
  };

  const dijkstra = (src: number, dst: number): [number, number][] | null => {
    const dist = new Float64Array(nodes.length).fill(Infinity);
    const prev = new Int32Array(nodes.length).fill(-1);
    const visited = new Uint8Array(nodes.length);
    dist[src] = 0;

    for (let iter = 0; iter < nodes.length; iter++) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < nodes.length; i++) {
        if (!visited[i] && dist[i] < best) {
          best = dist[i];
          u = i;
        }
      }
      if (u === -1 || u === dst || best === Infinity) break;
      visited[u] = 1;
      for (const e of adj[u]) {
        const nd = dist[u] + e.distKm;
        if (nd < dist[e.to]) {
          dist[e.to] = nd;
          prev[e.to] = u;
        }
      }
    }

    if (prev[dst] === -1 && src !== dst) return null;
    const path: [number, number][] = [];
    let cur = dst;
    while (cur !== -1) {
      path.push(nodes[cur].coord);
      cur = prev[cur];
    }
    path.reverse();
    return path.length >= 2 ? path : null;
  };

  // Pick operational supply origins (depots or key hubs outside hazard/riot) & key delivery destinations
  const rawOrigins: Array<{ name: string; lat: number; lng: number }> = [
    ...depots
      .filter((d) => d.operational_status !== 'Offline' && !isPointInAnyPoly([d.lat, d.lng], avoidancePolys))
      .map((d) => ({ name: d.name, lat: d.lat, lng: d.lng })),
    ...hubs
      .filter((h) => !isPointInAnyPoly([h.lat, h.lng], avoidancePolys))
      .map((h) => ({ name: h.name, lat: h.lat, lng: h.lng })),
  ];

  const rawTargets: Array<{ name: string; lat: number; lng: number }> = [
    ...destinations
      .filter((d) => d.lat && d.lng && !isPointInAnyPoly([d.lat, d.lng], avoidancePolys))
      .map((d) => ({ name: d.name, lat: d.lat, lng: d.lng })),
    ...hubs
      .filter((h) => !isPointInAnyPoly([h.lat, h.lng], avoidancePolys))
      .map((h) => ({ name: h.name, lat: h.lat, lng: h.lng })),
  ];

  if (!rawOrigins.length || !rawTargets.length) return [];

  const origin = rawOrigins[0];
  const originNode = findNearestSafeGraphNode(origin.lat, origin.lng);
  if (originNode === null) return [];

  // Choose up to 3 well-spread destination hubs away from origin
  const chosenTargets = rawTargets
    .filter((t) => haversineKm([origin.lat, origin.lng], [t.lat, t.lng]) > 18)
    .slice(0, 3);

  const hazLabel = scenarios.map((s) => s.disaster_type || 'Hazard').join(' / ');
  const results: SafeAvoidancePath[] = [];

  chosenTargets.forEach((tgt, idx) => {
    const dstNode = findNearestSafeGraphNode(tgt.lat, tgt.lng);
    if (dstNode === null || dstNode === originNode) return;
    const coords = dijkstra(originNode, dstNode);
    if (!coords) return;
    let totalKm = 0;
    for (let k = 0; k < coords.length - 1; k++) {
      totalKm += haversineKm(coords[k], coords[k + 1]);
    }
    results.push({
      id: `safe-bypass-${idx}`,
      originName: origin.name,
      destName: tgt.name,
      coords,
      distanceKm: Math.round(totalKm * 10) / 10,
      reason: `Traffic-Free & Safe Delivery Corridor avoiding ${hazLabel}`,
    });
  });

  return results;
};
