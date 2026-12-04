import React, { useEffect, useState } from 'react';
import { Boxes, CheckCircle2, Edit3, Truck, XCircle } from 'lucide-react';
import { useLogiSliceStore } from '../../store/useLogiSliceStore';
import { api } from '../../api/client';

export const PreemptivePositioningPage: React.FC = () => {
  const { crossBorderData, loadCrossBorder, refreshWorkspace, notify } = useLogiSliceStore();
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [modQty, setModQty] = useState(0);
  const [modDepot, setModDepot] = useState('');

  useEffect(() => {
    if (!crossBorderData) loadCrossBorder();
  }, [crossBorderData, loadCrossBorder]);

  const plans = crossBorderData?.preemptive_plans || [];

  const handleAction = async (planCode: string, status: string) => {
    try {
      await api.crossBorder.actOnPreemptivePlan(planCode, {
        status,
        operator_note: `Operator marked ${status}`,
        ...(status === 'Modified' ? { modified_qty: modQty, modified_depot: modDepot } : {}),
      });
      setEditingCode(null);
      await refreshWorkspace();
      notify(`Pre-emptive procurement plan ${planCode} updated to ${status}.`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <Boxes className="w-4 h-4 text-emerald-400" />
            Pre-Emptive Stock Positioning & Preventive Procurement
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Recommends advance stock transfers from domestic warehouses via verified NetworkX corridors before stockout occurs.
          </p>
        </div>
      </div>

      {plans.length === 0 ? (
        <div className="bg-[#111827] border border-dashed border-[#263248] rounded-xl p-8 text-center text-xs text-slate-400">
          No pre-emptive stock repositioning alerts right now. Run a simulated country or corridor blockade in the{' '}
          <strong className="text-slate-200">Corridor Blockade Simulator</strong> to generate preventive procurement plans.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {plans.map((p: any) => (
            <div
              key={p.plan_code}
              className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3 text-xs flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-mono text-violet-300">{p.plan_code} · {p.dependency_id}</div>
                    <h3 className="text-sm font-bold text-white">
                      {p.product_name} → {p.receiving_state}
                    </h3>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      p.status === 'Approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : p.status === 'Rejected'
                        ? 'bg-red-500/20 text-red-300'
                        : p.status === 'Modified'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-blue-500/20 text-blue-300'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="bg-[#182235] p-2 rounded">
                    <span className="text-slate-400 block">Required Transfer Qty</span>
                    <b className="text-white">{p.required_qty} units</b>
                  </div>
                  <div className="bg-[#182235] p-2 rounded">
                    <span className="text-slate-400 block">Alt Depot Available Stock</span>
                    <b className="text-emerald-300">{p.available_alt_stock} units</b>
                  </div>
                  <div className="bg-[#182235] p-2 rounded">
                    <span className="text-slate-400 block">Recommended Source Depot</span>
                    <b className="text-blue-300">{p.recommended_source_depot}</b>
                  </div>
                  <div className="bg-[#182235] p-2 rounded">
                    <span className="text-slate-400 block">Transport Mode & Arrival</span>
                    <b className="text-white">{p.transport_mode} (~{p.expected_arrival_hours} hrs)</b>
                  </div>
                </div>

                <div className="p-2.5 rounded bg-[#0E1629] border border-[#263248] space-y-1 text-[11px]">
                  <div><span className="text-slate-400">Route:</span> <span className="text-slate-200">{p.route_summary}</span></div>
                  <div><span className="text-slate-400">Dispatch Window:</span> <span className="text-amber-300 font-semibold">{p.recommended_dispatch_window}</span></div>
                  <div><span className="text-slate-400">Priority Destinations:</span> <span className="text-slate-200">{(p.priority_destinations || []).join(', ') || 'State Hubs'}</span></div>
                  <div><span className="text-slate-400">Remaining Shortage Risk:</span> <span className="text-white font-semibold">{p.remaining_shortage_risk}</span></div>
                </div>

                {editingCode === p.plan_code && (
                  <div className="p-2.5 rounded bg-[#0E1629] border border-violet-500/40 grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      value={modQty}
                      onChange={(e) => setModQty(Number(e.target.value))}
                      className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white"
                      placeholder="Modified Qty"
                    />
                    <input
                      value={modDepot}
                      onChange={(e) => setModDepot(e.target.value)}
                      className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white"
                      placeholder="Source Depot"
                    />
                    <button
                      onClick={() => handleAction(p.plan_code, 'Modified')}
                      className="col-span-2 py-1 rounded bg-violet-600 text-white font-semibold"
                    >
                      Save Modification
                    </button>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[#263248] flex gap-2">
                <button
                  onClick={() => handleAction(p.plan_code, 'Approved')}
                  className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve Plan
                </button>
                <button
                  onClick={() => {
                    setEditingCode(editingCode === p.plan_code ? null : p.plan_code);
                    setModQty(p.required_qty);
                    setModDepot(p.recommended_source_depot);
                  }}
                  className="flex-1 py-1.5 rounded-lg bg-[#182235] border border-[#263248] text-slate-200 flex items-center justify-center gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Modify
                </button>
                <button
                  onClick={() => handleAction(p.plan_code, 'Rejected')}
                  className="px-3 py-1.5 rounded-lg bg-red-600/20 border border-red-500/40 text-red-300 flex items-center justify-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" /> Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
