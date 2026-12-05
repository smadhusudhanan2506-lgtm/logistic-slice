import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, Polygon, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  FastForward,
  FlaskConical,
  Navigation,
  PackageCheck,
  Play,
  RotateCcw,
  Route,
  ShieldAlert,
  Ship,
  Truck,
  Warehouse,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';
import { HazardCanvasOverlay } from '../components/HazardCanvasOverlay';
import {
  DIGITAL_TWIN_HUBS,
  DIGITAL_TWIN_RAILWAYS,
  DIGITAL_TWIN_RIVERS,
  DIGITAL_TWIN_ROADS,
  MID_INDIA_HUB_COORDS,
  MID_INDIA_RECOVERY_ROUTES,
  MID_INDIA_ROADS,
} from '../data/digitalTwinRoads';
import {
  buildTightHazardPolygons,
  computeSafeAvoidanceRoutes,
  splitRoadByHazards,
} from '../utils/hazardRoadClipper';
import { computeShortagesForBlockedCountries, NEStateCode } from '../data/borderTradeGoods';

interface RealLifeCaseSpec {
  id: 'kaladan' | 'ibpr';
  badge: string;
  title: string;
  subtitle: string;
  targetStateCode: 'MZ' | 'TR';
  targetStateName: string;
  countryToBlock: 'Myanmar' | 'Bangladesh';
  disasterPayload: {
    disaster_type: string;
    intensity: number;
    radius_km: number;
    center_lat: number;
    center_lng: number;
    scenario_name: string;
  };
  shipmentSpec: {
    goods_category: string;
    supply_channel: string;
    quantity: number;
    transport_mode: string;
    vehicle_assignment: string;
  };
  problemSummary: string;
  solutionSummary: string;
  routeLegs: {
    leg: string;
    mode: string;
    distance: string;
    status: 'operational' | 'stalled' | 'solution';
    note: string;
  }[];
  mapBounds: [[number, number], [number, number]];
  specialOverlays: {
    id: string;
    label: string;
    coords: [number, number][];
    color: string;
    dashArray?: string;
    statusText: string;
  }[];
  keyHubPins: {
    name: string;
    lat: number;
    lng: number;
    color: string;
    tag: string;
  }[];
}

const REAL_LIFE_CASES: Record<'kaladan' | 'ibpr', RealLifeCaseSpec> = {
  kaladan: {
    id: 'kaladan',
    badge: 'REAL-LIFE TEST CASE 1 · MYANMAR BYPASS',
    title: 'Kaladan Multi-Modal Transit Transport Project (KMMTTP)',
    subtitle: 'Kolkata Port → Sittwe Port (539 km Sea) → Paletwa (158 km River) → Zorinpui–Aizawl (109 km Chin Highway)',
    targetStateCode: 'MZ',
    targetStateName: 'Mizoram',
    countryToBlock: 'Myanmar',
    disasterPayload: {
      disaster_type: 'Riot / Civil Unrest',
      intensity: 4.3,
      radius_km: 18,
      center_lat: 22.34,
      center_lng: 92.89,
      scenario_name: 'Case 1: Kaladan Chin State (Paletwa–Zorinpui) Checkpoint & Security Friction',
    },
    shipmentSpec: {
      goods_category: 'Food',
      supply_channel: 'REGULAR',
      quantity: 320,
      transport_mode: 'road+bypass',
      vehicle_assignment: 'NH-54 Bypass Relief Convoy',
    },
    problemSummary:
      'Sittwe Port & the 158 km Kaladan River waterway to Paletwa are operational, but the final ~109 km Chin State road link (Paletwa → Zorinpui) faces incomplete construction (2027 target) plus ~5% informal insurgent levies & high security risk, alongside halted Myanmar border supplies into Mizoram.',
    solutionSummary:
      'LogiSlice detects the localized Paletwa–Zorinpui road disruption (turning ONLY that border road slice RED), maintains all interior Mizoram glowy-blue highways, surges REGULAR daily supplies for Mizoram, and activates the Green Safe NH-54 Bypass + Mid-India → Siliguri → Guwahati → Silchar → Aizawl Green Replenishment Corridor (~1,000 km strategic bypass comparison).',
    routeLegs: [
      {
        leg: 'Maritime Leg: Kolkata Port → Sittwe Port (Bay of Bengal)',
        mode: 'Sea Vessel',
        distance: '539 km',
        status: 'operational',
        note: 'Port physically complete & operational',
      },
      {
        leg: 'Inland Waterway: Sittwe Port → Paletwa Terminal (Kaladan River)',
        mode: 'River Barge',
        distance: '158 km',
        status: 'operational',
        note: 'River channel complete & navigable',
      },
      {
        leg: 'Chin Highway Leg: Paletwa → Zorinpui (Mizoram Border)',
        mode: 'Border Highway',
        distance: '109 km',
        status: 'stalled',
        note: 'Incomplete (2027 target) · Insurgent ~5% transit tax / Security block (RED)',
      },
      {
        leg: 'LogiSlice Auto-Bypass: Mid-India → Siliguri → Guwahati → Silchar → Aizawl',
        mode: 'Green NH Corridor',
        distance: '1,346 km',
        status: 'solution',
        note: 'Active Green Safe Replenishment + Internal Lawngtlai–Champhai Bypass',
      },
    ],
    mapBounds: [
      [19.8, 86.2],
      [27.4, 94.2],
    ],
    specialOverlays: [
      {
        id: 'kaladan-maritime',
        label: 'Kaladan Maritime Leg (Kolkata Port → Sittwe Port · 539 km)',
        coords: [
          [22.5448, 88.3137],
          [21.65, 89.25],
          [20.85, 91.15],
          [20.1462, 92.8984],
        ],
        color: '#06B6D4',
        dashArray: '8 6',
        statusText: 'Operational Sea Leg (539 km)',
      },
      {
        id: 'kaladan-river',
        label: 'Kaladan River IWT Leg (Sittwe Port → Paletwa · 158 km)',
        coords: [
          [20.1462, 92.8984],
          [20.52, 92.93],
          [20.92, 92.90],
          [21.3, 92.86],
        ],
        color: '#38BDF8',
        dashArray: '5 4',
        statusText: 'Operational River Leg (158 km)',
      },
      {
        id: 'kaladan-chin-blocked',
        label: 'Kaladan Blocked Chin Link (Paletwa → Zorinpui · 109 km)',
        coords: [
          [21.3, 92.86],
          [21.68, 92.88],
          [22.02, 92.89],
          [22.195, 92.89],
          [22.528, 92.893],
        ],
        color: '#EF4444',
        dashArray: '7 5',
        statusText: 'DISRUPTED: Incomplete Road & Insurgent Tax Zone',
      },
    ],
    keyHubPins: [
      { name: 'Kolkata Port', lat: 22.5448, lng: 88.3137, color: '#06B6D4', tag: 'Origin Sea Port' },
      { name: 'Sittwe Port (539 km)', lat: 20.1462, lng: 92.8984, color: '#38BDF8', tag: 'Myanmar Sea Hub' },
      { name: 'Paletwa Terminal (158 km)', lat: 21.3, lng: 92.86, color: '#60A5FA', tag: 'River Terminal' },
      { name: 'Zorinpui Friction Zone', lat: 22.195, lng: 92.89, color: '#EF4444', tag: 'Chin Border Stall' },
      { name: 'Aizawl Hub (Target)', lat: 23.7271, lng: 92.7176, color: '#22C55E', tag: 'Green Bypass Dest' },
    ],
  },
  ibpr: {
    id: 'ibpr',
    badge: 'REAL-LIFE TEST CASE 2 · BANGLADESH PROTOCOL',
    title: 'Indo-Bangladesh Protocol Routes (IBPR) & Port Transshipment',
    subtitle: 'NW-1/NW-2 Riverine (Sundarbans–Dhubri–Pandu–Bogibeel) vs Stalled Agartala–Akhaura Rail & Maitri Setu',
    targetStateCode: 'TR',
    targetStateName: 'Tripura',
    countryToBlock: 'Bangladesh',
    disasterPayload: {
      disaster_type: 'Riot / Civil Unrest',
      intensity: 4.2,
      radius_km: 16,
      center_lat: 23.58,
      center_lng: 91.32,
      scenario_name: 'Case 2: Agartala–Akhaura Rail & Maitri Setu (Sabroom) Bilateral Overland Stall',
    },
    shipmentSpec: {
      goods_category: 'Medicine',
      supply_channel: 'CRITICAL',
      quantity: 140,
      transport_mode: 'water+road',
      vehicle_assignment: 'IBPR River Barge + NH-8 Bypass Convoy',
    },
    problemSummary:
      'While riverine transit (Kolkata/Haldia → Sundarbans → Dhubri → Pandu → Bogibeel & Karimganj) stays viable, political turmoil & reciprocal 2025–2026 restrictions stall overland links (Agartala–Akhaura 12.24 km Rail cutting 1,600 km→500 km, and Maitri Setu 80 km to Chattogram), causing shortages in Tripura, Assam & Meghalaya.',
    solutionSummary:
      'LogiSlice marks Bangladesh in thick B&W blockade mode, highlights shortage states (TR, AS, ML, MZ) light red, isolates ONLY the Agartala–Sabroom border stall slice in RED, boosts REGULAR/CRITICAL splits dynamically, and routes cargo cleanly via Green Mid-India NH-6/NH-8 Corridor + Operational IBPR NW-2/NW-16 Riverine Barge Bypass.',
    routeLegs: [
      {
        leg: 'Riverine IBPR (NW-1 → NW-2): Kolkata/Haldia → Dhubri → Jogighopa → Pandu → Bogibeel',
        mode: 'Inland Waterway (Active)',
        distance: '1,120 km',
        status: 'operational',
        note: 'Riverine cargo operational (resumed Bogibeel–Bangladesh Oct 2026)',
      },
      {
        leg: 'Barak Spur (NW-16): Sundarbans → Ashuganj → Karimganj (South Assam / Tripura Feeder)',
        mode: 'River Barge',
        distance: '690 km',
        status: 'operational',
        note: 'Waterway feeder link operational',
      },
      {
        leg: 'Overland Rail & Bridge: Chattogram → Maitri Setu (80 km) & Agartala–Akhaura (12.24 km)',
        mode: 'Rail / Cross-Border Road',
        distance: '~500 km',
        status: 'stalled',
        note: 'STALLED due to 2025–2026 political turmoil & reciprocal trade restrictions (RED)',
      },
      {
        leg: 'LogiSlice Auto-Bypass: Mid-India → Siliguri → Guwahati → Shillong → Silchar → Agartala',
        mode: 'Green NH Corridor',
        distance: '1,395 km',
        status: 'solution',
        note: 'Active Green Safe Highway Replenishment + Internal Tripura Deter Bypass',
      },
    ],
    mapBounds: [
      [21.6, 86.2],
      [28.2, 95.8],
    ],
    specialOverlays: [
      {
        id: 'ibpr-nw2-river',
        label: 'IBPR Riverine NW-1/NW-2 Active Barge Route (Haldia → Dhubri → Pandu → Bogibeel)',
        coords: [
          [22.0257, 88.0583],
          [22.45, 89.25],
          [23.75, 89.78],
          [25.25, 89.72],
          [26.0185, 89.9856],
          [26.2167, 90.5667],
          [26.167, 91.682],
          [27.41, 94.602],
        ],
        color: '#14B8A6',
        dashArray: '9 5',
        statusText: 'OPERATIONAL IBPR River Corridor (NW-1 → NW-2 Brahmaputra)',
      },
      {
        id: 'ibpr-nw16-barak',
        label: 'IBPR NW-16 Barak River Feeder (Padma → Bhairab → Karimganj)',
        coords: [
          [23.75, 89.78],
          [24.05, 90.98],
          [24.62, 91.75],
          [24.8697, 92.3578],
        ],
        color: '#38BDF8',
        dashArray: '6 5',
        statusText: 'OPERATIONAL NW-16 Barak River Barge Link',
      },
      {
        id: 'ibpr-overland-stalled',
        label: 'STALLED Overland Link (Chattogram → Maitri Setu Sabroom → Agartala–Akhaura Rail)',
        coords: [
          [22.33, 91.8],
          [22.85, 91.72],
          [23.0005, 91.725],
          [23.53, 91.48],
          [23.8315, 91.25],
          [23.84, 91.1],
        ],
        color: '#EF4444',
        dashArray: '6 5',
        statusText: 'STALLED Overland Rail & Maitri Setu Transit',
      },
    ],
    keyHubPins: [
      { name: 'Haldia / Kolkata NW-1', lat: 22.0257, lng: 88.0583, color: '#14B8A6', tag: 'IBPR Origin' },
      { name: 'Dhubri NW-2 Gateway', lat: 26.0185, lng: 89.9856, color: '#14B8A6', tag: 'Brahmaputra Entry' },
      { name: 'Pandu / Bogibeel Port', lat: 26.167, lng: 91.682, color: '#06B6D4', tag: 'River Cargo Hub' },
      { name: 'Chattogram / Maitri Setu', lat: 23.0005, lng: 91.725, color: '#EF4444', tag: 'Overland Stall' },
      { name: 'Agartala–Akhaura Rail', lat: 23.8315, lng: 91.25, color: '#EF4444', tag: '12.24 km Stalled' },
      { name: 'Agartala Green Dest', lat: 23.8315, lng: 91.2868, color: '#22C55E', tag: 'NH-8 Green Target' },
    ],
  },
};

const CaseMapZoomController: React.FC<{ bounds: [[number, number], [number, number]]; triggerKey: string }> = ({
  bounds,
  triggerKey,
}) => {
  const map = useMap();
  useEffect(() => {
    setTimeout(() => map.invalidateSize(), 100);
    map.flyToBounds(bounds, { padding: [20, 20], duration: 0.75 });
  }, [triggerKey, map]);
  return null;
};

export const TestCasesPage: React.FC = () => {
  const {
    overview,
    crossBorderData,
    workspace,
    selectState,
    loadOverview,
    loadCrossBorder,
    refreshWorkspace,
    notify,
    setHighlightedShipmentId,
  } = useLogiSliceStore();

  const [selectedCaseId, setSelectedCaseId] = useState<'kaladan' | 'ibpr'>('kaladan');
  const [simulating, setSimulating] = useState(false);
  const [caseExecuted, setCaseExecuted] = useState<Record<string, boolean>>({});
  const [createdShipmentId, setCreatedShipmentId] = useState<string | null>(null);
  const [executionStepsLog, setExecutionStepsLog] = useState<string[]>([]);

  const activeCase = REAL_LIFE_CASES[selectedCaseId];

  const stateCard = useMemo(
    () => (overview?.state_cards || []).find((s: any) => s.code === activeCase.targetStateCode) || null,
    [overview?.state_cards, activeCase.targetStateCode]
  );

  const blockedCountryNames = useMemo(
    () =>
      (crossBorderData?.countries || [])
        .filter((c: any) => c.is_blocked)
        .map((c: any) => c.name as string),
    [crossBorderData?.countries]
  );

  const tradeShortages = useMemo(
    () => computeShortagesForBlockedCountries(blockedCountryNames),
    [blockedCountryNames]
  );

  const stateRoads = useMemo(
    () => DIGITAL_TWIN_ROADS.filter((rd) => rd.region === activeCase.targetStateCode),
    [activeCase.targetStateCode]
  );

  const activeScenarios = useMemo(() => {
    if (workspace?.state?.code === activeCase.targetStateCode) {
      return workspace.active_scenarios || [];
    }
    return stateCard?.active_scenarios || [];
  }, [workspace?.state?.code, workspace?.active_scenarios, stateCard?.active_scenarios, activeCase.targetStateCode]);

  const tightHazardPolys = useMemo(() => buildTightHazardPolygons(activeScenarios), [activeScenarios]);

  const safeBypassPaths = useMemo(() => {
    if (!activeScenarios.length) return [];
    const stHubs = DIGITAL_TWIN_HUBS.filter((h) => h.region === activeCase.targetStateCode);
    return computeSafeAvoidanceRoutes(stateRoads, stHubs, activeScenarios);
  }, [activeScenarios, stateRoads, activeCase.targetStateCode]);

  const trackedShipment = useMemo(() => {
    const shps =
      workspace?.state?.code === activeCase.targetStateCode
        ? workspace.shipments || []
        : stateCard?.shipments || [];
    if (createdShipmentId) {
      const hit = shps.find((s: any) => s.shipment_id === createdShipmentId);
      if (hit) return hit;
    }
    return shps[0] || null;
  }, [workspace?.state?.code, workspace?.shipments, stateCard?.shipments, createdShipmentId, activeCase.targetStateCode]);

  const handleRunTestCase = async () => {
    setSimulating(true);
    const logs: string[] = [];
    try {
      // 1. Clean reset of conflicting demos so simulation reflects exact real-life test case
      await api.crossBorder.resetBlockade();
      await Promise.all(
        ['MZ', 'TR', 'AS'].map((code) => api.resetSimulation(code).catch(() => null))
      );
      logs.push('Cleared prior temporary scenarios for clean test run.');

      // 2. Trigger Border Friction / Interruption (Myanmar for Kaladan, Bangladesh for IBPR)
      await api.crossBorder.simulateBlockade({
        country_name: activeCase.countryToBlock,
        scope: 'entire',
        target_filter: '',
        disruption_mode: 'Full',
        partial_reduction_pct: 100,
        duration_days: 20,
        replenishment_delay_days: 5,
      });
      logs.push(`Activated ${activeCase.countryToBlock} border corridor friction & shortage calculation.`);

      // 3. Trigger localized road/unrest disruption on the target border gateway
      const simRes = await api.simulateDisaster(activeCase.targetStateCode, activeCase.disasterPayload);
      logs.push(
        `Localized disruption at ${activeCase.targetStateName}: ${simRes.affected_slices_count} slice(s) & ${simRes.blocked_segments_count} road segment(s) flagged.`
      );

      // 4. Select state workspace & trigger AI + Emergency Bypass Shipment creation
      await selectState(activeCase.targetStateCode);
      const ws = await api.getWorkspace(activeCase.targetStateCode);
      const depId = ws.depots?.[0]?.depot_id;
      const dstId = ws.destinations?.[ws.destinations.length - 1]?.destination_id || ws.destinations?.[0]?.destination_id;
      if (depId && dstId) {
        const created = await api.createShipment(activeCase.targetStateCode, {
          origin_depot_id: depId,
          destination_id: dstId,
          goods_category: activeCase.shipmentSpec.goods_category,
          supply_channel: activeCase.shipmentSpec.supply_channel,
          quantity: activeCase.shipmentSpec.quantity,
          transport_mode: activeCase.shipmentSpec.transport_mode,
          vehicle_assignment: activeCase.shipmentSpec.vehicle_assignment,
        });
        await api.updateShipmentStatus(created.shipment_id, 'Rerouted', 45);
        setCreatedShipmentId(created.shipment_id);
        setHighlightedShipmentId(created.shipment_id);
        logs.push(
          `Auto-dispatched ${created.shipment_id} (${activeCase.shipmentSpec.quantity}u ${activeCase.shipmentSpec.goods_category}) onto Green Safe Bypass (45% progress).`
        );
      }

      await api.recalculateAI(activeCase.targetStateCode).catch(() => null);
      await Promise.all([loadOverview(), loadCrossBorder(), refreshWorkspace()]);
      logs.push('Updated Mid-India green recovery routes & Circular CRITICAL/REGULAR/BULK allocations.');

      setExecutionStepsLog(logs);
      setCaseExecuted((prev) => ({ ...prev, [activeCase.id]: true }));
      notify(`Test Case Executed: ${activeCase.title}`);
    } catch (e: any) {
      notify(e.message || 'Failed to execute test case');
    } finally {
      setSimulating(false);
    }
  };

  const handleAdvanceTracked = async () => {
    if (!trackedShipment) return;
    try {
      const nextPct = Math.min(100, Math.round((trackedShipment.simulated_progress_pct || 0) + 25));
      const nextStatus = nextPct >= 100 ? 'Delivered' : 'Rerouted';
      await api.updateShipmentStatus(trackedShipment.shipment_id, nextStatus, nextPct);
      await Promise.all([loadOverview(), refreshWorkspace()]);
      notify(
        nextStatus === 'Delivered'
          ? `${trackedShipment.shipment_id} delivered cleanly via Green Safe Bypass!`
          : `Advanced ${trackedShipment.shipment_id} to ${nextPct}% along safe corridor.`
      );
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleResetTestCase = async () => {
    setSimulating(true);
    try {
      await api.crossBorder.resetBlockade();
      await Promise.all(['MZ', 'TR', 'AS'].map((code) => api.resetSimulation(code).catch(() => null)));
      setCreatedShipmentId(null);
      setExecutionStepsLog([]);
      setCaseExecuted((prev) => ({ ...prev, [activeCase.id]: false }));
      await Promise.all([loadOverview(), loadCrossBorder(), refreshWorkspace()]);
      notify('Reset test case & restored clean baseline.');
    } catch (e: any) {
      notify(e.message || 'Reset failed');
    } finally {
      setSimulating(false);
    }
  };

  const channels = stateCard?.supply_channels || {
    CRITICAL: { share_pct: 12.1, required: 0, allocated: 0, shortage: 0, fulfilment_pct: 100 },
    REGULAR: { share_pct: 30.8, required: 0, allocated: 0, shortage: 0, fulfilment_pct: 100 },
    BULK: { share_pct: 57.1, required: 0, allocated: 0, shortage: 0, fulfilment_pct: 100 },
  };

  const recGreenRoute = MID_INDIA_RECOVERY_ROUTES[activeCase.targetStateCode];

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full bg-[#0B1120]">
      {/* Page Header */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-emerald-400" />
            Real-Life Demo Test Cases — Automated Incident Simulation &amp; Route Solver
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Run 2 real-world Northeast India corridor test cases using the exact same live GIS road network, localized hazard clipping, green bypass solver, and 6-stage delivery tracker.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={simulating}
            onClick={handleRunTestCase}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg"
          >
            <Play className="w-3.5 h-3.5" />
            {simulating ? 'Simulating & Solving...' : `Simulate & Auto-Solve Case ${selectedCaseId === 'kaladan' ? '1' : '2'}`}
          </button>
          <button
            disabled={simulating}
            onClick={handleResetTestCase}
            className="px-3 py-2 rounded-lg bg-[#182235] hover:bg-[#21304A] border border-[#263248] text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Baseline
          </button>
        </div>
      </div>

      {/* 2 Real-Life Case Selector Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {(['kaladan', 'ibpr'] as const).map((cid) => {
          const spec = REAL_LIFE_CASES[cid];
          const isActive = selectedCaseId === cid;
          const isRun = !!caseExecuted[cid];
          return (
            <div
              key={cid}
              onClick={() => setSelectedCaseId(cid)}
              className={`rounded-xl p-4 border cursor-pointer transition space-y-2 ${
                isActive
                  ? 'bg-[#142038] border-sky-400 shadow-[0_0_20px_rgba(56,189,248,0.16)]'
                  : 'bg-[#111827] border-[#263248] hover:border-slate-500'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-300 text-[10px] font-bold">
                  {spec.badge}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    isRun
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-slate-700/40 text-slate-300 border border-slate-600/40'
                  }`}
                >
                  {isRun ? 'Solved Live ✓' : 'Ready to Simulate'}
                </span>
              </div>
              <h2 className="text-sm font-bold text-white">{spec.title}</h2>
              <p className="text-[11px] text-slate-300">{spec.subtitle}</p>
            </div>
          );
        })}
      </div>

      {/* Main Split: Live Project Map + Auto-Solve Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left 7 Cols: Exact Project Satellite Map with Glowy Blue Roads, Localized Red Stall, Kaladan/IBPR Legs & Green Solution Route */}
        <div className="xl:col-span-7 bg-[#111827] border border-[#263248] rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-[#263248] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Route className="w-4 h-4 text-emerald-400" />
              <span>Live Corridor Solution Map — {activeCase.targetStateName} ({activeCase.targetStateCode})</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[10px]">
              <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                Glowy Blue: Open Highway
              </span>
              <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
                Red: Disrupted / Stalled Link
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Green: Best Bypass / Mid-India Route
              </span>
            </div>
          </div>

          <div className="relative h-[470px] w-full">
            <MapContainer
              center={[23.8, 91.5]}
              zoom={6}
              zoomControl={true}
              className="w-full h-full"
            >
              <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
              <CaseMapZoomController bounds={activeCase.mapBounds} triggerKey={activeCase.id} />

              {/* Neighbouring countries (B&W outline when blocked) */}
              {(crossBorderData?.countries || []).map((c: any) => {
                const coords = c.boundary_geojson?.coordinates?.[0] || [];
                if (coords.length < 3) return null;
                const pos = coords.map((p: number[]) => [p[1], p[0]] as [number, number]);
                const isBlocked = !!c.is_blocked;
                return isBlocked ? (
                  <React.Fragment key={`tc-c-${c.code}`}>
                    <Polygon
                      positions={pos}
                      pathOptions={{ color: '#000000', weight: 9, opacity: 0.96, fillColor: '#09090B', fillOpacity: 0.66 }}
                    >
                      <Tooltip sticky>{c.name} · Cross-Border Interruption</Tooltip>
                    </Polygon>
                    <Polygon
                      positions={pos}
                      pathOptions={{ color: '#FFFFFF', weight: 3.5, opacity: 1.0, fillOpacity: 0, interactive: false }}
                    />
                  </React.Fragment>
                ) : (
                  <Polygon
                    key={`tc-c-${c.code}`}
                    positions={pos}
                    pathOptions={{ color: '#020617', weight: 2.2, opacity: 0.65, fillColor: c.normal_color || '#60A5FA', fillOpacity: 0.05 }}
                  />
                );
              })}

              {/* State polygons (light red if border shortage hits) */}
              {(overview?.state_cards || []).map((st: any) => {
                const coords = st.boundary_geojson?.coordinates?.[0] || [];
                if (coords.length < 3) return null;
                const shortage = tradeShortages.stateShortages[st.code as NEStateCode];
                const hasShortage = (shortage?.missingItems?.length || 0) > 0;
                const isTarget = st.code === activeCase.targetStateCode;
                return (
                  <Polygon
                    key={`tc-st-${st.code}`}
                    positions={coords.map((p: number[]) => [p[1], p[0]])}
                    pathOptions={{
                      color: hasShortage ? '#DC2626' : isTarget ? '#38BDF8' : '#1E293B',
                      weight: isTarget ? 3.2 : 1.8,
                      fillColor: hasShortage ? '#FCA5A5' : '#0EA5E9',
                      fillOpacity: hasShortage ? 0.28 : isTarget ? 0.12 : 0.04,
                    }}
                  >
                    <Tooltip sticky>
                      {st.name} ({st.code}) · {hasShortage ? `Border Shortage (${shortage.causingCountries.join(' & ')})` : st.operational_status}
                    </Tooltip>
                  </Polygon>
                );
              })}

              {/* Mid-India Real Curved Highway Network in Glowy Blue */}
              {MID_INDIA_ROADS.map((rd) => (
                <Polyline
                  key={`tc-mid-${rd.id}`}
                  positions={rd.coords}
                  pathOptions={{ color: '#0EA5E9', weight: 2.8, opacity: 0.48 }}
                >
                  <Tooltip sticky>{rd.name}</Tooltip>
                </Polyline>
              ))}

              {/* Real NE State Highways in Glowy Blue + ONLY localized Red Slice at Hazard/Friction */}
              {DIGITAL_TWIN_ROADS.filter((rd) => ['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].includes(rd.region)).map(
                (rd) => {
                  const isTarget = rd.region === activeCase.targetStateCode;
                  if (!isTarget) {
                    return (
                      <Polyline
                        key={`tc-rd-bg-${rd.id}`}
                        positions={rd.coords}
                        pathOptions={{ color: '#38BDF8', weight: rd.tier === 'nh' ? 2.2 : 1.2, opacity: 0.36 }}
                      />
                    );
                  }
                  const { safeSegments, hazardSegments } = splitRoadByHazards(rd.coords, tightHazardPolys);
                  return (
                    <React.Fragment key={`tc-rd-${rd.id}`}>
                      {safeSegments.map((seg, i) => (
                        <React.Fragment key={`tc-s-${rd.id}-${i}`}>
                          <Polyline positions={seg} pathOptions={{ color: '#1D4ED8', weight: 7.5, opacity: 0.25 }} />
                          <Polyline positions={seg} pathOptions={{ color: '#0EA5E9', weight: 4.0, opacity: 0.55 }} />
                          <Polyline positions={seg} pathOptions={{ color: '#7DD3FC', weight: 1.7, opacity: 0.98 }}>
                            <Tooltip sticky>{rd.name} · Open Glowy Blue Highway</Tooltip>
                          </Polyline>
                        </React.Fragment>
                      ))}
                      {hazardSegments.map((haz, i) => (
                        <React.Fragment key={`tc-h-${rd.id}-${i}`}>
                          <Polyline positions={haz} pathOptions={{ color: '#991B1B', weight: 9.5, opacity: 0.45 }} />
                          <Polyline positions={haz} pathOptions={{ color: '#EF4444', weight: 5.2, opacity: 0.85 }} />
                          <Polyline positions={haz} pathOptions={{ color: '#FCA5A5', weight: 2.2, dashArray: '7 5', opacity: 0.98 }}>
                            <Tooltip sticky>{rd.name} · Localized Disrupted Section (Use Green Bypass)</Tooltip>
                          </Polyline>
                        </React.Fragment>
                      ))}
                    </React.Fragment>
                  );
                }
              )}

              {/* Target State Railways & Rivers */}
              {DIGITAL_TWIN_RAILWAYS.filter((rw) => rw.region === activeCase.targetStateCode).map((rw) => (
                <Polyline
                  key={`tc-rw-${rw.id}`}
                  positions={rw.coords}
                  pathOptions={{ color: '#BAE6FD', weight: 2.0, dashArray: '5 6', opacity: 0.85 }}
                />
              ))}
              {DIGITAL_TWIN_RIVERS.filter((rv) => rv.region === activeCase.targetStateCode).map((rv) => (
                <Polyline
                  key={`tc-rv-${rv.id}`}
                  positions={rv.coords}
                  pathOptions={{ color: '#0284C7', weight: 3.0, opacity: 0.5 }}
                />
              ))}

              {/* Active Disaster Shader Overlay */}
              <HazardCanvasOverlay scenarios={activeScenarios} visible={true} animProgress={1} />

              {/* Real-Life Kaladan / IBPR Corridor Overlays */}
              {activeCase.specialOverlays.map((ov) => (
                <React.Fragment key={ov.id}>
                  <Polyline
                    positions={ov.coords}
                    pathOptions={{ color: ov.color, weight: 7.5, opacity: 0.25, interactive: false }}
                  />
                  <Polyline
                    positions={ov.coords}
                    pathOptions={{ color: ov.color, weight: 3.4, dashArray: ov.dashArray, opacity: 0.96 }}
                  >
                    <Tooltip sticky>
                      <div>
                        <b>{ov.label}</b>
                        <br />
                        <span>{ov.statusText}</span>
                      </div>
                    </Tooltip>
                  </Polyline>
                </React.Fragment>
              ))}

              {/* Glowing GREEN Mid-India Recovery Corridor to Target State Hub */}
              {recGreenRoute && (
                <React.Fragment>
                  <Polyline
                    positions={recGreenRoute.coords}
                    pathOptions={{ color: '#15803D', weight: 10.5, opacity: 0.32, interactive: false }}
                  />
                  <Polyline
                    positions={recGreenRoute.coords}
                    pathOptions={{ color: '#22C55E', weight: 5.5, opacity: 0.78, interactive: false }}
                  />
                  <Polyline
                    positions={recGreenRoute.coords}
                    pathOptions={{ color: '#86EFAC', weight: 2.4, dashArray: '9 5', opacity: 0.98 }}
                  >
                    <Tooltip sticky>
                      <div>
                        <b style={{ color: '#4ADE80' }}>
                          Best Mid-India Recovery Route → {recGreenRoute.hubName}
                        </b>
                        <br />
                        <span>
                          {recGreenRoute.corridorName} ({recGreenRoute.distanceKm} km)
                        </span>
                      </div>
                    </Tooltip>
                  </Polyline>
                </React.Fragment>
              )}

              {/* Internal Glowing GREEN Safe Bypass Detours inside State */}
              {safeBypassPaths.map((sr) => (
                <React.Fragment key={`tc-bypass-${sr.id}`}>
                  <Polyline
                    positions={sr.coords}
                    pathOptions={{ color: '#15803D', weight: 10, opacity: 0.34, interactive: false }}
                  />
                  <Polyline
                    positions={sr.coords}
                    pathOptions={{ color: '#22C55E', weight: 5.2, opacity: 0.78, interactive: false }}
                  />
                  <Polyline
                    positions={sr.coords}
                    pathOptions={{ color: '#86EFAC', weight: 2.3, dashArray: '8 5', opacity: 0.98 }}
                  >
                    <Tooltip sticky>
                      <div>
                        <b style={{ color: '#4ADE80' }}>Green Safe Internal Bypass</b>
                        <br />
                        <span>
                          {sr.originName} → {sr.destName} ({sr.distanceKm} km)
                        </span>
                      </div>
                    </Tooltip>
                  </Polyline>
                </React.Fragment>
              ))}

              {/* Key Real-Life Corridor Pins */}
              <Marker
                position={MID_INDIA_HUB_COORDS}
                icon={L.divIcon({
                  className: 'tc-pin',
                  html: `<div style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">
                           <span style="width:10px;height:10px;border-radius:9999px;background:#22C55E;border:2px solid #FFF;"></span>
                           <span style="background:rgba(6,78,59,0.92);border:1px solid #4ADE80;color:#ECFDF5;font-size:9px;font-weight:700;padding:1px 5px;border-radius:4px;">Mid-India Reserve</span>
                         </div>`,
                  iconSize: [120, 18],
                  iconAnchor: [5, 9],
                })}
              />
              {activeCase.keyHubPins.map((pin) => (
                <Marker
                  key={pin.name}
                  position={[pin.lat, pin.lng]}
                  icon={L.divIcon({
                    className: 'tc-pin',
                    html: `<div style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">
                             <span style="width:9px;height:9px;border-radius:9999px;background:${pin.color};border:2px solid #FFF;box-shadow:0 0 8px ${pin.color};"></span>
                             <span style="background:rgba(11,17,32,0.92);border:1px solid ${pin.color};color:#FFF;font-size:9px;font-weight:700;padding:1px 5px;border-radius:4px;">${pin.name}</span>
                           </div>`,
                    iconSize: [140, 18],
                    iconAnchor: [5, 9],
                  })}
                >
                  <Tooltip sticky>
                    <b>{pin.name}</b> · {pin.tag}
                  </Tooltip>
                </Marker>
              ))}
            </MapContainer>
          </div>
        </div>

        {/* Right 5 Cols: Incident Problem vs Automated Solution + Circular Channel Analysis + Execution Log */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
            <div className="rounded-lg p-3 bg-red-950/25 border border-red-500/35 space-y-1">
              <div className="text-[11px] font-bold text-red-300 flex items-center gap-1.5 uppercase">
                <ShieldAlert className="w-3.5 h-3.5" /> Real-Life Operational Friction
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">{activeCase.problemSummary}</p>
            </div>

            <div className="rounded-lg p-3 bg-emerald-950/25 border border-emerald-500/35 space-y-1">
              <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5 uppercase">
                <CheckCircle2 className="w-3.5 h-3.5" /> Automated LogiSlice Solution
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">{activeCase.solutionSummary}</p>
            </div>

            {/* Circular CRITICAL / REGULAR / BULK Gauges for Target State */}
            <div className="pt-2 border-t border-[#1E293B]">
              <div className="text-[11px] font-bold text-white uppercase mb-2">
                {activeCase.targetStateName} ({activeCase.targetStateCode}) Live Circular Supply Split
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {(['CRITICAL', 'REGULAR', 'BULK'] as const).map((chKey) => {
                  const ch = channels[chKey] || {};
                  const share = Math.max(0, Math.min(100, Number(ch.share_pct ?? 0)));
                  const col = chKey === 'CRITICAL' ? '#EF4444' : chKey === 'REGULAR' ? '#0EA5E9' : '#10B981';
                  const r = 22;
                  const circ = 2 * Math.PI * r;
                  const dash = (share / 100) * circ;
                  return (
                    <div
                      key={chKey}
                      className="rounded-xl bg-[#0E1629] border border-[#263248] p-2 flex flex-col items-center text-center"
                    >
                      <div className="relative w-14 h-14">
                        <svg viewBox="0 0 56 56" className="w-full h-full -rotate-90">
                          <circle cx="28" cy="28" r={r} fill="none" stroke="#1E293B" strokeWidth="5.5" />
                          <circle
                            cx="28"
                            cy="28"
                            r={r}
                            fill="none"
                            stroke={col}
                            strokeWidth="5.5"
                            strokeLinecap="round"
                            strokeDasharray={`${dash} ${circ - dash}`}
                          />
                        </svg>
                        <div className="absolute inset-0 flex items-center justify-center text-[10px] font-extrabold text-white">
                          {share}%
                        </div>
                      </div>
                      <span className="text-[10px] font-bold mt-1" style={{ color: col }}>
                        {chKey}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Fulfil {ch.fulfilment_pct ?? 100}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {executionStepsLog.length > 0 && (
              <div className="rounded-lg bg-[#0E1629] border border-cyan-500/35 p-2.5 space-y-1">
                <div className="text-[10px] font-bold text-cyan-300 uppercase">Automated Execution Trace</div>
                {executionStepsLog.map((line, i) => (
                  <div key={i} className="text-[11px] text-slate-300 flex items-start gap-1.5">
                    <span className="text-emerald-400 font-bold">✓</span>
                    <span>{line}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Leg-by-Leg Best Route Architecture Table */}
          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-2.5">
            <div className="text-xs font-bold text-white uppercase flex items-center gap-1.5">
              <Ship className="w-4 h-4 text-cyan-400" /> Multi-Modal Route Comparison &amp; Best Path
            </div>
            <div className="space-y-2">
              {activeCase.routeLegs.map((lg, idx) => (
                <div
                  key={idx}
                  className={`rounded-lg p-2.5 border text-xs ${
                    lg.status === 'stalled'
                      ? 'bg-red-950/25 border-red-500/40'
                      : lg.status === 'solution'
                      ? 'bg-emerald-950/25 border-emerald-500/45'
                      : 'bg-[#0E1629] border-[#263248]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">{lg.leg}</span>
                    <span className="px-2 py-0.5 rounded bg-black/30 text-[10px] font-mono text-slate-200 shrink-0">
                      {lg.distance} · {lg.mode}
                    </span>
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 ${
                      lg.status === 'stalled'
                        ? 'text-red-300'
                        : lg.status === 'solution'
                        ? 'text-emerald-300 font-semibold'
                        : 'text-sky-300'
                    }`}
                  >
                    {lg.note}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom 6-Stage End-to-End Tracking Analysis for Active Test Case Consignment */}
      {trackedShipment && (
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 font-mono font-bold text-cyan-300">
                  {trackedShipment.shipment_id}
                </span>
                <span className="font-bold text-white">
                  {trackedShipment.goods_category} ({trackedShipment.quantity} units) · {trackedShipment.supply_channel}
                </span>
                <span className="text-emerald-300 font-semibold">
                  {trackedShipment.status} ({Math.round(trackedShipment.simulated_progress_pct || 0)}%)
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Corridor: {trackedShipment.origin_depot_id} → {trackedShipment.destination_id} · Vehicle:{' '}
                <b className="text-slate-200">{trackedShipment.vehicle_assignment}</b> · ETA ~
                {trackedShipment.estimated_delivery_hours}h
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {trackedShipment.status !== 'Delivered' && (
                <button
                  onClick={handleAdvanceTracked}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center gap-1.5"
                >
                  <FastForward className="w-3.5 h-3.5" /> Step Safe Delivery (+25%)
                </button>
              )}
              <button
                onClick={() => selectState(activeCase.targetStateCode, 'shipments')}
                className="px-3 py-1.5 rounded-lg bg-blue-600/25 hover:bg-blue-600/45 border border-blue-500/40 text-blue-200 font-semibold flex items-center gap-1"
              >
                Open Full Tracking <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { title: '1. WAREHOUSING', desc: 'Origin Stock Verified', thresh: 0, Icon: Warehouse },
              { title: '2. FULFILMENT', desc: 'Packed & Channel Tagged', thresh: 10, Icon: Box },
              { title: '3. FREIGHT', desc: trackedShipment.vehicle_assignment, thresh: 25, Icon: Truck },
              { title: '4. DISTRIBUTION', desc: 'Green Safe Bypass Active', thresh: 45, Icon: Navigation },
              { title: '5. PARCEL SHIPPING', desc: `ETA ~${trackedShipment.estimated_delivery_hours}h`, thresh: 85, Icon: PackageCheck },
              { title: '6. RETURNS MGMT', desc: 'Crate Loop Recovery', thresh: 100, Icon: RotateCcw },
            ].map((st) => {
              const Icon = st.Icon;
              const pct = Number(trackedShipment.simulated_progress_pct || 0);
              const done = trackedShipment.status === 'Delivered' || pct >= st.thresh;
              return (
                <div
                  key={st.title}
                  className={`rounded-xl p-2.5 border text-xs ${
                    done
                      ? 'bg-emerald-950/35 border-emerald-500/45 text-emerald-100'
                      : 'bg-[#0E1629] border-[#263248] text-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <Icon className={`w-4 h-4 ${done ? 'text-emerald-400' : 'text-slate-500'}`} />
                    <span className="text-[9px] font-bold">{done ? 'ACTIVE / DONE' : 'QUEUED'}</span>
                  </div>
                  <div className="font-bold text-[11px] text-white">{st.title}</div>
                  <div className="text-[10px] truncate mt-0.5">{st.desc}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
