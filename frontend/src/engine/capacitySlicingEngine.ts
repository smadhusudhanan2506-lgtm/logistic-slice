import { DestinationItem, TransportSegmentItem } from '../types/logislice';

export type TerrainTag = 'hill_cliff' | 'floodplain' | 'single_rail' | 'plain_road';
export type DisruptionType = 'None' | 'Landslide' | 'Flood' | 'Derailment' | 'Earthquake';
export type PostHealthStatus = 'green' | 'amber' | 'red' | 'unknown';

export interface StateProfile {
  code: string;
  name: string;
  dominant_hazard: string;
  route_dependency: string;
  primary_mode: string;
  fallback_modes: string[];
  slice_shares: {
    critical: number;
    bulk: number;
    routine: number;
    shared_pool: number;
  };
  buffer_days: {
    critical: number;
    bulk: number;
    routine: number;
  };
  allowed_modes: {
    critical: string[];
    bulk: string[];
    routine: string[];
  };
  season_trigger: string;
  note: string;
}

export interface GeographyConfig {
  terrain_behaviors: Record<
    TerrainTag,
    {
      label: string;
      onset: string;
      scope: string;
      capacity_drop_pct: number;
      expected_blockage_days: number;
      notes: string;
    }
  >;
  disruption_events: Record<
    Exclude<DisruptionType, 'None'>,
    {
      label: string;
      target_terrains: TerrainTag[];
      fallback_terrains: TerrainTag[];
      correlated_all: boolean;
      override_drop_pct: number | null;
      override_days: number | null;
      description: string;
    }
  >;
}

export interface LocalStockReport {
  report_id: string;
  state_code: string;
  post_id: string;
  post_name: string;
  category: 'critical' | 'bulk' | 'routine';
  reported_stock: number;
  daily_consumption: number;
  reported_at: string; // ISO timestamp
  age_days_override?: number; // Allows testing stale data cleanly
  synced: boolean;
}

export interface LinkSliceResult {
  segment_id: string;
  name: string;
  road_type: string;
  transport_mode: string;
  terrain_tag: TerrainTag;
  terrain_label: string;
  base_capacity_units: number;
  remaining_capacity_units: number;
  capacity_drop_pct: number;
  affected: boolean;
  blockage_days: number;
  slices: {
    critical: number;
    bulk: number;
    routine: number;
    shared_pool: number;
  };
  active_critical_mode: string;
  used_shared_pool: number;
}

export interface PostEvaluation {
  post_id: string;
  post_name: string;
  independent_routes: number;
  last_stock: number;
  estimated_stock: number;
  confidence_range: number;
  data_age_days: number;
  is_stale: boolean;
  daily_consumption: number;
  days_of_cover: number;
  required_buffer_days: number;
  safety_factor: number;
  status: PostHealthStatus;
  status_label: string;
  without_slicing_days_of_cover: number;
  recommended_action: string;
  why_reasons: string[];
  fallback_mode_used: string | null;
}

export interface CapacitySlicingSimulationResult {
  profile: StateProfile;
  disruption: DisruptionType;
  effective_shares: {
    critical: number;
    bulk: number;
    routine: number;
    shared_pool: number;
  };
  links: LinkSliceResult[];
  posts: PostEvaluation[];
  comparison: {
    with_slicing: {
      critical_delivered_pct: number;
      posts_at_risk: number;
      days_until_first_stockout: number;
    };
    without_slicing: {
      critical_delivered_pct: number;
      posts_at_risk: number;
      days_until_first_stockout: number;
    };
  };
}

/**
 * Infers a terrain tag from segment attributes and profile hazard tendencies.
 * Purely rule/data-based with zero state-name branches.
 */
export function inferTerrainTag(
  seg: TransportSegmentItem,
  profile: StateProfile
): TerrainTag {
  if (seg.transport_mode === 'rail') return 'single_rail';
  const nm = `${seg.name} ${seg.road_type}`.toLowerCase();
  const haz = profile.dominant_hazard.toLowerCase();

  if (
    nm.includes('hill') ||
    nm.includes('ridge') ||
    nm.includes('pass') ||
    nm.includes('border') ||
    nm.includes('escarpment') ||
    nm.includes('mountain') ||
    nm.includes('alpine')
  ) {
    return 'hill_cliff';
  }
  if (
    seg.is_bridge ||
    nm.includes('river') ||
    nm.includes('embankment') ||
    nm.includes('water') ||
    (haz.includes('flood') && !nm.includes('hill'))
  ) {
    return 'floodplain';
  }
  if (haz.includes('landslide') || haz.includes('terrain') || haz.includes('steep')) {
    return 'hill_cliff';
  }
  return 'plain_road';
}

/**
 * Core state-agnostic capacity slicing & disruption simulator.
 */
export function runCapacitySlicingSimulation(params: {
  profile: StateProfile;
  geography: GeographyConfig;
  segments: TransportSegmentItem[];
  destinations: DestinationItem[];
  disruption: DisruptionType;
  networkOnline: boolean;
  stockReports: LocalStockReport[];
  guaranteedCriticalFloorRatio?: number;
}): CapacitySlicingSimulationResult {
  const {
    profile,
    geography,
    segments,
    destinations,
    disruption,
    networkOnline,
    stockReports,
    guaranteedCriticalFloorRatio = 0.72,
  } = params;

  const shares = profile.slice_shares;
  const eventRule =
    disruption !== 'None' ? geography.disruption_events[disruption] : null;

  // 1. Evaluate every road/rail link and its capacity slices
  const hasExactTarget =
    eventRule &&
    segments.some((sg) =>
      eventRule.target_terrains.includes(inferTerrainTag(sg, profile))
    );

  let totalBaseCrit = 0;
  let totalWithSlicingCrit = 0;
  let totalWithoutSlicingCrit = 0;
  let maxBlockageDays = 0;

  // Track aggregate effective percentages across state links for the animated stacked bar
  let sumEffectiveCrit = 0;
  let sumEffectiveBulk = 0;
  let sumEffectiveRoutine = 0;
  let sumEffectivePool = 0;
  let sumRemainingCap = 0;

  const links: LinkSliceResult[] = segments.map((seg, idx) => {
    const tag = inferTerrainTag(seg, profile);
    const tBehavior = geography.terrain_behaviors[tag];
    // Synthetic link capacity (units/day) derived from payload tons * 15
    const baseCap = Math.max(120, Math.round((seg.max_payload_tons || 20) * 15));

    let affected = false;
    let dropPct = 0;
    let blockDays = 0;

    if (eventRule && seg.transport_mode !== 'air' && seg.transport_mode !== 'helicopter') {
      if (eventRule.correlated_all) {
        // Earthquake: correlated failure across ~65% of surface segments in region
        affected = idx % 3 !== 2;
      } else if (hasExactTarget) {
        affected = eventRule.target_terrains.includes(tag);
      } else {
        affected = eventRule.fallback_terrains.includes(tag);
      }

      if (affected) {
        dropPct = eventRule.override_drop_pct ?? tBehavior.capacity_drop_pct;
        blockDays = eventRule.override_days ?? tBehavior.expected_blockage_days;
        maxBlockageDays = Math.max(maxBlockageDays, blockDays);
      }
    }

    const remainingCap = Math.round(baseCap * Math.max(0, 1 - dropPct / 100));

    // Original shares
    const origCrit = (baseCap * shares.critical) / 100;
    const origBulk = (baseCap * shares.bulk) / 100;
    const origRoutine = (baseCap * shares.routine) / 100;
    const origPool = (baseCap * shares.shared_pool) / 100;

    // WITHOUT SLICING (Baseline: proportional reduction, no floor, no shared pool rescue)
    const noSliceCrit = (remainingCap * shares.critical) / 100;

    // WITH SLICING: protect Critical floor using Shared Pool + reducing Bulk first + mode fallback
    let activeCritMode = seg.transport_mode;
    let critFloor = origCrit * guaranteedCriticalFloorRatio;

    // Fallback transport mode kicks in for Critical when road/rail drops severely
    let fallbackBonus = 0;
    if (affected && dropPct >= 60 && profile.fallback_modes.length > 0) {
      activeCritMode = profile.fallback_modes[0];
      // Fallback air/boat/alternate road restores partial dedicated critical capacity
      fallbackBonus = origCrit * 0.45;
    }

    const effectiveAvailForSlices = remainingCap + fallbackBonus;
    let sCrit = Math.min(effectiveAvailForSlices, Math.max(origCrit, critFloor));
    const critShortfallFromOwn = Math.max(0, sCrit - (remainingCap * shares.critical) / 100);

    // Borrow from Shared Pool first, then trim Routine, then trim Bulk
    const remPoolRatio = remainingCap / Math.max(1, baseCap);
    let sPool = origPool * remPoolRatio;
    const borrowedFromPool = Math.min(sPool, critShortfallFromOwn);
    sPool = Math.max(0, sPool - borrowedFromPool);

    const leftoverAfterCrit = Math.max(0, effectiveAvailForSlices - sCrit - sPool);
    // Reduce Bulk first; give Routine a small share before Bulk gets remainder
    const targetRoutine = Math.min(origRoutine * 0.7, leftoverAfterCrit * 0.35);
    const sRoutine = Math.round(targetRoutine);
    const sBulk = Math.round(Math.max(0, leftoverAfterCrit - sRoutine));

    sCrit = Math.round(sCrit);
    sPool = Math.round(sPool);

    totalBaseCrit += origCrit;
    totalWithSlicingCrit += sCrit;
    totalWithoutSlicingCrit += noSliceCrit;

    sumEffectiveCrit += sCrit;
    sumEffectiveBulk += sBulk;
    sumEffectiveRoutine += sRoutine;
    sumEffectivePool += sPool;
    sumRemainingCap += Math.max(1, effectiveAvailForSlices);

    return {
      segment_id: seg.segment_id,
      name: seg.name,
      road_type: seg.road_type,
      transport_mode: seg.transport_mode,
      terrain_tag: tag,
      terrain_label: tBehavior.label,
      base_capacity_units: baseCap,
      remaining_capacity_units: remainingCap,
      capacity_drop_pct: dropPct,
      affected,
      blockage_days: blockDays,
      slices: {
        critical: sCrit,
        bulk: sBulk,
        routine: sRoutine,
        shared_pool: sPool,
      },
      active_critical_mode: activeCritMode,
      used_shared_pool: Math.round(borrowedFromPool),
    };
  });

  // Compute normalized effective shares for animated stacked bar
  const totalEff = Math.max(1, sumEffectiveCrit + sumEffectiveBulk + sumEffectiveRoutine + sumEffectivePool);
  const effective_shares =
    disruption === 'None'
      ? { ...shares }
      : {
          critical: Math.round((sumEffectiveCrit / totalEff) * 100),
          bulk: Math.round((sumEffectiveBulk / totalEff) * 100),
          routine: Math.round((sumEffectiveRoutine / totalEff) * 100),
          shared_pool: Math.max(
            0,
            100 -
              Math.round((sumEffectiveCrit / totalEff) * 100) -
              Math.round((sumEffectiveBulk / totalEff) * 100) -
              Math.round((sumEffectiveRoutine / totalEff) * 100)
          ),
        };

  const withCritRatio = totalBaseCrit > 0 ? Math.min(1, totalWithSlicingCrit / totalBaseCrit) : 1;
  const withoutCritRatio = totalBaseCrit > 0 ? Math.min(1, totalWithoutSlicingCrit / totalBaseCrit) : 1;

  // 2. Evaluate Posts (days_of_cover, required_buffer_days, offline confidence, recommendations)
  const reportByPost: Record<string, LocalStockReport> = {};
  for (const r of stockReports) {
    if (!reportByPost[r.post_id] || r.reported_at > reportByPost[r.post_id].reported_at) {
      reportByPost[r.post_id] = r;
    }
  }

  const resupplyLeadTime = 2.0; // Synthetic assumption: 2 days standard resupply lead time

  const posts: PostEvaluation[] = destinations.map((dst, idx) => {
    const connectedSegs = links.filter(
      (l) =>
        segments.find((s) => s.segment_id === l.segment_id)?.connected_destinations?.includes(dst.destination_id) ||
        l.name.toLowerCase().includes(dst.name.split(' ')[0].toLowerCase())
    );
    const independentRoutes = Math.max(1, connectedSegs.length || (dst.helipad_available ? 2 : 1));
    const singleRoute = independentRoutes <= 1;

    const rep = reportByPost[dst.destination_id];
    const dailyConsumption = rep?.daily_consumption ?? (30 + (idx % 3) * 15);
    const lastStock =
      rep?.reported_stock ??
      Math.round(dailyConsumption * (profile.buffer_days.critical * (idx % 2 === 0 ? 0.65 : 1.15)));

    let ageDays = 0.2;
    if (rep) {
      if (rep.age_days_override !== undefined) {
        ageDays = rep.age_days_override;
      } else {
        const diffMs = Date.now() - new Date(rep.reported_at).getTime();
        ageDays = Math.max(0, diffMs / (1000 * 60 * 60 * 24));
      }
    } else if (!networkOnline) {
      // Simulate aged local cache when network is toggled OFF
      ageDays = idx % 2 === 0 ? 3.2 : 1.5;
    }

    const isStale = !networkOnline && ageDays >= 2.0;
    const estimatedStock = Math.max(0, Math.round(lastStock - dailyConsumption * (networkOnline ? 0 : ageDays)));
    // Confidence range widens with age when offline
    const confidenceRange = networkOnline ? 0 : Math.round(dailyConsumption * ageDays * 0.25);

    // Effective resupply boost from slicing vs baseline
    const effectiveSupplyStock = Math.round(
      estimatedStock + (disruption === 'None' ? 0 : dailyConsumption * 3.5 * withCritRatio)
    );
    const noSliceEffectiveStock = Math.round(
      estimatedStock + (disruption === 'None' ? 0 : dailyConsumption * 3.5 * withoutCritRatio)
    );

    const daysOfCover = Number((effectiveSupplyStock / Math.max(1, dailyConsumption)).toFixed(1));
    const withoutSlicingDays = Number((noSliceEffectiveStock / Math.max(1, dailyConsumption)).toFixed(1));

    const safetyFactor = Number(
      (1.15 + (singleRoute ? 0.25 : 0.0) + (isStale ? 0.25 : 0.0)).toFixed(2)
    );
    const expectedBlockage = disruption === 'None' ? 1.0 : Math.max(2.0, maxBlockageDays);
    const requiredBuffer = Number(((expectedBlockage + resupplyLeadTime) * safetyFactor).toFixed(1));

    let status: PostHealthStatus = 'green';
    let statusLabel = 'GREEN · Sufficient';

    if (isStale) {
      status = 'unknown';
      statusLabel = 'UNKNOWN / estimate';
    } else if (daysOfCover < requiredBuffer * 0.7) {
      status = 'red';
      statusLabel = 'RED · Critical';
    } else if (daysOfCover < requiredBuffer) {
      status = 'amber';
      statusLabel = 'AMBER · Watch';
    }

    const fallbackMode =
      disruption !== 'None' && profile.fallback_modes.length > 0
        ? profile.fallback_modes[0].replace('_', ' ')
        : null;

    const deficitUnits = Math.max(
      120,
      Math.round((requiredBuffer - daysOfCover) * dailyConsumption)
    );
    const whyReasons: string[] = [];
    if (disruption !== 'None') {
      whyReasons.push(
        `${disruption} disruption active (~${expectedBlockage}d expected blockage on matching terrain links).`
      );
    }
    if (singleRoute) {
      whyReasons.push(`Single independent route detected (safety factor raised to ${safetyFactor}x).`);
    }
    if (isStale) {
      whyReasons.push(
        `Stock data is stale (${ageDays.toFixed(1)} days old while Network OFF); confidence ±${confidenceRange} units.`
      );
    }
    whyReasons.push(
      `Required buffer: ${requiredBuffer}d = (${expectedBlockage}d blockage + ${resupplyLeadTime}d lead time) × ${safetyFactor}.`
    );

    let recommendedAction = `${dst.name}: ${status.toUpperCase()}. Stock covers ${daysOfCover} days. Maintain scheduled convoy.`;
    if (status === 'unknown') {
      recommendedAction = `${dst.name}: UNKNOWN / estimate (${estimatedStock} ±${confidenceRange} units, ~${daysOfCover}d cover). Action: confirm local stock report & pre-stage ${deficitUnits} critical units.`;
    } else if (status === 'red') {
      recommendedAction = `${dst.name}: RED. Critical medicine runs out in ${daysOfCover} days. Action: ${fallbackMode || 'priority convoy'} ${deficitUnits} units. Delay bulk rations to the next convoy.`;
    } else if (status === 'amber') {
      recommendedAction = `${dst.name}: AMBER. Cover is ${daysOfCover} days (below ${requiredBuffer}d buffer). Action: pull Shared Pool capacity & schedule ${deficitUnits} units via ${fallbackMode || profile.primary_mode}.`;
    }

    return {
      post_id: dst.destination_id,
      post_name: dst.name,
      independent_routes: independentRoutes,
      last_stock: lastStock,
      estimated_stock: estimatedStock,
      confidence_range: confidenceRange,
      data_age_days: Number(ageDays.toFixed(1)),
      is_stale: isStale,
      daily_consumption: dailyConsumption,
      days_of_cover: daysOfCover,
      required_buffer_days: requiredBuffer,
      safety_factor: safetyFactor,
      status,
      status_label: statusLabel,
      without_slicing_days_of_cover: withoutSlicingDays,
      recommended_action: recommendedAction,
      why_reasons: whyReasons,
      fallback_mode_used: fallbackMode,
    };
  });

  const withRisk = posts.filter((p) => p.status === 'red' || p.status === 'amber' || p.status === 'unknown').length;
  const withoutRisk = posts.filter((p) => p.without_slicing_days_of_cover < p.required_buffer_days).length;

  const firstStockoutWith = posts.length
    ? Math.min(...posts.map((p) => p.days_of_cover))
    : 0;
  const firstStockoutWithout = posts.length
    ? Math.min(...posts.map((p) => p.without_slicing_days_of_cover))
    : 0;

  return {
    profile,
    disruption,
    effective_shares,
    links,
    posts,
    comparison: {
      with_slicing: {
        critical_delivered_pct: Math.round(withCritRatio * 100),
        posts_at_risk: withRisk,
        days_until_first_stockout: Number(firstStockoutWith.toFixed(1)),
      },
      without_slicing: {
        critical_delivered_pct: Math.round(withoutCritRatio * 100),
        posts_at_risk: withoutRisk,
        days_until_first_stockout: Number(firstStockoutWithout.toFixed(1)),
      },
    },
  };
}
