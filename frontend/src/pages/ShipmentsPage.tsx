import React, { useState } from 'react';
import { CheckCircle2, FastForward, MapPin, Plus, Truck } from 'lucide-react';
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

  if (!workspace) {
    return <div className="p-6 text-sm text-slate-400">Loading shipments...</div>;
  }

  const shipments = workspace.shipments.filter(
    (s) => statusFilter === 'All' || s.status === statusFilter
  );

  const handleAdvance = async () => {
    try {
      const res = await api.advanceShipments(selectedStateCode);
      await refreshWorkspace();
      notify(`Advanced simulated movement for ${res.advanced_count} active shipment(s).`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleStatusChange = async (shipmentId: string, status: string) => {
    try {
      await api.updateShipmentStatus(shipmentId, status);
      await refreshWorkspace();
      notify(`Shipment ${shipmentId} updated to ${status}.`);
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
      await refreshWorkspace();
      notify(`Created planned shipment ${res.shipment_id}.`);
    } catch (err: any) {
      notify(err.message);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="bg-[#111827] border-b border-[#263248] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-sm font-bold text-white flex items-center gap-2">
            <Truck className="w-4 h-4 text-cyan-400" />
            Shipment Tracking — {workspace.state.name}
          </h1>
          <p className="text-[11px] text-amber-300">
            Simulated vehicle movement along calculated corridors (not real-time GPS). Click a shipment to highlight its route.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="All">All Statuses</option>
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
            Step Simulated Movement (+20%)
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
            Create Plan
          </button>
        </form>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0">
          <div className="h-[48%] min-h-[240px]">
            <GisMap compact />
          </div>
          <div className="flex-1 overflow-y-auto bg-[#0E1629] border-t border-[#263248] p-3">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#263248] text-slate-400">
                  <th className="py-2 px-2">Shipment ID</th>
                  <th className="py-2 px-2">Origin → Destination</th>
                  <th className="py-2 px-2">Slice</th>
                  <th className="py-2 px-2">Channel / Goods</th>
                  <th className="py-2 px-2">Mode</th>
                  <th className="py-2 px-2">Sim Progress</th>
                  <th className="py-2 px-2">Status Control</th>
                  <th className="py-2 px-2">Delay / Reverse</th>
                </tr>
              </thead>
              <tbody>
                {shipments.map((s) => (
                  <tr
                    key={s.shipment_id}
                    onClick={() => {
                      setHighlightedShipmentId(s.shipment_id);
                      setInspected({ kind: 'shipment', id: s.shipment_id });
                    }}
                    className={`border-b border-[#1E293B] cursor-pointer ${
                      highlightedShipmentId === s.shipment_id ? 'bg-cyan-950/40' : 'hover:bg-[#182235]'
                    }`}
                  >
                    <td className="py-2 px-2 font-mono text-cyan-300 font-semibold flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {s.shipment_id}
                    </td>
                    <td className="py-2 px-2 text-white">
                      {s.origin_depot_id} → {s.destination_id}
                    </td>
                    <td className="py-2 px-2 font-mono text-blue-300">{s.assigned_slice_id}</td>
                    <td className="py-2 px-2 text-slate-200">
                      {s.supply_channel} · {s.goods_category} ({s.quantity})
                    </td>
                    <td className="py-2 px-2 text-slate-300">{s.transport_mode}</td>
                    <td className="py-2 px-2">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1.5 bg-[#182235] rounded-full overflow-hidden">
                          <div className="h-full bg-cyan-400" style={{ width: `${s.simulated_progress_pct}%` }} />
                        </div>
                        <span className="text-[11px] text-slate-300">{s.simulated_progress_pct}%</span>
                      </div>
                    </td>
                    <td className="py-2 px-2" onClick={(e) => e.stopPropagation()}>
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
                    </td>
                    <td className="py-2 px-2 text-[11px] text-slate-400">
                      {s.delay_reason || s.reverse_logistics_status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* 11-Stage End-to-End Tracking Pipeline for Active/Highlighted Shipment */}
            {(() => {
              const tracked =
                shipments.find((x) => x.shipment_id === highlightedShipmentId) || shipments[0];
              if (!tracked) return null;
              const pct = tracked.simulated_progress_pct || 0;
              const steps11 = [
                { step: 1, stage: 'Source Warehouse', threshold: 0 },
                { step: 2, stage: 'Inventory Verification', threshold: 10 },
                { step: 3, stage: 'Shipment Preparation', threshold: 20 },
                { step: 4, stage: 'Vehicle Assignment', threshold: 30 },
                { step: 5, stage: 'Dispatch', threshold: 40 },
                { step: 6, stage: 'Route Segment 1', threshold: 55 },
                { step: 7, stage: 'Transfer Hub', threshold: 70 },
                { step: 8, stage: 'Route Segment 2', threshold: 82 },
                { step: 9, stage: 'Final Route Segment', threshold: 92 },
                { step: 10, stage: 'Affected Destination', threshold: 98 },
                { step: 11, stage: 'Delivery Confirmation', threshold: 100 },
              ];
              return (
                <div className="mt-4 bg-[#111827] border border-[#263248] rounded-xl p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-white flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                      11-Stage End-to-End Tracking: <span className="font-mono text-cyan-300">{tracked.shipment_id}</span>
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {tracked.origin_depot_id} → {tracked.destination_id} · Vehicle: <b className="text-slate-200">{tracked.vehicle_assignment}</b> · Mode: <b className="text-sky-300">{tracked.transport_mode}</b>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-11 gap-1.5">
                    {steps11.map((st) => {
                      const done = tracked.status === 'Delivered' || pct >= st.threshold;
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
              );
            })()}
          </div>
        </div>
        <InspectorPanel />
      </div>
    </div>
  );
};
