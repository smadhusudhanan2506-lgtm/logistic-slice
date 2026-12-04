import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Layers, Package, RefreshCw, RotateCcw, Truck } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';
import { StateIntelligencePanel } from '../components/StateIntelligencePanel';

export const SupplyChainPage: React.FC = () => {
  const { workspace, selectedStateCode, refreshWorkspace, notify } = useLogiSliceStore();
  const [stages, setStages] = useState<any>(null);
  const [activeStage, setActiveStage] = useState<'PLAN' | 'SOURCE' | 'PREPARE' | 'DELIVER' | 'RETURN'>('PLAN');
  const [busy, setBusy] = useState(false);

  const loadStages = async () => {
    try {
      const res = await api.getSupplyChainStages(selectedStateCode);
      setStages(res);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadStages();
  }, [selectedStateCode, workspace?.latest_simulation?.run_code]);

  if (!workspace) {
    return <div className="p-6 text-sm text-slate-400">Loading supply chain...</div>;
  }

  const handleRecalculate = async () => {
    setBusy(true);
    try {
      await api.recalculateSupplyChain(selectedStateCode);
      await refreshWorkspace();
      await loadStages();
      notify('Supply-chain allocation (CRITICAL / REGULAR / BULK) recalculated via SciPy solver.');
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-[#263248] rounded-xl p-4">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-blue-400" />
            Integrated Supply Chain Management — {workspace.state.name}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            PLAN → SOURCE → MAKE / PREPARE → DELIVER → RETURN connected to geographical slices & transport network.
          </p>
        </div>
        <button
          disabled={busy}
          onClick={handleRecalculate}
          className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          Recalculate Allocation (SciPy Optimiser)
        </button>
      </div>

      {/* Three Dynamic Supply Channels Table */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-violet-400" />
              Three Dynamic Supply Channels (Virtual Logistics Allocation)
            </h2>
            <p className="text-[11px] text-slate-400">
              Calculated dynamically from urgency, stock, route accessibility, and deadlines — never fixed percentages.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#263248] text-slate-400">
                <th className="py-2 px-3">Channel</th>
                <th className="py-2 px-3">Scope</th>
                <th className="py-2 px-3">Required</th>
                <th className="py-2 px-3">Available</th>
                <th className="py-2 px-3">Allocated</th>
                <th className="py-2 px-3">Shortage</th>
                <th className="py-2 px-3">Fulfilment</th>
              </tr>
            </thead>
            <tbody>
              {workspace.channels.map((ch) => {
                const pct = ch.required > 0 ? Math.round((ch.allocated / ch.required) * 100) : 100;
                const desc =
                  ch.channel === 'CRITICAL'
                    ? 'Emergency medicines, first-aid, life-saving gear'
                    : ch.channel === 'REGULAR'
                    ? 'Daily ration packets, hygiene kits, routine meds'
                    : 'Food grains, drinking water, fuel, heavy equipment';
                return (
                  <tr key={ch.channel} className="border-b border-[#1E293B]">
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                          ch.channel === 'CRITICAL'
                            ? 'bg-red-500/20 text-red-300'
                            : ch.channel === 'REGULAR'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {ch.channel}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{desc}</td>
                    <td className="py-2.5 px-3 font-semibold text-white">{ch.required}</td>
                    <td className="py-2.5 px-3 text-slate-200">{ch.available}</td>
                    <td className="py-2.5 px-3 text-emerald-300 font-semibold">{ch.allocated}</td>
                    <td className="py-2.5 px-3 text-amber-300 font-semibold">{ch.shortage}</td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-2 bg-[#182235] rounded-full overflow-hidden">
                          <div
                            className={`h-full ${pct >= 90 ? 'bg-emerald-500' : pct >= 60 ? 'bg-amber-400' : 'bg-red-500'}`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                        <span className="text-slate-200 font-medium">{pct}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stage Stepper */}
      <div className="flex flex-wrap items-center gap-2">
        {(['PLAN', 'SOURCE', 'PREPARE', 'DELIVER', 'RETURN'] as const).map((st, idx) => (
          <React.Fragment key={st}>
            <button
              onClick={() => setActiveStage(st)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                activeStage === st
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-[#111827] border-[#263248] text-slate-300 hover:bg-[#182235]'
              }`}
            >
              {idx + 1}. {st === 'PREPARE' ? 'MAKE / PREPARE' : st}
            </button>
            {idx < 4 && <ArrowRight className="w-4 h-4 text-slate-500 hidden sm:block" />}
          </React.Fragment>
        ))}
      </div>

      {/* Stage Content */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
        {activeStage === 'PLAN' && (
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-white uppercase">
              A. PLAN — Slice-Level Demand Forecast & Allocation Plan ({workspace.allocations.length} allocations)
            </h3>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#263248] text-slate-400">
                    <th className="py-2 px-2">Slice</th>
                    <th className="py-2 px-2">Destination</th>
                    <th className="py-2 px-2">Depot</th>
                    <th className="py-2 px-2">Channel / Cat</th>
                    <th className="py-2 px-2">Req / Alloc</th>
                    <th className="py-2 px-2">Shortage</th>
                    <th className="py-2 px-2">Mode & Rationale</th>
                  </tr>
                </thead>
                <tbody>
                  {workspace.allocations.map((a, i) => (
                    <tr key={i} className="border-b border-[#1E293B]">
                      <td className="py-2 px-2 font-mono text-blue-300">{a.slice_id}</td>
                      <td className="py-2 px-2 text-slate-200">{a.destination_id}</td>
                      <td className="py-2 px-2 text-emerald-300">{a.depot_id}</td>
                      <td className="py-2 px-2 text-slate-300">
                        {a.channel} ({a.category})
                      </td>
                      <td className="py-2 px-2 text-white">
                        {a.required_qty} / <b>{a.allocated_qty}</b>
                      </td>
                      <td className="py-2 px-2 text-amber-300">{a.shortage_qty}</td>
                      <td className="py-2 px-2 text-slate-400">{a.rationale}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeStage === 'SOURCE' && stages && (
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-white uppercase">
              B. SOURCE — Regional Warehouses, Depots, Railheads & Airports
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {stages.source.map((d: any) => (
                <div key={d.depot_id} className="p-3 rounded-lg bg-[#182235] border border-[#263248] text-xs space-y-1">
                  <div className="flex justify-between font-bold text-white">
                    <span>{d.name}</span>
                    <span className={d.operational_status === 'Operational' ? 'text-emerald-400' : 'text-red-400'}>
                      {d.operational_status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">{d.depot_id} · {d.facility_type}</div>
                  <div className="text-slate-200">
                    Available: <b>{d.available_stock}</b> / {d.storage_capacity} units
                  </div>
                  <div className="text-[11px] text-slate-400">Categories: {d.goods_categories.join(', ')}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeStage === 'PREPARE' && stages && (
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-white uppercase">
              C. MAKE / PREPARE — Packing, Dispatch Readiness & Vehicle Assignment
            </h3>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#263248] text-slate-400">
                  <th className="py-2 px-2">Shipment</th>
                  <th className="py-2 px-2">Goods & Qty</th>
                  <th className="py-2 px-2">Channel</th>
                  <th className="py-2 px-2">Packing</th>
                  <th className="py-2 px-2">Readiness</th>
                  <th className="py-2 px-2">Assigned Vehicle</th>
                </tr>
              </thead>
              <tbody>
                {stages.prepare.map((p: any) => (
                  <tr key={p.shipment_id} className="border-b border-[#1E293B]">
                    <td className="py-2 px-2 font-mono text-cyan-300">{p.shipment_id}</td>
                    <td className="py-2 px-2 text-white">
                      {p.goods_category} ({p.quantity})
                    </td>
                    <td className="py-2 px-2 text-slate-300">{p.supply_channel}</td>
                    <td className="py-2 px-2 text-emerald-300">{p.packing_status}</td>
                    <td className="py-2 px-2 text-slate-200">{p.dispatch_readiness}</td>
                    <td className="py-2 px-2 text-slate-300">{p.vehicle_assignment}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeStage === 'DELIVER' && stages && (
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-white uppercase">
              D. DELIVER — Active Route, Transport Mode & Rerouting Status
            </h3>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#263248] text-slate-400">
                  <th className="py-2 px-2">Shipment</th>
                  <th className="py-2 px-2">Origin → Dest</th>
                  <th className="py-2 px-2">Mode</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 px-2">ETA</th>
                  <th className="py-2 px-2">Notes</th>
                </tr>
              </thead>
              <tbody>
                {stages.deliver.map((d: any) => (
                  <tr key={d.shipment_id} className="border-b border-[#1E293B]">
                    <td className="py-2 px-2 font-mono text-cyan-300">{d.shipment_id}</td>
                    <td className="py-2 px-2 text-white">
                      {d.origin_depot_id} → {d.destination_id}
                    </td>
                    <td className="py-2 px-2 text-slate-300">{d.transport_mode}</td>
                    <td className="py-2 px-2">
                      <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300">{d.status}</span>
                    </td>
                    <td className="py-2 px-2 text-slate-200">{d.estimated_delivery_hours} hrs</td>
                    <td className="py-2 px-2 text-amber-300">{d.delay_reason || 'On schedule'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeStage === 'RETURN' && stages && (
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-white uppercase flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-violet-400" />
              E. RETURN — Reverse Logistics, Reusable Containers & Empty Fleet
            </h3>
            {stages.return.length === 0 ? (
              <div className="text-xs text-slate-400 py-4">
                No reverse logistics assets currently in return cycle. Mark shipments as In transit or Delivered in Shipment Tracking.
              </div>
            ) : (
              <div className="space-y-2">
                {stages.return.map((r: any) => (
                  <div key={r.shipment_id} className="p-3 rounded-lg bg-[#182235] border border-[#263248] flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono text-cyan-300 font-semibold">{r.shipment_id}</span>
                      <span className="text-slate-300 ml-2">
                        {r.destination_id} → {r.origin_depot_id} ({r.vehicle_assignment})
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-violet-500/20 text-violet-300 font-medium">
                      {r.reverse_logistics_status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Integrated Damage Assessment, Dynamic Product Quantities, Emergency Assistance & Preparation Plan */}
      <StateIntelligencePanel stateCode={selectedStateCode} />
    </div>
  );
};
