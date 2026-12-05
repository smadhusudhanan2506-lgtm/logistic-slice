import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  Clock,
  FastForward,
  MapPin,
  Navigation,
  PackageCheck,
  Plus,
  RotateCcw,
  ShieldCheck,
  Truck,
  Warehouse,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { GisMap } from '../components/GisMap';
import { InspectorPanel } from '../components/InspectorPanel';
import { api } from '../api/client';

const STATUS_OPTIONS = [
  'Planned',
  'Prepared',
  'Dispatched',
  'In transit',
  'Delayed',
  'Rerouted',
  'Delivered',
  'Cancelled',
];

const CHANNEL_BADGE: Record<string, string> = {
  CRITICAL: 'bg-red-500/20 text-red-300 border border-red-500/40',
  REGULAR: 'bg-sky-500/20 text-sky-300 border border-sky-500/40',
  BULK: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
};

const GOODS_ICON: Record<string, string> = {
  Medicine: '💊',
  Food: '🍱',
  Water: '💧',
  Fuel: '⛽',
  'Emergency Supplies': '🚑',
};

type StagePillarKey = 'WAREHOUSING' | 'FULFILMENT' | 'FREIGHT' | 'DISTRIBUTION' | 'PARCEL' | 'RETURNS';

const getCurrentPipelineStage = (s: any): { key: StagePillarKey; index: number; label: string } => {
  if (s.status === 'Delivered') {
    return s.reverse_logistics_status && s.reverse_logistics_status !== 'None'
      ? { key: 'RETURNS', index: 5, label: 'Returns Management' }
      : { key: 'PARCEL', index: 4, label: 'Parcel Delivered' };
  }
  if (s.status === 'Planned') return { key: 'WAREHOUSING', index: 0, label: 'Warehousing' };
  if (s.status === 'Prepared') return { key: 'FULFILMENT', index: 1, label: 'Fulfilment (Pick & Pack)' };
  if (s.status === 'Dispatched') return { key: 'FREIGHT', index: 2, label: 'Freight Dispatch' };
  const pct = Number(s.simulated_progress_pct || 0);
  if (pct >= 80) return { key: 'PARCEL', index: 4, label: 'Parcel Shipping (Last-Mile)' };
  return { key: 'DISTRIBUTION', index: 3, label: 'Distribution Network' };
};

export const ShipmentsPage: React.FC = () => {
  const {
    workspace,
    selectedStateCode,
    highlightedShipmentId,
    setHighlightedShipmentId,
    setInspected,
    refreshWorkspace,
    notify,
  } = useLogiSliceStore();

  const [showCreate, setShowCreate] = useState(false);
  const [originDepot, setOriginDepot] = useState('');
  const [destId, setDestId] = useState('');
  const [goodsCat, setGoodsCat] = useState('Medicine');
  const [channel, setChannel] = useState('CRITICAL');
  const [qty, setQty] = useState(60);
  const [statusFilter, setStatusFilter] = useState('All');
  const [showGranular11, setShowGranular11] = useState(false);

  const depotLookup = useMemo(() => {
    const m: Record<string, any> = {};
    (workspace?.depots || []).forEach((d) => {
      m[d.depot_id] = d;
    });
    return m;
  }, [workspace?.depots]);

  const destLookup = useMemo(() => {
    const m: Record<string, any> = {};
    (workspace?.destinations || []).forEach((d) => {
      m[d.destination_id] = d;
    });
    return m;
  }, [workspace?.destinations]);

  if (!workspace) {
    return <div className="p-6 text-sm text-slate-400">Loading supply chain &amp; delivery tracker...</div>;
  }

  const allShipments = workspace.shipments || [];
  const shipments = allShipments.filter((s) => statusFilter === 'All' || s.status === statusFilter);
  const tracked = shipments.find((x) => x.shipment_id === highlightedShipmentId) || shipments[0] || null;

  const summary = {
    total: allShipments.length,
    inTransit: allShipments.filter((s) => ['Dispatched', 'In transit', 'Rerouted'].includes(s.status)).length,
    delivered: allShipments.filter((s) => s.status === 'Delivered').length,
    alerts: allShipments.filter((s) => ['Delayed', 'Rerouted'].includes(s.status)).length,
    criticalUnits: Math.round(
      allShipments.filter((s) => s.supply_channel === 'CRITICAL').reduce((a, s) => a + s.quantity, 0)
    ),
    regularUnits: Math.round(
      allShipments.filter((s) => s.supply_channel === 'REGULAR').reduce((a, s) => a + s.quantity, 0)
    ),
    bulkUnits: Math.round(
      allShipments.filter((s) => s.supply_channel === 'BULK').reduce((a, s) => a + s.quantity, 0)
    ),
  };

  const handleAdvance = async () => {
    try {
      const res = await api.advanceShipments(selectedStateCode);
      await refreshWorkspace();
      notify(`Advanced simulated movement for ${res.advanced_count} active consignment(s).`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleStatusChange = async (shipmentId: string, status: string) => {
    try {
      await api.updateShipmentStatus(shipmentId, status);
      await refreshWorkspace();
      notify(`Consignment ${shipmentId} updated to ${status}.`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const dep = originDepot || workspace.depots[0]?.depot_id;
    const dst = destId || workspace.destinations[0]?.destination_id;
    if (!dep || !dst) return;
    try {
      const res = await api.createShipment(selectedStateCode, {
        origin_depot_id: dep,
        destination_id: dst,
        goods_category: goodsCat,
        supply_channel: channel,
        quantity: qty,
      });
      setShowCreate(false);
      setHighlightedShipmentId(res.shipment_id);
      await refreshWorkspace();
      notify(`Created supply chain consignment ${res.shipment_id}.`);
    } catch (err: any) {
      notify(err.message);
    }
  };

  const formatTimeLabel = (iso?: string) => {
    if (!iso) return 'Scheduled Today';
    try {
      const dt = new Date(iso);
      return dt.toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'Scheduled Today';
    }
  };

  const trackedOriginName = tracked ? depotLookup[tracked.origin_depot_id]?.name || tracked.origin_depot_id : '';
  const trackedDestName = tracked ? destLookup[tracked.destination_id]?.name || tracked.destination_id : '';
  const trackedStage = tracked ? getCurrentPipelineStage(tracked) : null;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header Bar */}
      <div className="bg-[#111827] border-b border-[#263248] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-sm font-bold text-white flex items-center gap-2">
            <Truck className="w-4 h-4 text-cyan-400" />
            End-to-End Supply Chain &amp; Delivery Tracking — {workspace.state.name}
          </h1>
          <p className="text-[11px] text-slate-400">
            End-to-end logistics pipeline: Warehousing → Fulfilment → Freight → Distribution (Green Safe Bypass) → Parcel Delivery → Returns.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="All">All Consignments ({allShipments.length})</option>
            {STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <button
            onClick={handleAdvance}
            className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center gap-1.5"
          >
            <FastForward className="w-3.5 h-3.5" />
            Advance Active (+20%)
          </button>
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            New Shipment
          </button>
        </div>
      </div>

      {/* Create Form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-[#182235] border-b border-[#263248] p-3 grid grid-cols-1 sm:grid-cols-6 gap-2 text-xs shrink-0"
        >
          <select
            value={originDepot || workspace.depots[0]?.depot_id}
            onChange={(e) => setOriginDepot(e.target.value)}
            className="bg-[#0E1629] border border-[#263248] rounded px-2 py-1.5 text-white"
          >
            {workspace.depots.map((d) => (
              <option key={d.depot_id} value={d.depot_id}>
                From: {d.name}
              </option>
            ))}
          </select>
          <select
            value={destId || workspace.destinations[0]?.destination_id}
            onChange={(e) => setDestId(e.target.value)}
            className="bg-[#0E1629] border border-[#263248] rounded px-2 py-1.5 text-white"
          >
            {workspace.destinations.map((d) => (
              <option key={d.destination_id} value={d.destination_id}>
                To: {d.name}
              </option>
            ))}
          </select>
          <select
            value={goodsCat}
            onChange={(e) => setGoodsCat(e.target.value)}
            className="bg-[#0E1629] border border-[#263248] rounded px-2 py-1.5 text-white"
          >
            <option value="Medicine">Medicine</option>
            <option value="Food">Food</option>
            <option value="Water">Water</option>
            <option value="Fuel">Fuel</option>
            <option value="Emergency Supplies">Emergency Supplies</option>
          </select>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="bg-[#0E1629] border border-[#263248] rounded px-2 py-1.5 text-white"
          >
            <option value="CRITICAL">CRITICAL</option>
            <option value="REGULAR">REGULAR</option>
            <option value="BULK">BULK</option>
          </select>
          <input
            type="number"
            min={1}
            value={qty}
            onChange={(e) => setQty(Number(e.target.value))}
            className="bg-[#0E1629] border border-[#263248] rounded px-2 py-1.5 text-white"
          />
          <button type="submit" className="rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">
            Dispatch Plan
          </button>
        </form>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Top Map Area */}
          <div className="h-[38%] min-h-[210px] shrink-0">
            <GisMap compact />
          </div>

          {/* Lower Scrollable Supply Chain Console */}
          <div className="flex-1 overflow-y-auto bg-[#0E1629] border-t border-[#263248] p-3.5 space-y-4">
            {/* Compact KPI Strip */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
              <div className="bg-[#111827] border border-[#263248] rounded-lg px-3 py-2">
                <div className="text-[10px] text-slate-400 uppercase font-semibold">Total Consignments</div>
                <div className="text-base font-bold text-white">{summary.total}</div>
              </div>
              <div className="bg-[#111827] border border-cyan-500/30 rounded-lg px-3 py-2">
                <div className="text-[10px] text-cyan-300 uppercase font-semibold">Active Freight / Transit</div>
                <div className="text-base font-bold text-cyan-300">{summary.inTransit}</div>
              </div>
              <div className="bg-[#111827] border border-emerald-500/30 rounded-lg px-3 py-2">
                <div className="text-[10px] text-emerald-300 uppercase font-semibold">Delivered &amp; Verified</div>
                <div className="text-base font-bold text-emerald-300">{summary.delivered}</div>
              </div>
              <div className="bg-[#111827] border border-amber-500/30 rounded-lg px-3 py-2">
                <div className="text-[10px] text-amber-300 uppercase font-semibold">Bypass / Delay Alerts</div>
                <div className="text-base font-bold text-amber-300">{summary.alerts}</div>
              </div>
              <div className="bg-[#111827] border border-[#263248] rounded-lg px-3 py-2 col-span-2 md:col-span-1">
                <div className="text-[10px] text-slate-400 uppercase font-semibold">Channel Units</div>
                <div className="text-[11px] font-bold mt-0.5 flex flex-wrap gap-1.5">
                  <span className="text-red-300">C:{summary.criticalUnits}</span>
                  <span className="text-sky-300">R:{summary.regularUnits}</span>
                  <span className="text-emerald-300">B:{summary.bulkUnits}</span>
                </div>
              </div>
            </div>

            {/* 6-Pillar End-to-End Logistics Supply Chain Pipeline */}
            {tracked && trackedStage && (
              <div className="bg-[#111827] border border-[#263248] rounded-xl p-3.5 space-y-3 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 font-mono text-[11px] font-bold text-cyan-300">
                        {tracked.shipment_id}
                      </span>
                      <span className="text-xs font-bold text-white">
                        {GOODS_ICON[tracked.goods_category] || '📦'} {tracked.goods_category} ({tracked.quantity} units)
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          CHANNEL_BADGE[tracked.supply_channel] || CHANNEL_BADGE.REGULAR
                        }`}
                      >
                        {tracked.supply_channel}
                      </span>
                      <span className="text-[11px] text-emerald-300 font-semibold">
                        Current Stage: {trackedStage.label} ({Math.round(tracked.simulated_progress_pct || 0)}%)
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-1">
                      From <b className="text-white">{trackedOriginName}</b> → To{' '}
                      <b className="text-white">{trackedDestName}</b> · Vehicle:{' '}
                      <b className="text-sky-300">{tracked.vehicle_assignment}</b> ({tracked.transport_mode}) · Dispatched:{' '}
                      <b>{formatTimeLabel(tracked.created_at)}</b> · ETA: <b>~{tracked.estimated_delivery_hours}h</b>
                    </p>
                  </div>
                  <button
                    onClick={() => setShowGranular11((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#263248] text-[11px] text-slate-300 font-semibold"
                  >
                    {showGranular11 ? 'Hide 11 Sub-Checkpoints' : 'Show 11 Sub-Checkpoints'}
                  </button>
                </div>

                {/* 6 Clear End-to-End Supply Chain Stages */}
                {(() => {
                  const pct = Number(tracked.simulated_progress_pct || 0);
                  const isDeliv = tracked.status === 'Delivered';
                  const isDelayed = tracked.status === 'Delayed';
                  const isRerouted = tracked.status === 'Rerouted';

                  const pillars = [
                    {
                      key: 'WAREHOUSING',
                      title: '1. WAREHOUSING',
                      subtitle: 'Bulk Storage & Stock',
                      detail: `${trackedOriginName} (${depotLookup[tracked.origin_depot_id]?.operational_status || 'Operational'})`,
                      accent: '#65A30D',
                      Icon: Warehouse,
                      done: isDeliv || trackedStage.index > 0 || pct > 0,
                      active: !isDeliv && trackedStage.index === 0,
                    },
                    {
                      key: 'FULFILMENT',
                      title: '2. FULFILMENT',
                      subtitle: 'Pick, Pack & Slice Sort',
                      detail: `${tracked.packing_status || 'Packed'} · Slice ${tracked.assigned_slice_id}`,
                      accent: '#D97706',
                      Icon: Box,
                      done: isDeliv || trackedStage.index > 1 || pct >= 10,
                      active: !isDeliv && trackedStage.index === 1,
                    },
                    {
                      key: 'FREIGHT',
                      title: '3. FREIGHT',
                      subtitle: 'Dispatch & Multimodal',
                      detail: `${tracked.transport_mode.toUpperCase()} · ${tracked.vehicle_assignment}`,
                      accent: '#0284C7',
                      Icon: Truck,
                      done: isDeliv || trackedStage.index > 2 || pct >= 25,
                      active: !isDeliv && trackedStage.index === 2,
                    },
                    {
                      key: 'DISTRIBUTION',
                      title: '4. DISTRIBUTION',
                      subtitle: 'Network & Safe Bypass',
                      detail: isRerouted
                        ? 'Green Safe Bypass Active'
                        : isDelayed
                        ? tracked.delay_reason || 'Corridor Held — Awaiting Bypass'
                        : `Corridor Progress: ${Math.round(pct)}%`,
                      accent: '#7C3AED',
                      Icon: Navigation,
                      done: isDeliv || trackedStage.index > 3 || pct >= 80,
                      active: !isDeliv && trackedStage.index === 3,
                    },
                    {
                      key: 'PARCEL',
                      title: '5. PARCEL SHIPPING',
                      subtitle: 'Last-Mile Delivery',
                      detail: isDeliv
                        ? `Delivered to ${trackedDestName}`
                        : `Target: ${trackedDestName} (ETA ~${tracked.estimated_delivery_hours}h)`,
                      accent: '#2563EB',
                      Icon: PackageCheck,
                      done: isDeliv,
                      active: !isDeliv && trackedStage.index === 4,
                    },
                    {
                      key: 'RETURNS',
                      title: '6. RETURNS MGMT',
                      subtitle: 'Reverse & Crates',
                      detail:
                        tracked.reverse_logistics_status && tracked.reverse_logistics_status !== 'None'
                          ? tracked.reverse_logistics_status
                          : isDeliv
                          ? 'Empty Fleet Returning'
                          : 'Pending Delivery Close',
                      accent: '#0D9488',
                      Icon: RotateCcw,
                      done: tracked.reverse_logistics_status === 'Completed',
                      active: isDeliv && tracked.reverse_logistics_status !== 'Completed',
                    },
                  ];

                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
                      {pillars.map((p, idx) => {
                        const Icon = p.Icon;
                        const statusText =
                          p.active && isDelayed
                            ? 'DELAYED'
                            : p.active && isRerouted
                            ? 'REROUTED'
                            : p.done
                            ? 'COMPLETED'
                            : p.active
                            ? 'IN PROGRESS'
                            : 'QUEUED';
                        return (
                          <div
                            key={p.key}
                            className={`relative rounded-xl p-2.5 border transition ${
                              p.active
                                ? isDelayed
                                  ? 'bg-red-950/35 border-red-400 shadow-[0_0_16px_rgba(239,68,68,0.22)]'
                                  : 'bg-[#17243D] border-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.18)]'
                                : p.done
                                ? 'bg-emerald-950/30 border-emerald-500/45'
                                : 'bg-[#0E1629] border-[#263248] opacity-80'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1.5">
                              <div
                                className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                                style={{ backgroundColor: p.accent }}
                              >
                                <Icon className="w-4 h-4" />
                              </div>
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                                  statusText === 'COMPLETED'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : statusText === 'DELAYED'
                                    ? 'bg-red-500/20 text-red-300'
                                    : statusText === 'REROUTED'
                                    ? 'bg-teal-500/20 text-teal-300'
                                    : statusText === 'IN PROGRESS'
                                    ? 'bg-cyan-500/20 text-cyan-300 animate-pulse'
                                    : 'bg-slate-700/40 text-slate-400'
                                }`}
                              >
                                {statusText}
                              </span>
                            </div>
                            <div className="text-[11px] font-bold text-white">{p.title}</div>
                            <div className="text-[10px] text-slate-400">{p.subtitle}</div>
                            <div className="text-[10px] text-slate-200 mt-1.5 leading-snug">{p.detail}</div>
                            {idx < 5 && (
                              <ArrowRight className="hidden lg:block w-3.5 h-3.5 text-slate-500 absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 bg-[#111827] rounded-full" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}

                {/* Optional 11 Sub-Checkpoints Drawer */}
                {showGranular11 && (
                  <div className="pt-2 border-t border-[#1E293B]">
                    <div className="text-[10px] font-semibold text-slate-400 uppercase mb-1.5 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      11 Granular Checkpoint Verification
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-11 gap-1.5">
                      {[
                        { step: 1, stage: 'Source Warehouse', threshold: 0 },
                        { step: 2, stage: 'Inventory Verify', threshold: 10 },
                        { step: 3, stage: 'Order Prep & Pack', threshold: 20 },
                        { step: 4, stage: 'Vehicle Assigned', threshold: 30 },
                        { step: 5, stage: 'Dispatch Out', threshold: 40 },
                        { step: 6, stage: 'Route Leg 1', threshold: 55 },
                        { step: 7, stage: 'Transfer Hub', threshold: 70 },
                        { step: 8, stage: 'Route Leg 2', threshold: 82 },
                        { step: 9, stage: 'Final Approach', threshold: 92 },
                        { step: 10, stage: 'Dest Arrival', threshold: 98 },
                        { step: 11, stage: 'POD Confirmed', threshold: 100 },
                      ].map((st) => {
                        const done = tracked.status === 'Delivered' || (tracked.simulated_progress_pct || 0) >= st.threshold;
                        return (
                          <div
                            key={st.step}
                            className={`p-1.5 rounded-lg border text-[10px] ${
                              done
                                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                                : 'bg-[#182235] border-[#263248] text-slate-400'
                            }`}
                          >
                            <div className="font-bold">#{st.step}</div>
                            <div className="truncate font-medium">{st.stage}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Consignment Ledger Table */}
            <div className="bg-[#111827] border border-[#263248] rounded-xl overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#1E293B] flex items-center justify-between text-xs">
                <span className="font-bold text-white uppercase tracking-wide">
                  Active &amp; Scheduled Consignments ({shipments.length})
                </span>
                <span className="text-[11px] text-slate-400">
                  Click any row to highlight route on map &amp; open its 6-stage logistics pipeline
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#263248] text-slate-400 bg-[#151F34]">
                      <th className="py-2 px-2.5">Consignment &amp; Goods</th>
                      <th className="py-2 px-2.5">From Depot → To Destination</th>
                      <th className="py-2 px-2.5">Sent Time &amp; ETA</th>
                      <th className="py-2 px-2.5">Delivery Stage &amp; Progress</th>
                      <th className="py-2 px-2.5">Status / Quick Action</th>
                      <th className="py-2 px-2.5">Notes / Returns</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shipments.map((s) => {
                      const originName = depotLookup[s.origin_depot_id]?.name || s.origin_depot_id;
                      const destName = destLookup[s.destination_id]?.name || s.destination_id;
                      const stageInfo = getCurrentPipelineStage(s);
                      const isSel = highlightedShipmentId === s.shipment_id;
                      return (
                        <tr
                          key={s.shipment_id}
                          onClick={() => {
                            setHighlightedShipmentId(s.shipment_id);
                            setInspected({ kind: 'shipment', id: s.shipment_id });
                          }}
                          className={`border-b border-[#1E293B] cursor-pointer transition ${
                            isSel ? 'bg-cyan-950/45' : 'hover:bg-[#182235]'
                          }`}
                        >
                          <td className="py-2.5 px-2.5">
                            <div className="flex items-center gap-1.5 font-semibold text-white">
                              <span>{GOODS_ICON[s.goods_category] || '📦'}</span>
                              <span>
                                {s.goods_category} ({s.quantity}u)
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono text-[10px] text-cyan-300 flex items-center gap-0.5">
                                <MapPin className="w-2.5 h-2.5" /> {s.shipment_id}
                              </span>
                              <span
                                className={`px-1.5 rounded text-[9px] font-bold ${
                                  CHANNEL_BADGE[s.supply_channel] || CHANNEL_BADGE.REGULAR
                                }`}
                              >
                                {s.supply_channel}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="text-slate-100 font-medium">
                              {originName} → <span className="text-white font-semibold">{destName}</span>
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Slice {s.assigned_slice_id} · Mode: {s.transport_mode} · {s.vehicle_assignment}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="text-slate-200 flex items-center gap-1 text-[11px]">
                              <Clock className="w-3 h-3 text-sky-400 shrink-0" />
                              <span>{formatTimeLabel(s.created_at)}</span>
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {s.status === 'Delivered' ? 'Completed' : `ETA ~${s.estimated_delivery_hours}h`}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="text-[11px] font-semibold text-sky-300">{stageInfo.label}</div>
                            <div className="flex items-center gap-2 mt-1">
                              <div className="w-20 h-1.5 bg-[#182235] rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${s.status === 'Delivered' ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                                  style={{ width: `${s.simulated_progress_pct}%` }}
                                />
                              </div>
                              <span className="text-[10px] text-slate-300">{s.simulated_progress_pct}%</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center gap-1.5">
                              <select
                                value={s.status}
                                onChange={(e) => handleStatusChange(s.shipment_id, e.target.value)}
                                className="bg-[#182235] border border-[#263248] rounded px-1.5 py-1 text-[11px] text-white"
                              >
                                {STATUS_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                              {s.status !== 'Delivered' && s.status !== 'Cancelled' && (
                                <button
                                  onClick={() =>
                                    handleStatusChange(
                                      s.shipment_id,
                                      s.status === 'Planned' || s.status === 'Prepared' ? 'Dispatched' : 'Delivered'
                                    )
                                  }
                                  title={
                                    s.status === 'Planned' || s.status === 'Prepared'
                                      ? 'Dispatch Now'
                                      : 'Mark Delivered'
                                  }
                                  className="px-2 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/45 border border-emerald-500/40 text-emerald-200 text-[10px] font-bold whitespace-nowrap"
                                >
                                  {s.status === 'Planned' || s.status === 'Prepared' ? (
                                    'Dispatch'
                                  ) : (
                                    <span className="flex items-center gap-0.5">
                                      <CheckCircle2 className="w-3 h-3" /> Deliver
                                    </span>
                                  )}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-[11px] text-slate-400 max-w-[200px]">
                            {s.delay_reason || s.reverse_logistics_status || 'On Schedule'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
        <InspectorPanel />
      </div>
    </div>
  );
};
