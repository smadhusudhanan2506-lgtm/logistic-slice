import React, { useEffect, useState } from 'react';
import { CircleMarker, MapContainer, Marker, Polygon, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import * as turf from '@turf/turf';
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
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  FastForward,
  Flame,
  Grid,
  Layers,
  MapPin,
  Package,
  Play,
  RotateCcw,
  ShieldAlert,
  Truck,
  Warehouse,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';
import {
  computeShortagesForBlockedCountries,
  getCountryTradeGoods,
  NEStateCode,
} from '../data/borderTradeGoods';

const OverviewMapZoomController: React.FC<{
  focusedTarget: any | null;
  showMidIndiaView: boolean;
}> = ({ focusedTarget, showMidIndiaView }) => {
  const map = useMap();
  useEffect(() => {
    setTimeout(() => map.invalidateSize(), 120);
  }, [map]);
  useEffect(() => {
    if (!focusedTarget) {
      if (showMidIndiaView) {
        map.flyToBounds(
          [
            [21.4, 80.5],
            [29.2, 97.2],
          ],
          { padding: [14, 14], duration: 0.75 }
        );
      } else {
        map.flyToBounds(
          [
            [21.25, 86.8],
            [29.65, 98.15],
          ],
          { padding: [14, 14], duration: 0.7 }
        );
      }
      return;
    }
    const coords: number[][] = focusedTarget.boundary_geojson?.coordinates?.[0] || [];
    if (coords.length >= 3) {
      const bounds = L.latLngBounds(coords.map((c: number[]) => [c[1], c[0]] as [number, number]));
      map.flyToBounds(bounds, { padding: [24, 24], maxZoom: 9, duration: 0.75 });
    } else if (focusedTarget.center_lat && focusedTarget.center_lng) {
      map.flyTo([focusedTarget.center_lat, focusedTarget.center_lng], 7, { duration: 0.75 });
    }
  }, [focusedTarget?.code, focusedTarget?.name, showMidIndiaView, map]);
  return null;
};

export const OverviewPage: React.FC = () => {
  const {
    overview,
    crossBorderData,
    selectedStateCode,
    loadOverview,
    loadCrossBorder,
    selectState,
    setActivePage,
    setHighlightedShipmentId,
    setInspected,
    notify,
    refreshWorkspace,
  } = useLogiSliceStore();
  const [logisticsStateCode, setLogisticsStateCode] = useState<string>(selectedStateCode || 'AS');
  const [focusedStateCode, setFocusedStateCode] = useState<string | null>(null);
  const [focusedCountryName, setFocusedCountryName] = useState<string | null>(null);
  const [blockActionLoading, setBlockActionLoading] = useState(false);
  const [showMidIndiaView, setShowMidIndiaView] = useState(false);

  const handleTouchState = (code: string | null) => {
    setShowMidIndiaView(false);
    setFocusedCountryName(null);
    setFocusedStateCode(code);
    if (code) setLogisticsStateCode(code);
  };

  const handleTouchCountry = (countryName: string | null) => {
    setShowMidIndiaView(false);
    setFocusedStateCode(null);
    setFocusedCountryName(countryName);
  };

  const handleToggleCountryBlock = async (countryName: string, isBlocked: boolean) => {
    setBlockActionLoading(true);
    try {
      if (isBlocked) {
        await api.crossBorder.resetBlockade(countryName);
        notify(`Restored cross-border corridors for ${countryName}.`);
      } else {
        await api.crossBorder.simulateBlockade({
          country_name: countryName,
          scope: 'entire',
          target_filter: '',
          disruption_mode: 'Full',
          partial_reduction_pct: 100,
          duration_days: 20,
          replenishment_delay_days: 5,
        });
        notify(`Blocked ${countryName} cross-border corridors across maps.`);
      }
      await refreshWorkspace();
    } catch (e: any) {
      notify(e.message || 'Failed to update country blockade status');
    } finally {
      setBlockActionLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
    loadCrossBorder();
  }, [loadOverview, loadCrossBorder]);

  useEffect(() => {
    if (selectedStateCode) setLogisticsStateCode(selectedStateCode);
  }, [selectedStateCode]);

  const handleLaunchAssamDemo = async () => {
    try {
      await api.simulateDisaster('AS', {
        disaster_type: 'Flood',
        intensity: 4.2,
        duration_hours: 36,
        scenario_name: 'Assam Upper Brahmaputra Flood Demonstration',
        center_lat: 27.43,
        center_lng: 94.68,
        radius_km: 38,
      });
      await selectState('AS', 'state_ops');
      await refreshWorkspace();
      notify('Assam Flood Demonstration activated! Inspect affected slices & alternative routes.');
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleLaunchUnifiedDemo = async () => {
    try {
      const res = await api.intelligence.runAssamUnifiedDemo();
      await selectState('AS', 'supply_chain');
      await refreshWorkspace();
      notify(`Unified Assam Flood + Bangladesh Restriction Demo complete (${res.preparation_plan?.plan_code}).`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleAdvanceOverviewShipments = async (code: string) => {
    try {
      const res = await api.advanceShipments(code);
      await loadOverview();
      notify(`Advanced simulated delivery movement for ${res.advanced_count} shipment(s) in ${code}.`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleTrackOnMap = async (code: string, shipmentId: string) => {
    await selectState(code, 'shipments');
    setHighlightedShipmentId(shipmentId);
    setInspected({ kind: 'shipment', id: shipmentId });
  };

  if (!overview) {
    return (
      <div className="p-6 text-sm text-slate-400">Loading North-East Regional Control Tower...</div>
    );
  }

  const s = overview.summary;

  return (
    <div className="p-4 lg:p-6 space-y-6 overflow-y-auto h-full">
      {/* Header Banner */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#111827] border border-[#263248] rounded-xl p-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold text-white">
              North-East India Regional Logistics Control Tower
            </h1>
            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-semibold">
              SIMULATED DEMO ENVIRONMENT
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Slice the Risk. Optimise the Route. Deliver Without Delay. — Click any state card to
            launch its independent satellite GIS workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleLaunchAssamDemo}
            className="px-3.5 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-xs font-semibold flex items-center gap-2 shadow"
          >
            <Play className="w-3.5 h-3.5" />
            Run Assam Flood End-to-End Demo
          </button>
          <button
            onClick={handleLaunchUnifiedDemo}
            className="px-3.5 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold flex items-center gap-2 shadow"
          >
            <Flame className="w-3.5 h-3.5" />
            Unified Flood + Trade Demo
          </button>
          <button
            onClick={() => setActivePage('live_map')}
            className="px-3 py-2 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#263248] text-slate-200 text-xs font-medium"
          >
            Open Live GIS Map
          </button>
          <button
            onClick={() => setActivePage('blockade_sim')}
            className="px-3 py-2 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-200 text-xs font-semibold"
          >
            Cross-Border Blockade Simulator (B&amp;W Map)
          </button>
        </div>
      </div>

      {/* 8 Summary Metrics (Calculated from application state) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
        <MetricCard
          label="Total Slices"
          value={s.total_operational_slices}
          icon={<Grid className="w-4 h-4 text-blue-400" />}
        />
        <MetricCard
          label="Affected Slices"
          value={s.affected_slices}
          accent={s.affected_slices > 0 ? 'red' : 'green'}
          icon={<Layers className="w-4 h-4 text-orange-400" />}
        />
        <MetricCard
          label="Available Depots"
          value={s.available_depots}
          icon={<Warehouse className="w-4 h-4 text-emerald-400" />}
        />
        <MetricCard
          label="Open Routes"
          value={s.active_delivery_routes}
          icon={<CheckCircle2 className="w-4 h-4 text-emerald-400" />}
        />
        <MetricCard
          label="Blocked Segments"
          value={s.blocked_transport_segments}
          accent={s.blocked_transport_segments > 0 ? 'red' : 'slate'}
          icon={<AlertTriangle className="w-4 h-4 text-red-400" />}
        />
        <MetricCard
          label="Pending Shipments"
          value={s.pending_shipments}
          icon={<Truck className="w-4 h-4 text-cyan-400" />}
        />
        <MetricCard
          label="Critical Demand"
          value={`${s.critical_supply_demand}`}
          icon={<Package className="w-4 h-4 text-violet-400" />}
        />
        <MetricCard
          label="Overall Fulfilment"
          value={`${s.overall_fulfilment_pct}%`}
          accent={s.overall_fulfilment_pct < 85 ? 'orange' : 'green'}
          icon={<ShieldAlert className="w-4 h-4 text-blue-400" />}
        />
      </div>

      {/* Parallel Split View: Critical / Regular / Bulk + 8 States Matrix (Left) || Live Big Zoomable GIS Map (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-6 space-y-4">
          {/* Dynamic Supply Classification Overview: CRITICAL (Red) · REGULAR (Blue) · BULK (Green) */}
          {overview.supply_channels && (() => {
            const focusedCard = focusedStateCode
              ? overview.state_cards.find((c: any) => c.code === focusedStateCode) || null
              : null;
            const activeSupplyMap = focusedCard ? focusedCard.supply_channels : overview.supply_channels;
            return (
              <div className="bg-[#111827] border border-[#263248] rounded-xl p-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                      <Package className="w-4 h-4 text-sky-400" />
                      {focusedCard
                        ? `${focusedCard.name} (${focusedCard.code}) — Critical · Regular · Bulk`
                        : 'All 8 States — Critical · Regular · Bulk'}
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Touch any state row to zoom in on the parallel map &amp; inspect separate Critical / Regular / Bulk supplies.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {focusedCard && (
                      <button
                        onClick={() => handleTouchState(null)}
                        className="px-2 py-1 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#263248] text-[10px] text-slate-200 font-semibold flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> All 8
                      </button>
                    )}
                    <button
                      onClick={() =>
                        focusedCard
                          ? selectState(focusedCard.code, 'supply_chain')
                          : setActivePage('supply_chain')
                      }
                      className="text-[11px] text-sky-400 hover:underline flex items-center gap-1 font-semibold"
                    >
                      Matrix <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Quick State Focus Switcher Pills */}
                <div className="flex flex-wrap gap-1">
                  <button
                    onClick={() => handleTouchState(null)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                      !focusedStateCode
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-[#182235] border-[#263248] text-slate-300 hover:bg-[#1E2B42]'
                    }`}
                  >
                    All 8
                  </button>
                  {overview.state_cards.map((st: any) => {
                    const isSel = focusedStateCode === st.code;
                    return (
                      <button
                        key={`focus-pill-${st.code}`}
                        onClick={() => handleTouchState(st.code)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border flex items-center gap-1 transition-colors ${
                          isSel
                            ? 'bg-blue-600 border-blue-400 text-white shadow'
                            : 'bg-[#182235] border-[#263248] text-slate-300 hover:bg-[#1E2B42]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            st.active_disaster_count > 0 ? 'bg-red-400' : 'bg-emerald-400'
                          }`}
                        />
                        <span>{st.code}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    {
                      key: 'CRITICAL',
                      title: 'CRITICAL',
                      subtitle: 'Meds, first-aid, rescue',
                      border: 'border-red-500/40',
                      bg: 'bg-red-950/20',
                      badge: 'bg-red-500/20 text-red-300 border-red-500/40',
                      bar: 'bg-red-500',
                      accentText: 'text-red-300',
                      dot: 'bg-red-500',
                      items: [
                        { icon: '💊', name: 'Meds' },
                        { icon: '🩹', name: 'First-Aid' },
                        { icon: '🦺', name: 'Rescue' },
                      ],
                    },
                    {
                      key: 'REGULAR',
                      title: 'REGULAR',
                      subtitle: 'Food, water, hygiene',
                      border: 'border-sky-500/40',
                      bg: 'bg-sky-950/20',
                      badge: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
                      bar: 'bg-sky-500',
                      accentText: 'text-sky-300',
                      dot: 'bg-sky-400',
                      items: [
                        { icon: '🍞', name: 'Rations' },
                        { icon: '💧', name: 'Water' },
                        { icon: '🧼', name: 'Hygiene' },
                      ],
                    },
                    {
                      key: 'BULK',
                      title: 'BULK',
                      subtitle: 'Fuel, coal, cement',
                      border: 'border-emerald-500/40',
                      bg: 'bg-emerald-950/20',
                      badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
                      bar: 'bg-emerald-500',
                      accentText: 'text-emerald-300',
                      dot: 'bg-emerald-400',
                      items: [
                        { icon: '⛽', name: 'Fuel' },
                        { icon: '🪨', name: 'Coal' },
                        { icon: '🧱', name: 'Cement' },
                      ],
                    },
                  ].map((cfg) => {
                    const ch = activeSupplyMap?.[cfg.key] || {
                      required: 0,
                      available: 0,
                      allocated: 0,
                      shortage: 0,
                      share_pct: 0,
                      fulfilment_pct: 100,
                      pending_shipments: 0,
                    };
                    return (
                      <div
                        key={cfg.key}
                        className={`rounded-xl border ${cfg.border} ${cfg.bg} p-2.5 flex flex-col justify-between space-y-2`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-1">
                            <div className="flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
                              <div>
                                <div className="text-[11px] font-bold text-white">{cfg.title}</div>
                                <div className="text-[9px] text-slate-400">{cfg.subtitle}</div>
                              </div>
                            </div>
                            <span className={`px-1.5 py-0.5 rounded-full border text-[10px] font-bold ${cfg.badge}`}>
                              {ch.share_pct}%
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 mt-2 text-[10px]">
                            <div className="bg-[#0E1629]/80 rounded p-1.5 border border-white/5">
                              <div className="text-[9px] text-slate-400">Req / Avail</div>
                              <div className="font-bold text-white truncate">
                                {Number(ch.required).toLocaleString()} / {Number(ch.available).toLocaleString()}
                              </div>
                            </div>
                            <div className="bg-[#0E1629]/80 rounded p-1.5 border border-white/5">
                              <div className="text-[9px] text-slate-400">Alloc / Gap</div>
                              <div className={`font-bold ${cfg.accentText} truncate`}>
                                {Number(ch.allocated).toLocaleString()}{' '}
                                <span className={ch.shortage > 0 ? 'text-red-400' : 'text-emerald-400'}>
                                  (-{Number(ch.shortage).toLocaleString()})
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="mt-2 space-y-1">
                            <div className="flex justify-between text-[9px] text-slate-300">
                              <span>Fulfil: <b>{ch.fulfilment_pct}%</b></span>
                              <span>Ship: <b>{ch.pending_shipments}</b></span>
                            </div>
                            <div className="w-full h-1 rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full ${cfg.bar}`}
                                style={{ width: `${Math.min(100, Math.max(4, ch.fulfilment_pct))}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1 pt-1 border-t border-white/10">
                          {cfg.items.map((it) => (
                            <span
                              key={it.name}
                              className="px-1.5 py-0.5 rounded bg-[#0E1629]/90 border border-white/10 text-[9px] text-slate-200 inline-flex items-center gap-0.5"
                            >
                              <span>{it.icon}</span>
                              <span>{it.name}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Separate State-by-State Critical / Regular / Bulk Comparison Matrix (All 8 States) */}
                <div className="overflow-x-auto border border-[#263248] rounded-xl bg-[#0E1629]">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead>
                      <tr className="border-b border-[#263248] text-slate-400 bg-[#111827]">
                        <th className="py-1.5 px-2.5">State</th>
                        <th className="py-1.5 px-2 text-red-300">CRITICAL</th>
                        <th className="py-1.5 px-2 text-sky-300">REGULAR</th>
                        <th className="py-1.5 px-2 text-emerald-300">BULK</th>
                        <th className="py-1.5 px-2.5 text-right">Zoom &amp; Go</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.state_cards.map((st: any) => {
                        const sc = st.supply_channels || {};
                        const isFocused = focusedStateCode === st.code;
                        return (
                          <tr
                            key={`matrix-${st.code}`}
                            onClick={() => handleTouchState(st.code)}
                            className={`border-b border-[#1E293B] cursor-pointer transition-colors ${
                              isFocused ? 'bg-blue-950/60' : 'hover:bg-[#182235]'
                            }`}
                          >
                            <td className="py-1.5 px-2.5 font-bold text-white">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    st.active_disaster_count > 0 ? 'bg-red-400' : 'bg-emerald-400'
                                  }`}
                                />
                                <span className="truncate">{st.name}</span>
                              </div>
                            </td>
                            <td className="py-1.5 px-2 text-red-200 whitespace-nowrap">
                              <b>{sc.CRITICAL?.share_pct ?? 0}%</b>
                            </td>
                            <td className="py-1.5 px-2 text-sky-200 whitespace-nowrap">
                              <b>{sc.REGULAR?.share_pct ?? 0}%</b>
                            </td>
                            <td className="py-1.5 px-2 text-emerald-200 whitespace-nowrap">
                              <b>{sc.BULK?.share_pct ?? 0}%</b>
                            </td>
                            <td className="py-1.5 px-2.5 text-right whitespace-nowrap space-x-1" onClick={(e) => e.stopPropagation()}>
                              <button
                                onClick={() => handleTouchState(st.code)}
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                  isFocused
                                    ? 'bg-blue-600 border-blue-400 text-white'
                                    : 'bg-[#182235] border-[#263248] text-sky-300 hover:bg-[#1E2B42]'
                                }`}
                              >
                                {isFocused ? 'Zoomed' : 'Zoom'}
                              </button>
                              <button
                                onClick={() => selectState(st.code, 'state_ops')}
                                className="px-2 py-0.5 rounded bg-violet-600/25 hover:bg-violet-600/45 border border-violet-500/40 text-violet-200 text-[10px] font-semibold"
                              >
                                Open →
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Right Parallel Column: Big Interactive Digital Twin GIS Map */}
        <div className="xl:col-span-6 xl:sticky xl:top-3">
          {(() => {
            const focusedStateObj = focusedStateCode
              ? overview.state_cards.find((c: any) => c.code === focusedStateCode) || null
              : null;
            const focusedCountryObj =
              !focusedStateObj && focusedCountryName && crossBorderData?.countries
                ? crossBorderData.countries.find((c: any) => c.name === focusedCountryName) || null
                : null;
            const focusedTarget = focusedStateObj || focusedCountryObj;
            const blockedCountryNames = (crossBorderData?.countries || [])
              .filter((c: any) => c.is_blocked)
              .map((c: any) => c.name as string);
            const tradeShortages = computeShortagesForBlockedCountries(blockedCountryNames);
            const focusedStateShortage = focusedStateObj
              ? tradeShortages.stateShortages[focusedStateObj.code as NEStateCode]
              : null;
            return (
              <div className="bg-[#111827] border border-[#263248] rounded-xl overflow-hidden flex flex-col">
                <div className="px-4 py-2.5 border-b border-[#263248] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white uppercase tracking-wider truncate">
                      {focusedStateObj
                        ? `Zoomed: ${focusedStateObj.name} (${focusedStateObj.code})`
                        : focusedCountryObj
                        ? `Neighbour: ${focusedCountryObj.name} (${focusedCountryObj.code})`
                        : 'NE India & Neighbours Digital Twin Map'}
                    </span>
                    {focusedStateObj && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          focusedStateObj.operational_status === 'Critical'
                            ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {focusedStateObj.operational_status}
                      </span>
                    )}
                    {focusedCountryObj && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          focusedCountryObj.is_blocked
                            ? 'bg-zinc-950 text-white border border-white'
                            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {focusedCountryObj.is_blocked ? 'Interrupted (B&W)' : 'Open Corridor'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {focusedStateObj ? (
                      <>
                        <button
                          onClick={() => selectState(focusedStateObj.code, 'state_ops')}
                          className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-[11px] text-white font-semibold flex items-center gap-1"
                        >
                          Workspace <ArrowRight className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handleTouchState(null)}
                          className="px-2.5 py-1 rounded bg-sky-600/25 hover:bg-sky-600/45 border border-sky-400/40 text-[11px] text-sky-200 font-semibold"
                        >
                          Reset Zoom
                        </button>
                      </>
                    ) : focusedCountryObj ? (
                      <>
                        <button
                          disabled={blockActionLoading}
                          onClick={() =>
                            handleToggleCountryBlock(focusedCountryObj.name, !!focusedCountryObj.is_blocked)
                          }
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold border transition ${
                            focusedCountryObj.is_blocked
                              ? 'bg-emerald-600/25 hover:bg-emerald-600/45 border-emerald-400/50 text-emerald-200'
                              : 'bg-zinc-950 hover:bg-zinc-900 border-white/80 text-white'
                          } disabled:opacity-50`}
                        >
                          {blockActionLoading
                            ? 'Updating...'
                            : focusedCountryObj.is_blocked
                            ? `Restore ${focusedCountryObj.name}`
                            : `Block ${focusedCountryObj.name}`}
                        </button>
                        <button
                          onClick={() => handleTouchCountry(null)}
                          className="px-2.5 py-1 rounded bg-sky-600/25 hover:bg-sky-600/45 border border-sky-400/40 text-[11px] text-sky-200 font-semibold"
                        >
                          Reset Zoom
                        </button>
                      </>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400">Touch state or country to zoom & block</span>
                        {tradeShortages.affectedStateCodes.length > 0 && (
                          <button
                            onClick={() => setShowMidIndiaView((prev) => !prev)}
                            className={`px-2.5 py-1 rounded border text-[11px] font-bold transition ${
                              showMidIndiaView
                                ? 'bg-emerald-600 border-emerald-400 text-white'
                                : 'bg-emerald-950/80 hover:bg-emerald-900 border-emerald-500/60 text-emerald-300'
                            }`}
                          >
                            {showMidIndiaView ? 'Reset NE View' : 'Mid-India Green Routes'}
                          </button>
                        )}
                      </div>
                    )}
                    {blockedCountryNames.length > 0 && (
                      <button
                        disabled={blockActionLoading}
                        onClick={async () => {
                          setBlockActionLoading(true);
                          try {
                            await api.crossBorder.resetBlockade();
                            await refreshWorkspace();
                            notify('Restored all cross-border trade corridors.');
                          } catch (e: any) {
                            notify(e.message || 'Failed to reset trade');
                          } finally {
                            setBlockActionLoading(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-[11px] text-white font-bold flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset All Trade
                      </button>
                    )}
                  </div>
                </div>
                {tradeShortages.bannerMessage && (
                  <div className="px-4 py-1.5 bg-red-950/90 border-b border-red-500/40 text-[11px] font-semibold text-red-100 flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-red-300 shrink-0" />
                    <span>{tradeShortages.bannerMessage}</span>
                  </div>
                )}
                <div className="relative w-full h-[520px] lg:h-[600px]">
                  {/* Floating Dark Glass Info Badge when a State is Zoomed In */}
                  {focusedStateObj && (
                    <div className="absolute top-3 left-14 z-[450] bg-[#0B1120]/90 backdrop-blur-md border border-sky-400/40 rounded-xl p-2.5 text-xs shadow-2xl space-y-1.5 max-w-[235px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{focusedStateObj.name}</span>
                        <span className="text-[10px] text-sky-300 font-semibold">{focusedStateObj.fulfilment_pct}% Fulfilled</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1 text-center text-[10px]">
                        <div className="rounded px-1 py-0.5 bg-red-500/15 border border-red-500/40 text-red-200">
                          <div className="font-bold text-red-300">CRIT</div>
                          <div className="font-bold">{focusedStateObj.supply_channels?.CRITICAL?.share_pct ?? 0}%</div>
                        </div>
                        <div className="rounded px-1 py-0.5 bg-sky-500/15 border border-sky-500/40 text-sky-200">
                          <div className="font-bold text-sky-300">REG</div>
                          <div className="font-bold">{focusedStateObj.supply_channels?.REGULAR?.share_pct ?? 0}%</div>
                        </div>
                        <div className="rounded px-1 py-0.5 bg-emerald-500/15 border border-emerald-500/40 text-emerald-200">
                          <div className="font-bold text-emerald-300">BULK</div>
                          <div className="font-bold">{focusedStateObj.supply_channels?.BULK?.share_pct ?? 0}%</div>
                        </div>
                      </div>
                      <div className="text-[10px] text-slate-300 flex justify-between">
                        <span>Slices: <b>{focusedStateObj.affected_slices}/{focusedStateObj.total_slices}</b></span>
                        <span>Shipments: <b>{focusedStateObj.active_shipments}</b></span>
                      </div>
                      {focusedStateShortage && focusedStateShortage.missingItems.length > 0 && (
                        <div className="pt-1.5 border-t border-red-500/40 space-y-1">
                          <div className="text-[10px] font-bold text-red-300">
                            Missing ({focusedStateShortage.causingCountries.join(' & ')}):
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {focusedStateShortage.missingItems.map((m) => (
                              <span
                                key={m.id}
                                title={`${m.name} — ${m.whyItMatters}`}
                                className="px-1.5 py-0.5 rounded bg-red-950/90 border border-red-400/50 text-[10px] text-red-100 font-semibold"
                              >
                                {m.icon} {m.name}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Floating Dark Glass Info Badge when a Neighbouring Country is Zoomed In */}
                  {focusedCountryObj && (
                    <div
                      className={`absolute top-3 left-14 z-[450] backdrop-blur-md rounded-xl p-2.5 text-xs shadow-2xl space-y-2 max-w-[245px] border ${
                        focusedCountryObj.is_blocked
                          ? 'bg-black/95 border-white text-white'
                          : 'bg-[#0B1120]/90 border-sky-400/40 text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">
                          {focusedCountryObj.code} · {focusedCountryObj.name}
                        </span>
                        <span className="text-[10px] text-slate-300">Neighbour</span>
                      </div>
                      <div className="text-[10px] text-slate-300">
                        Links NE States:{' '}
                        <b className="text-white">
                          {(focusedCountryObj.bordering_states || []).join(', ') || 'NE Corridor'}
                        </b>
                      </div>
                      <button
                        disabled={blockActionLoading}
                        onClick={() =>
                          handleToggleCountryBlock(focusedCountryObj.name, !!focusedCountryObj.is_blocked)
                        }
                        className={`w-full py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition ${
                          focusedCountryObj.is_blocked
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : 'bg-white text-black hover:bg-slate-200'
                        } disabled:opacity-50`}
                      >
                        {blockActionLoading
                          ? 'Updating...'
                          : focusedCountryObj.is_blocked
                          ? `Restore ${focusedCountryObj.name}`
                          : `Block ${focusedCountryObj.name} (B&W)`}
                      </button>
                    </div>
                  )}

                  <MapContainer
                    center={[25.75, 92.8]}
                    zoom={6}
                    zoomControl={true}
                    className="w-full h-full"
                  >
                  <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
                  <OverviewMapZoomController focusedTarget={focusedTarget} showMidIndiaView={showMidIndiaView} />

                  {/* 5 Neighbouring Country Outlines (Bangladesh, Bhutan, Nepal, Myanmar, China) */}
                  {(crossBorderData?.countries || []).map((c: any) => {
                    const coords = c.boundary_geojson?.coordinates?.[0] || [];
                    if (coords.length < 3) return null;
                    const pos = coords.map((p: number[]) => [p[1], p[0]] as [number, number]);
                    const isFocused = focusedCountryObj?.name === c.name;
                    const isBlocked = !!c.is_blocked;
                    const baseCol = c.normal_color || '#60A5FA';
                    return (
                      <React.Fragment key={`ov-country-${c.code}`}>
                        {isBlocked ? (
                          <>
                            <Polygon
                              positions={pos}
                              pathOptions={{
                                color: '#000000',
                                weight: isFocused ? 14 : 11,
                                opacity: 0.98,
                                fillColor: '#09090B',
                                fillOpacity: isFocused ? 0.62 : 0.72,
                              }}
                              eventHandlers={{
                                click: () => handleTouchCountry(c.name),
                              }}
                            >
                              <Tooltip sticky>
                                {c.name} ({c.code}) · Simulated Interruption (Click to zoom or restore)
                              </Tooltip>
                            </Polygon>
                            <Polygon
                              positions={pos}
                              pathOptions={{
                                color: '#FFFFFF',
                                weight: isFocused ? 5.2 : 4.2,
                                opacity: 1.0,
                                fillOpacity: 0,
                                interactive: false,
                              }}
                            />
                            <Polygon
                              positions={pos}
                              pathOptions={{
                                color: '#000000',
                                weight: 2.0,
                                dashArray: '10 6',
                                opacity: 0.95,
                                fillOpacity: 0,
                                interactive: false,
                              }}
                            />
                          </>
                        ) : (
                          <>
                            <Polygon
                              positions={pos}
                              pathOptions={{
                                color: baseCol,
                                weight: isFocused ? 11 : focusedTarget ? 4.5 : 6.8,
                                opacity: isFocused ? 0.36 : focusedTarget ? 0.14 : 0.25,
                                fillOpacity: 0,
                                interactive: false,
                              }}
                            />
                            <Polygon
                              positions={pos}
                              pathOptions={{
                                color: '#020617',
                                weight: isFocused ? 5.2 : 3.0,
                                opacity: isFocused ? 0.92 : focusedTarget ? 0.45 : 0.8,
                                fillColor: baseCol,
                                fillOpacity: isFocused ? 0.11 : focusedTarget ? 0.03 : 0.08,
                              }}
                              eventHandlers={{
                                click: () => handleTouchCountry(c.name),
                              }}
                            >
                              <Tooltip sticky>
                                {c.name} ({c.code}) · Open Border Supplier (Click to zoom or block)
                              </Tooltip>
                            </Polygon>
                            <Polygon
                              positions={pos}
                              pathOptions={{
                                color: '#E2E8F0',
                                weight: isFocused ? 2.1 : 1.3,
                                opacity: isFocused ? 0.95 : focusedTarget ? 0.4 : 0.78,
                                fillOpacity: 0,
                                interactive: false,
                              }}
                            />
                          </>
                        )}
                        {c.center_lat && c.center_lng && (() => {
                          const goods = getCountryTradeGoods(c.name);
                          const goodsHtml = goods
                            .map((g) =>
                              isBlocked
                                ? `<span style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;background:rgba(127,29,29,0.85);border:1px solid #EF4444;font-size:9px;">
                                     <span style="opacity:0.4;text-decoration:line-through;">${g.icon}</span>
                                     <span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#FCA5A5;font-size:10px;font-weight:900;">✕</span>
                                   </span>`
                                : `<span style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;background:rgba(15,23,42,0.86);border:1px solid rgba(148,163,184,0.35);font-size:9px;">${g.icon}</span>`
                            )
                            .join('');
                          return (
                            <Marker
                              position={[c.center_lat, c.center_lng]}
                              icon={L.divIcon({
                                className: 'ov-country-badge',
                                html: `<div style="display:inline-flex;flex-direction:column;align-items:center;gap:2px;cursor:pointer;">
                                         ${
                                           isBlocked
                                             ? `<div style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap;background:#000000;border:2.5px solid #FFFFFF;border-radius:9999px;padding:2px 9px;box-shadow:0 0 0 2px #000000,0 4px 12px rgba(0,0,0,0.85);">
                                                  <span style="font-size:9px;font-weight:800;color:#CBD5E1;">${c.code}</span>
                                                  <span style="font-size:10px;font-weight:800;color:#FFFFFF;">${c.name}</span>
                                                </div>`
                                             : `<div style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap;background:rgba(11,17,32,0.88);border:1.5px solid ${isFocused ? '#FFFFFF' : 'rgba(226,232,240,0.5)'};border-radius:9999px;padding:2px 8px;box-shadow:0 2px 10px rgba(0,0,0,0.65);">
                                                  <span style="font-size:9px;font-weight:800;color:#93C5FD;">${c.code}</span>
                                                  <span style="font-size:10px;font-weight:700;color:#F8FAFC;">${c.name}</span>
                                                </div>`
                                         }
                                         ${
                                           goods.length > 0
                                             ? `<div style="display:inline-flex;align-items:center;gap:2px;padding:1px 3px;border-radius:6px;background:${
                                                 isBlocked ? 'rgba(69,10,10,0.92)' : 'rgba(11,17,32,0.8)'
                                               };border:1px solid ${isBlocked ? 'rgba(239,68,68,0.75)' : 'rgba(56,189,248,0.3)'};">${goodsHtml}</div>`
                                             : ''
                                         }
                                       </div>`,
                                iconSize: [140, 40],
                                iconAnchor: [70, 12],
                              })}
                              eventHandlers={{
                                click: () => handleTouchCountry(c.name),
                              }}
                            />
                          );
                        })()}
                      </React.Fragment>
                    );
                  })}
                  {(() => {
                    const STATE_GLOW_PALETTE: Record<string, { glow: string; core: string }> = {
                      AS: { glow: '#0EA5E9', core: '#7DD3FC' }, // Electric Cyan
                      AR: { glow: '#10B981', core: '#6EE7B7' }, // Luminous Emerald
                      SK: { glow: '#A855F7', core: '#D8B4FE' }, // Violet
                      ML: { glow: '#F59E0B', core: '#FDE68A' }, // Warm Amber
                      NL: { glow: '#EC4899', core: '#F9A8D4' }, // Magenta Rose
                      MN: { glow: '#06B6D4', core: '#A5F3FC' }, // Teal Aqua
                      MZ: { glow: '#84CC16', core: '#BEF264' }, // Lime Mint
                      TR: { glow: '#F97316', core: '#FDBA74' }, // Bright Coral
                    };
                    return overview.state_cards.map((st: any) => {
                      const coords = st.boundary_geojson?.coordinates?.[0] || [];
                      const isFocused = focusedStateCode === st.code;
                      const shortage = tradeShortages.stateShortages[st.code as NEStateCode];
                      const missingCount = shortage?.missingItems?.length || 0;
                      const pal = STATE_GLOW_PALETTE[st.code] || { glow: '#38BDF8', core: '#BAE6FD' };
                      const glowCol = isFocused ? '#38BDF8' : missingCount > 0 ? '#EF4444' : pal.glow;
                      const coreCol = isFocused ? '#E0F2FE' : missingCount > 0 ? '#FEE2E2' : pal.core;
                      return (
                        <React.Fragment key={st.code}>
                          {/* Layer 1: Wide Luminous Outer State Glow */}
                          <Polygon
                            positions={coords.map((c: number[]) => [c[1], c[0]])}
                            pathOptions={{
                              color: glowCol,
                              weight: isFocused ? 13 : focusedStateObj ? 5 : missingCount > 0 ? 10 : 8.5,
                              opacity: isFocused ? 0.42 : focusedStateObj ? 0.14 : missingCount > 0 ? 0.42 : 0.34,
                              fillOpacity: 0,
                              interactive: false,
                            }}
                          />
                          {/* Layer 2: Thick Dark Contrast Casing (Clickable Target) */}
                          <Polygon
                            positions={coords.map((c: number[]) => [c[1], c[0]])}
                            pathOptions={{
                              color: missingCount > 0 && !focusedStateObj ? '#DC2626' : '#020617',
                              weight: isFocused ? 6.5 : 3.8,
                              opacity: isFocused ? 0.94 : focusedStateObj ? 0.45 : 0.88,
                              fillColor: missingCount > 0 ? '#FCA5A5' : glowCol,
                              fillOpacity: isFocused ? 0.12 : focusedStateObj ? 0.02 : missingCount > 0 ? 0.30 : 0.12,
                            }}
                            eventHandlers={{
                              click: () => handleTouchState(st.code),
                            }}
                          >
                            <Tooltip sticky>
                              <div>
                                <div>
                                  <b>{st.name}</b> · Crit {st.supply_channels?.CRITICAL?.share_pct ?? 0}% · Reg {st.supply_channels?.REGULAR?.share_pct ?? 0}% · Bulk {st.supply_channels?.BULK?.share_pct ?? 0}%
                                </div>
                                {missingCount > 0 && (
                                  <div style={{ marginTop: '3px', color: '#FCA5A5', fontSize: '11px' }}>
                                    Shortage ({shortage.causingCountries.join(' & ')}):{' '}
                                    {shortage.missingItems.map((m) => `${m.icon} ${m.name}`).join(', ')}
                                  </div>
                                )}
                              </div>
                            </Tooltip>
                          </Polygon>
                          {/* Layer 3: Bright Glowing Core Rim */}
                          <Polygon
                            positions={coords.map((c: number[]) => [c[1], c[0]])}
                            pathOptions={{
                              color: coreCol,
                              weight: isFocused ? 2.6 : 1.7,
                              opacity: isFocused ? 1.0 : focusedStateObj ? 0.40 : 0.95,
                              fillOpacity: 0,
                              interactive: false,
                            }}
                          />
                        </React.Fragment>
                      );
                    });
                  })()}

                  {/* DEFAULT MODE (Neither state nor country touched): Mid-India + All 8 NE States Real Curved Highway Network in Glowy Blue + Green Recovery Routes */}
                  {!focusedTarget &&
                    MID_INDIA_ROADS.map((rd) => {
                      const wGlow = rd.tier === 'nh' ? 5.6 : 3.6;
                      const wCore = rd.tier === 'nh' ? 1.8 : 1.1;
                      return (
                        <React.Fragment key={`ov-mid-${rd.id}`}>
                          <Polyline
                            positions={rd.coords}
                            pathOptions={{ color: '#1D4ED8', weight: wGlow + 2.0, opacity: 0.18, interactive: false }}
                          />
                          <Polyline
                            positions={rd.coords}
                            pathOptions={{ color: '#0EA5E9', weight: wGlow, opacity: 0.38, interactive: false }}
                          />
                          <Polyline
                            positions={rd.coords}
                            pathOptions={{ color: '#7DD3FC', weight: wCore, opacity: 0.88 }}
                          >
                            <Tooltip sticky>{rd.name} (Mid-India National Supply Corridor)</Tooltip>
                          </Polyline>
                        </React.Fragment>
                      );
                    })}

                  {!focusedTarget &&
                    tradeShortages.affectedStateCodes.map((stCode) => {
                      const rec = MID_INDIA_RECOVERY_ROUTES[stCode];
                      if (!rec) return null;
                      const stShort = tradeShortages.stateShortages[stCode];
                      const missingText =
                        stShort?.missingItems?.map((m) => `${m.icon} ${m.name}`).join(', ') || 'Replenishment Cargo';
                      return (
                        <React.Fragment key={`ov-green-rec-${stCode}`}>
                          <Polyline
                            positions={rec.coords}
                            pathOptions={{ color: '#15803D', weight: 9.0, opacity: 0.30, interactive: false }}
                          />
                          <Polyline
                            positions={rec.coords}
                            pathOptions={{ color: '#22C55E', weight: 4.8, opacity: 0.72, interactive: false }}
                          />
                          <Polyline
                            positions={rec.coords}
                            pathOptions={{ color: '#86EFAC', weight: 2.1, dashArray: '8 5', opacity: 0.98 }}
                          >
                            <Tooltip sticky>
                              <div>
                                <b style={{ color: '#4ADE80' }}>Mid-India → {rec.hubName} (Green Supply Route)</b>
                                <br />
                                <span>
                                  Via {rec.corridorName} ({rec.distanceKm} km) · Replenishing: {missingText}
                                </span>
                              </div>
                            </Tooltip>
                          </Polyline>
                        </React.Fragment>
                      );
                    })}

                  {!focusedTarget && (
                    <Marker
                      position={MID_INDIA_HUB_COORDS}
                      icon={L.divIcon({
                        className: 'ov-mid-india-hub',
                        html: `<div style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">
                                 <span style="width:10px;height:10px;border-radius:9999px;background:#22C55E;border:2px solid #FFFFFF;box-shadow:0 0 12px #22C55E;"></span>
                                 <span style="background:rgba(6,78,59,0.92);border:1px solid #4ADE80;color:#ECFDF5;font-size:9px;font-weight:800;padding:2px 6px;border-radius:4px;">Mid-India Hub</span>
                               </div>`,
                        iconSize: [110, 20],
                        iconAnchor: [5, 10],
                      })}
                    >
                      <Tooltip sticky>Mid-India Strategic Reserve (Varanasi–Kanpur–Patna Corridor)</Tooltip>
                    </Marker>
                  )}

                  {!focusedTarget &&
                    DIGITAL_TWIN_ROADS.filter((rd) =>
                      ['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].includes(rd.region)
                    ).map((rd) => {
                      const wGlow = rd.tier === 'nh' ? 6.0 : rd.tier === 'sh' ? 4.0 : 2.8;
                      const wCore = rd.tier === 'nh' ? 1.9 : rd.tier === 'sh' ? 1.3 : 0.95;
                      return (
                        <React.Fragment key={`ov-reg-${rd.id}`}>
                          <Polyline
                            positions={rd.coords}
                            pathOptions={{ color: '#1D4ED8', weight: wGlow + 2.2, opacity: 0.2, interactive: false }}
                          />
                          <Polyline
                            positions={rd.coords}
                            pathOptions={{ color: '#0EA5E9', weight: wGlow, opacity: 0.42, interactive: false }}
                          />
                          <Polyline
                            positions={rd.coords}
                            pathOptions={{ color: '#7DD3FC', weight: wCore, opacity: 0.94 }}
                          >
                            <Tooltip sticky>{rd.name} ({rd.region})</Tooltip>
                          </Polyline>
                        </React.Fragment>
                      );
                    })}

                  {!focusedTarget &&
                    DIGITAL_TWIN_HUBS.filter(
                      (h) => h.role === 'key_hub' && ['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].includes(h.region)
                    ).map((hub) => (
                      <Marker
                        key={`spine-hub-${hub.name}`}
                        position={[hub.lat, hub.lng]}
                        icon={L.divIcon({
                          className: 'dt-spine-hub',
                          html: `<div style="display:flex;align-items:center;gap:4px;pointer-events:none;white-space:nowrap;">
                                   <span style="width:9px;height:9px;border-radius:9999px;background:#38BDF8;border:2px solid #FFFFFF;box-shadow:0 0 10px #38BDF8;"></span>
                                   <span style="background:rgba(11,17,32,0.86);border:1px solid rgba(56,189,248,0.45);color:#E0F2FE;font-size:9px;font-weight:700;padding:1px 5px;border-radius:4px;">${hub.name.replace(' (Hub)', '')}</span>
                                 </div>`,
                          iconSize: [96, 18],
                          iconAnchor: [4, 9],
                        })}
                        eventHandlers={{
                          click: () => handleTouchState(hub.region),
                        }}
                      />
                    ))}

                  {/* ZOOMED-IN STATE MODE: Reveal ALL Real Roads, Railways, Rivers, Hazard & Hubs ONLY for that Touched State */}
                  {focusedStateObj && (
                    <>
                      {/* Realistic Disaster Shader Overlay (Flood / Landslide / Earthquake) inside zoomed state */}
                      <HazardCanvasOverlay
                        scenarios={focusedStateObj.active_scenarios || []}
                        visible={true}
                        animProgress={1}
                      />

                      {/* 1. Rivers & Waterways inside touched state */}
                      {DIGITAL_TWIN_RIVERS.filter((rv) => rv.region === focusedStateObj.code).map((rv) => (
                        <Polyline
                          key={rv.id}
                          positions={rv.coords}
                          pathOptions={{ color: '#0284C7', weight: 3.5, opacity: 0.55 }}
                        >
                          <Tooltip sticky>{rv.name}</Tooltip>
                        </Polyline>
                      ))}

                      {/* 2. Real Curved State Roadways in Glowy Blue + ONLY localized Red section at Disaster/Riot + Green Safe Bypass */}
                      {(() => {
                        const stateRoads = DIGITAL_TWIN_ROADS.filter((rd) => rd.region === focusedStateObj.code);
                        const stateHubs = DIGITAL_TWIN_HUBS.filter((h) => h.region === focusedStateObj.code);
                        const activeScs = focusedStateObj.active_scenarios || [];
                        const tightHazPolys = buildTightHazardPolygons(activeScs);
                        const safeBypassPaths = computeSafeAvoidanceRoutes(stateRoads, stateHubs, activeScs);
                        return (
                          <>
                            {stateRoads.map((rd) => {
                              const { safeSegments, hazardSegments } = splitRoadByHazards(rd.coords, tightHazPolys);
                              const wOuter = rd.tier === 'nh' ? 9.5 : rd.tier === 'sh' ? 7 : 5.2;
                              const wMid = rd.tier === 'nh' ? 5.2 : rd.tier === 'sh' ? 3.8 : 2.8;
                              const wCore = rd.tier === 'nh' ? 2.2 : rd.tier === 'sh' ? 1.6 : 1.25;
                              return (
                                <React.Fragment key={`zoom-${rd.id}`}>
                                  {safeSegments.map((segCoords, sIdx) => (
                                    <React.Fragment key={`zoom-${rd.id}-s-${sIdx}`}>
                                      <Polyline
                                        positions={segCoords}
                                        pathOptions={{ color: '#1D4ED8', weight: wOuter, opacity: 0.22 }}
                                      />
                                      <Polyline
                                        positions={segCoords}
                                        pathOptions={{ color: '#0EA5E9', weight: wMid, opacity: 0.48 }}
                                      />
                                      <Polyline
                                        positions={segCoords}
                                        pathOptions={{ color: '#7DD3FC', weight: wCore, opacity: 0.98 }}
                                      >
                                        <Tooltip sticky>
                                          {rd.name} · <b style={{ color: '#38BDF8' }}>Open Glowy Blue Highway</b>
                                        </Tooltip>
                                      </Polyline>
                                    </React.Fragment>
                                  ))}
                                  {hazardSegments.map((hazCoords, hIdx) => (
                                    <React.Fragment key={`zoom-${rd.id}-h-${hIdx}`}>
                                      <Polyline
                                        positions={hazCoords}
                                        pathOptions={{ color: '#991B1B', weight: wOuter + 2, opacity: 0.42 }}
                                      />
                                      <Polyline
                                        positions={hazCoords}
                                        pathOptions={{ color: '#EF4444', weight: wMid + 1.1, opacity: 0.78 }}
                                      />
                                      <Polyline
                                        positions={hazCoords}
                                        pathOptions={{ color: '#FCA5A5', weight: wCore, dashArray: '7 5', opacity: 0.98 }}
                                      >
                                        <Tooltip sticky>
                                          {rd.name} ·{' '}
                                          <b style={{ color: '#FCA5A5' }}>
                                            Disrupted Section (Disaster / Riot Zone) — Use Green Safe Bypass
                                          </b>
                                        </Tooltip>
                                      </Polyline>
                                    </React.Fragment>
                                  ))}
                                </React.Fragment>
                              );
                            })}
                            {safeBypassPaths.map((sr) => (
                              <React.Fragment key={`ov-safe-${sr.id}`}>
                                <Polyline
                                  positions={sr.coords}
                                  pathOptions={{ color: '#15803D', weight: 9.5, opacity: 0.30, interactive: false }}
                                />
                                <Polyline
                                  positions={sr.coords}
                                  pathOptions={{ color: '#22C55E', weight: 5.2, opacity: 0.68, interactive: false }}
                                />
                                <Polyline
                                  positions={sr.coords}
                                  pathOptions={{ color: '#86EFAC', weight: 2.3, dashArray: '8 5', opacity: 0.98 }}
                                >
                                  <Tooltip sticky>
                                    <div>
                                      <b style={{ color: '#4ADE80' }}>Green Safe &amp; Traffic-Free Bypass Route</b>
                                      <br />
                                      <span>
                                        {sr.originName} → {sr.destName} ({sr.distanceKm} km) · {sr.reason}
                                      </span>
                                    </div>
                                  </Tooltip>
                                </Polyline>
                              </React.Fragment>
                            ))}
                          </>
                        );
                      })()}

                      {/* 3. Glowy Digital Twin Railway Network inside touched state */}
                      {DIGITAL_TWIN_RAILWAYS.filter((rw) => rw.region === focusedStateObj.code).map((rw) => (
                        <React.Fragment key={rw.id}>
                          <Polyline
                            positions={rw.coords}
                            pathOptions={{ color: '#0284C7', weight: 6.5, opacity: 0.28 }}
                          />
                          <Polyline
                            positions={rw.coords}
                            pathOptions={{ color: '#0F172A', weight: 3.8, opacity: 0.9 }}
                          />
                          <Polyline
                            positions={rw.coords}
                            pathOptions={{ color: '#BAE6FD', weight: 2.0, dashArray: '5 6', opacity: 0.96 }}
                          >
                            <Tooltip sticky>Railway: {rw.name}</Tooltip>
                          </Polyline>
                        </React.Fragment>
                      ))}

                      {/* 4. Key Hubs & Distribution Centres inside touched state */}
                      {DIGITAL_TWIN_HUBS.filter((h) => h.region === focusedStateObj.code).map((hub) => {
                        const dotColor =
                          hub.role === 'key_hub' ? '#38BDF8' : hub.role === 'dist_centre' ? '#F59E0B' : '#22C55E';
                        return (
                          <Marker
                            key={`zhub-${hub.name}`}
                            position={[hub.lat, hub.lng]}
                            icon={L.divIcon({
                              className: 'dt-zoom-hub',
                              html: `<div style="display:flex;align-items:center;gap:4px;pointer-events:none;white-space:nowrap;">
                                       <span style="width:10px;height:10px;border-radius:${hub.role === 'warehouse' ? '3px' : '9999px'};background:${dotColor};border:2px solid #FFFFFF;box-shadow:0 0 12px ${dotColor};"></span>
                                       <span style="background:rgba(11,17,32,0.92);border:1px solid rgba(255,255,255,0.28);color:#FFFFFF;font-size:10px;font-weight:700;padding:1px 6px;border-radius:4px;">${hub.name}</span>
                                     </div>`,
                              iconSize: [120, 20],
                              iconAnchor: [5, 10],
                            })}
                          />
                        );
                      })}

                      {/* 5. State Warehouses / Depots */}
                      {focusedStateObj.depots?.map((dp: any) =>
                        dp.lat && dp.lng ? (
                          <CircleMarker
                            key={dp.depot_id}
                            center={[dp.lat, dp.lng]}
                            radius={5}
                            pathOptions={{
                              color: '#FFFFFF',
                              weight: 1.5,
                              fillColor: dp.operational_status === 'Operational' ? '#22C55E' : '#F97316',
                              fillOpacity: 0.95,
                            }}
                          >
                            <Tooltip>
                              Depot / Warehouse: {dp.name} ({dp.operational_status}) · {dp.available_stock} u
                            </Tooltip>
                          </CircleMarker>
                        ) : null
                      )}
                    </>
                  )}
                  {/* ZOOMED-IN NEIGHBOUR COUNTRY MODE: Real Country Roadways (Glowy Blue, or Thick B&W when Blocked) */}
                  {focusedCountryObj && (
                    <>
                      {DIGITAL_TWIN_ROADS.filter((rd) => rd.region === focusedCountryObj.code).map((rd) => {
                        const blockedCountry = !!focusedCountryObj.is_blocked;
                        return (
                          <React.Fragment key={`zoom-croad-${rd.id}`}>
                            <Polyline
                              positions={rd.coords}
                              pathOptions={{
                                color: blockedCountry ? '#000000' : '#1D4ED8',
                                weight: blockedCountry ? 9.5 : 8.5,
                                opacity: blockedCountry ? 0.95 : 0.24,
                              }}
                            />
                            <Polyline
                              positions={rd.coords}
                              pathOptions={{
                                color: blockedCountry ? '#FFFFFF' : '#0EA5E9',
                                weight: blockedCountry ? 4.0 : 4.5,
                                opacity: blockedCountry ? 0.96 : 0.48,
                              }}
                            />
                            <Polyline
                              positions={rd.coords}
                              pathOptions={{
                                color: blockedCountry ? '#000000' : '#7DD3FC',
                                weight: 1.8,
                                dashArray: blockedCountry ? '8 6' : undefined,
                                opacity: 0.98,
                              }}
                            >
                              <Tooltip sticky>
                                {rd.name} ·{' '}
                                <b>
                                  {blockedCountry
                                    ? 'Simulated Interruption (Click Reset or Restore)'
                                    : 'Active Cross-Border Feedway'}
                                </b>
                              </Tooltip>
                            </Polyline>
                          </React.Fragment>
                        );
                      })}

                      {DIGITAL_TWIN_HUBS.filter((h) => h.region === focusedCountryObj.code).map((hub) => (
                        <Marker
                          key={`zc-hub-${hub.name}`}
                          position={[hub.lat, hub.lng]}
                          icon={L.divIcon({
                            className: 'dt-zoom-hub',
                            html: `<div style="display:flex;align-items:center;gap:4px;pointer-events:none;white-space:nowrap;">
                                     <span style="width:10px;height:10px;border-radius:9999px;background:${
                                       focusedCountryObj.is_blocked ? '#FFFFFF' : '#38BDF8'
                                     };border:2px solid ${
                              focusedCountryObj.is_blocked ? '#000000' : '#FFFFFF'
                            };box-shadow:0 0 10px ${focusedCountryObj.is_blocked ? '#FFFFFF' : '#38BDF8'};"></span>
                                     <span style="background:rgba(11,17,32,0.92);border:1px solid rgba(255,255,255,0.28);color:#FFFFFF;font-size:10px;font-weight:700;padding:1px 6px;border-radius:4px;">${hub.name}</span>
                                   </div>`,
                            iconSize: [120, 20],
                            iconAnchor: [5, 10],
                          })}
                        />
                      ))}
                    </>
                  )}
                </MapContainer>
              </div>
                {focusedStateObj && (
                  <div className="px-4 py-2 bg-[#0E1629] border-t border-[#263248] flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
                    <span className="inline-flex items-center gap-1.5"><span className="w-4 h-0.5 bg-[#38BDF8] inline-block" /> Open / Alternate Way</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-4 h-0.5 bg-[#F97316] inline-block" /> Disaster-Blocked Road</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-4 h-0.5 border-b-2 border-dashed border-white inline-block" /> Railways</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#38BDF8] inline-block" /> Key Hub</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#22C55E] inline-block" /> Warehouse</span>
                  </div>
                )}
                {focusedCountryObj && (
                  <div className="px-4 py-2 bg-[#0E1629] border-t border-[#263248] flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
                    <span className="inline-flex items-center gap-1.5"><span className="w-4 h-0.5 bg-[#38BDF8] inline-block" /> Open Cross-Border Highway</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-4 h-1 bg-white border border-black inline-block" /> Interrupted Country (Thick B&amp;W)</span>
                    <span className="text-slate-400">Synced with Corridor Blockade Simulator</span>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* State-by-State Logistics Supply Chain & Live Delivery Tracker */}
      {(() => {
        const selectedCard =
          overview.state_cards.find((c: any) => c.code === logisticsStateCode) ||
          overview.state_cards[0];
        if (!selectedCard) return null;
        const scShipments: any[] = selectedCard.shipments || [];
        const scDepots: any[] = selectedCard.depots || [];
        const scChan = selectedCard.supply_channels || {};
        const openSegs = Math.max(
          0,
          (selectedCard.total_segments || 0) - (selectedCard.blocked_or_risky_segments || 0)
        );
        return (
          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Truck className="w-4 h-4 text-cyan-400" />
                  State-by-State Logistics Supply Chain &amp; Delivery Location Tracker
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Select any state to inspect its separate supply chain: Warehouses → Critical / Regular / Bulk Goods → Corridors → Where every delivery is right now.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleAdvanceOverviewShipments(selectedCard.code)}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  Step {selectedCard.code} Deliveries (+20%)
                </button>
                <button
                  onClick={() => selectState(selectedCard.code, 'supply_chain')}
                  className="px-3 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#263248] text-sky-300 text-xs font-semibold flex items-center gap-1"
                >
                  Open {selectedCard.name} Supply Chain <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* 8 Separate State Selector Pills */}
            <div className="flex flex-wrap gap-1.5">
              {overview.state_cards.map((st: any) => {
                const active = st.code === selectedCard.code;
                const hasDis = st.active_disaster_count > 0;
                return (
                  <button
                    key={`tab-${st.code}`}
                    onClick={() => setLogisticsStateCode(st.code)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-blue-600 border-blue-400 text-white shadow'
                        : 'bg-[#182235] border-[#263248] text-slate-300 hover:bg-[#1E2B42]'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        hasDis ? 'bg-red-400 animate-pulse' : 'bg-emerald-400'
                      }`}
                    />
                    <span>{st.name}</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/30 text-cyan-200">
                      {st.active_shipments} active
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 4-Stage Visual Logistics Chain Strip for Selected State */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
              {/* Step 1: Source Warehouses / Depots */}
              <div className="bg-[#182235] border border-[#263248] rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-300 uppercase text-[11px] flex items-center gap-1.5">
                    <Warehouse className="w-3.5 h-3.5" /> 1. Depots ({scDepots.length})
                  </span>
                  <span className="text-[10px] text-slate-400">{selectedCard.code} Source</span>
                </div>
                <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                  {scDepots.map((dp: any) => (
                    <div key={dp.depot_id} className="flex items-center justify-between text-[11px] bg-[#0E1629] px-2 py-1 rounded border border-white/5">
                      <div className="truncate pr-2">
                        <div className="font-semibold text-white truncate">{dp.name}</div>
                        <div className="text-[10px] text-slate-400">{dp.facility_type}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={dp.operational_status === 'Operational' ? 'text-emerald-400 font-bold text-[10px]' : 'text-orange-300 font-bold text-[10px]'}>
                          {dp.operational_status}
                        </div>
                        <div className="text-[10px] text-slate-300">{dp.available_stock.toLocaleString()} u</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Step 2: Disaster-Shifted Critical / Regular / Bulk Split */}
              <div className="bg-[#182235] border border-[#263248] rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-violet-300 uppercase text-[11px] flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5" /> 2. Goods Split ({selectedCard.code})
                  </span>
                  <span className={`text-[10px] font-bold ${selectedCard.active_disaster_count > 0 ? 'text-red-300' : 'text-emerald-300'}`}>
                    {selectedCard.active_disaster_count > 0 ? 'Disaster Surge' : 'Baseline'}
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  {[
                    { key: 'CRITICAL', label: 'Critical (Emergency)', cls: 'text-red-300 bg-red-500/10 border-red-500/30' },
                    { key: 'REGULAR', label: 'Regular (Daily)', cls: 'text-sky-300 bg-sky-500/10 border-sky-500/30' },
                    { key: 'BULK', label: 'Bulk (Heavy/Fuel)', cls: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30' },
                  ].map((item) => {
                    const c = scChan[item.key] || { share_pct: 0, allocated: 0, required: 0, shortage: 0 };
                    return (
                      <div key={item.key} className={`flex items-center justify-between px-2 py-1.5 rounded border ${item.cls}`}>
                        <span className="font-semibold">{item.label}</span>
                        <span>
                          <b>{c.share_pct}%</b> ({c.allocated}/{c.required})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Route & Corridor Health */}
              <div className="bg-[#182235] border border-[#263248] rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-300 uppercase text-[11px] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" /> 3. Route Network
                  </span>
                  <span className="text-[10px] text-slate-400">Multi-Modal</span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  <div className="flex justify-between"><span className="text-slate-400">Open Corridors:</span><b className="text-emerald-300">{openSegs} / {selectedCard.total_segments || 0}</b></div>
                  <div className="flex justify-between"><span className="text-slate-400">Blocked / Risky:</span><b className={selectedCard.blocked_or_risky_segments > 0 ? 'text-red-400' : 'text-emerald-400'}>{selectedCard.blocked_or_risky_segments}</b></div>
                  <div className="flex justify-between"><span className="text-slate-400">Affected Destinations:</span><b className="text-amber-300">{selectedCard.affected_destinations} / {selectedCard.destinations_count || 0}</b></div>
                  <div className="flex justify-between"><span className="text-slate-400">Hazard Mode:</span><b className="text-white">{(selectedCard.active_disaster_types || []).join(', ') || 'Normal Ops'}</b></div>
                </div>
              </div>

              {/* Step 4: Delivery Summary */}
              <div className="bg-[#182235] border border-[#263248] rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-cyan-300 uppercase text-[11px] flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5" /> 4. Deliveries ({scShipments.length})
                  </span>
                  <span className="text-[10px] text-cyan-200 font-bold">{selectedCard.fulfilment_pct}% Fulfilled</span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  <div className="flex justify-between"><span className="text-slate-400">In Transit / Dispatched:</span><b className="text-cyan-300">{scShipments.filter((x) => ['In transit', 'Dispatched'].includes(x.status)).length}</b></div>
                  <div className="flex justify-between"><span className="text-slate-400">Rerouted / Delayed:</span><b className="text-amber-300">{scShipments.filter((x) => ['Rerouted', 'Delayed'].includes(x.status)).length}</b></div>
                  <div className="flex justify-between"><span className="text-slate-400">Delivered:</span><b className="text-emerald-300">{scShipments.filter((x) => x.status === 'Delivered').length}</b></div>
                  <button
                    onClick={() => selectState(selectedCard.code, 'shipments')}
                    className="w-full mt-1 py-1 rounded bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-200 font-semibold text-[11px]"
                  >
                    Open Full 11-Stage Shipment Map →
                  </button>
                </div>
              </div>
            </div>

            {/* Live Deliveries & Where Every Delivery Is Table */}
            <div className="overflow-x-auto border border-[#263248] rounded-xl bg-[#0E1629]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#263248] text-slate-400 bg-[#111827]">
                    <th className="py-2 px-3">Shipment</th>
                    <th className="py-2 px-3">Goods &amp; Channel</th>
                    <th className="py-2 px-3">Origin Depot → Destination Post</th>
                    <th className="py-2 px-3">Mode / Vehicle</th>
                    <th className="py-2 px-3">Where Is Delivery Right Now?</th>
                    <th className="py-2 px-3">Progress &amp; ETA</th>
                    <th className="py-2 px-3 text-right">Map Action</th>
                  </tr>
                </thead>
                <tbody>
                  {scShipments.map((sp: any) => {
                    const chCls =
                      sp.supply_channel === 'CRITICAL'
                        ? 'bg-red-500/20 text-red-300 border-red-500/40'
                        : sp.supply_channel === 'REGULAR'
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
                    const stCls =
                      sp.status === 'Delivered'
                        ? 'text-emerald-300'
                        : sp.status === 'Delayed' || sp.status === 'Rerouted'
                        ? 'text-amber-300'
                        : 'text-cyan-300';
                    return (
                      <tr key={sp.shipment_id} className="border-b border-[#1E293B] hover:bg-[#182235]">
                        <td className="py-2 px-3 font-mono font-bold text-cyan-300">{sp.shipment_id}</td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1.5">
                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${chCls}`}>
                              {sp.supply_channel}
                            </span>
                            <span className="text-white font-medium">
                              {sp.goods_category} ({sp.quantity})
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-slate-200">
                          <span className="text-emerald-300">{sp.origin_name}</span>
                          <span className="mx-1.5 text-slate-500">→</span>
                          <span className="text-white font-semibold">{sp.destination_name}</span>
                        </td>
                        <td className="py-2 px-3 text-slate-300">
                          {sp.transport_mode} · <span className="text-slate-400">{sp.vehicle_assignment}</span>
                        </td>
                        <td className="py-2 px-3">
                          <div className={`font-semibold ${stCls}`}>
                            {sp.status} — {sp.current_stage_label}
                          </div>
                          {sp.delay_reason ? (
                            <div className="text-[10px] text-amber-300/90">{sp.delay_reason}</div>
                          ) : null}
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-1.5 bg-[#182235] rounded-full overflow-hidden">
                              <div
                                className={`h-full ${sp.status === 'Delivered' ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                                style={{ width: `${Math.min(100, sp.simulated_progress_pct || 0)}%` }}
                              />
                            </div>
                            <span className="text-[11px] text-slate-200 font-semibold">
                              {Math.round(sp.simulated_progress_pct || 0)}% · {sp.estimated_delivery_hours}h
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            onClick={() => handleTrackOnMap(selectedCard.code, sp.shipment_id)}
                            className="px-2 py-1 rounded bg-blue-600/25 hover:bg-blue-600/45 border border-blue-500/40 text-blue-200 text-[11px] font-semibold"
                          >
                            Track on Map
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Bottom Operational Panels */}
      {/* Compact 5-Country Cross-Border Trade Monitor Bar */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="font-bold text-slate-300 uppercase tracking-wider text-[11px]">
          5-Country Cross-Border Trade Monitor:
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {[
            { name: 'Bangladesh', icons: '🪨 🧱 🐟 🍍 🌶️', note: 'Coal, Cement, Fish, Fruits' },
            { name: 'Myanmar', icons: '🥜 🪵 🌶️ 🌾', note: 'Areca Nut, Timber, Pulses' },
            { name: 'Bhutan', icons: '⚡ 🪨 🪵 🌾', note: 'Hydropower, Minerals' },
            { name: 'China (Tibet)', icons: '🧶 🌾', note: 'Limited Wool / Crafts' },
            { name: 'Nepal', icons: '🌾 🧶', note: 'Sikkim Highland Goods' },
          ].map((ct) => (
            <button
              key={ct.name}
              onClick={() => setActivePage('intl_map')}
              className="px-2.5 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#263248] text-left flex items-center gap-2"
            >
              <span>{ct.icons}</span>
              <span className="font-semibold text-white">{ct.name}</span>
              <span className="text-[10px] text-slate-400 hidden sm:inline">· {ct.note}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Alerts & Risk Summary */}
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-orange-400" />
              Recent Simulated Alerts
            </h2>
            <span className="text-[10px] text-slate-400">{overview.recent_alerts.length} active</span>
          </div>
          {overview.recent_alerts.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center border border-dashed border-[#263248] rounded-lg">
              All corridors open in baseline state. Run any state simulation to inspect alerts.
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {overview.recent_alerts.map((al: any, i: number) => (
                <div key={i} className="p-2.5 rounded-lg bg-[#182235] border border-[#263248] text-xs">
                  <div className="font-semibold text-red-300">{al.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{al.detail}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top Affected Destinations & Supply-Chain Status */}
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <h2 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-blue-400" />
            Priority Remote Destinations
          </h2>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {overview.top_affected_destinations.map((d: any) => (
              <div
                key={d.destination_id}
                className="p-2.5 rounded-lg bg-[#182235] border border-[#263248] flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-100">{d.name}</div>
                  <div className="text-[11px] text-slate-400">
                    Pop. {d.population_served.toLocaleString()} · {d.connectivity_status}
                  </div>
                </div>
                <span
                  className={`text-xs font-bold ${
                    d.fulfilment_pct < 70
                      ? 'text-red-400'
                      : d.fulfilment_pct < 95
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                  }`}
                >
                  {d.fulfilment_pct}%
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* AI Recommendations & Activity Timeline */}
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <BrainCircuit className="w-4 h-4 text-violet-400" />
              AI Decision Recommendations
            </h2>
            <button
              onClick={() => setActivePage('ai_centre')}
              className="text-[11px] text-violet-400 hover:underline"
            >
              Open Centre
            </button>
          </div>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {overview.ai_recommendations.slice(0, 4).map((r: any) => (
              <div key={r.rec_code} className="p-2.5 rounded-lg bg-[#182235] border border-[#263248] text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100 truncate">{r.title}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 shrink-0">
                    {Math.round(r.data_confidence * 100)}% conf
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 mt-1 line-clamp-2">{r.recommendation}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const MetricCard: React.FC<{
  label: string;
  value: string | number;
  icon: React.ReactNode;
  accent?: string;
}> = ({ label, value, icon }) => (
  <div className="bg-[#111827] border border-[#263248] rounded-xl p-3 flex flex-col justify-between">
    <div className="flex items-center justify-between text-[11px] text-slate-400">
      <span className="truncate">{label}</span>
      {icon}
    </div>
    <div className="text-lg font-bold text-white mt-1.5">{value}</div>
  </div>
);
