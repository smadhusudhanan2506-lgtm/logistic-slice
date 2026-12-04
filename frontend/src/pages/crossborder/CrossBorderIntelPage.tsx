import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Globe2,
  MapPin,
  RotateCcw,
  ShieldAlert,
  ShieldBan,
} from 'lucide-react';
import { useLogiSliceStore } from '../../store/useLogiSliceStore';
import { api } from '../../api/client';

export const CrossBorderIntelPage: React.FC = () => {
  const {
    crossBorderData,
    selectedStateCode,
    loadCrossBorder,
    setActivePage,
    refreshWorkspace,
    notify,
  } = useLogiSliceStore();
  const [comparison, setComparison] = useState<any>(null);

  useEffect(() => {
    loadCrossBorder();
  }, [loadCrossBorder]);

  useEffect(() => {
    api.crossBorder
      .getCombinedComparison(selectedStateCode)
      .then(setComparison)
      .catch(() => setComparison(null));
  }, [selectedStateCode, crossBorderData?.scenario_mode]);

  if (!crossBorderData) {
    return <div className="p-6 text-sm text-slate-400">Loading Cross-Border Supply Intelligence...</div>;
  }

  const critWarnings = crossBorderData.warnings.filter((w: any) =>
    ['Critical', 'Stockout', 'Warning'].includes(w.risk_status)
  );

  const handleResetAll = async () => {
    await api.crossBorder.resetBlockade();
    await refreshWorkspace();
    notify('Restored all countries and corridors to NORMAL CROSS-BORDER SUPPLY SCENARIO.');
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      {/* Header */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold text-white flex items-center gap-2">
              <Globe2 className="w-5 h-5 text-violet-400" />
              Cross-Border Supply Intelligence
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                crossBorderData.is_normal_mode
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-red-500/20 border-red-500/40 text-red-300'
              }`}
            >
              {crossBorderData.scenario_mode}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Predict the shortage before it happens. Slice the impact. Reposition domestic supply. Prevent the disruption.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            onClick={() => setActivePage('blockade_sim')}
            className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold flex items-center gap-1.5"
          >
            <ShieldBan className="w-3.5 h-3.5" />
            Simulate Country Interruption
          </button>
          <button
            onClick={() => setActivePage('intl_map')}
            className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
          >
            International Map
          </button>
          {!crossBorderData.is_normal_mode && (
            <button
              onClick={handleResetAll}
              className="px-3 py-2 rounded-lg bg-[#182235] border border-[#263248] text-slate-200 flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset All
            </button>
          )}
        </div>
      </div>

      {/* 5 Neighbouring Country Cards (Verified Borders) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {crossBorderData.countries.map((c: any) => {
          const cDeps = crossBorderData.dependencies.filter((d: any) => d.supplier_country === c.name);
          return (
            <div
              key={c.code}
              className={`rounded-xl p-3.5 border transition-all ${
                c.is_blocked
                  ? 'bg-slate-900 border-red-500/60 grayscale-[40%]'
                  : 'bg-[#111827] border-[#263248]'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-bold text-white">{c.name}</span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    c.is_blocked ? 'bg-red-500/20 text-red-300' : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {c.is_blocked ? 'INTERRUPTED' : 'NORMAL'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400">
                Borders NE: <b className="text-slate-200">{c.bordering_states.join(', ')}</b>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Configured Products: <b className="text-blue-300">{cDeps.length}</b>
              </div>
              <button
                onClick={() => setActivePage('blockade_sim')}
                className="mt-3 text-[11px] text-violet-300 hover:underline flex items-center gap-1"
              >
                Configure / Simulate <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Early Warnings & Pre-Emptive Positioning Quick Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase text-white flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Active Early Shortage Warnings ({critWarnings.length})
            </h2>
            <button
              onClick={() => setActivePage('upcoming_shortages')}
              className="text-[11px] text-blue-400 hover:underline"
            >
              View All Forecasts
            </button>
          </div>
          {critWarnings.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-[#263248] rounded-lg">
              No critical shortages forecasted under current cross-border supply scenario.
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {critWarnings.map((w: any) => (
                <div key={w.dependency_id} className="p-3 rounded-lg bg-[#182235] border border-red-500/30 text-xs space-y-1">
                  <div className="flex justify-between font-bold">
                    <span className="text-white">{w.product_name} ({w.receiving_state})</span>
                    <span className="text-red-300">{w.risk_status}</span>
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Coverage: <b>{w.current_stock_coverage_days}d</b> · Shortage Date: <b>{w.expected_shortage_date}</b>
                  </div>
                  <div className="text-[11px] text-emerald-300">{w.recommended_action}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase text-white flex items-center gap-1.5">
              <Boxes className="w-4 h-4 text-emerald-400" />
              Pre-Emptive Stock Positioning Queue ({crossBorderData.preemptive_plans.length})
            </h2>
            <button
              onClick={() => setActivePage('preemptive_positioning')}
              className="text-[11px] text-blue-400 hover:underline"
            >
              Approve / Dispatch Plans
            </button>
          </div>
          {crossBorderData.preemptive_plans.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-[#263248] rounded-lg">
              Simulate a country or corridor supply interruption to generate preventive repositioning plans.
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {crossBorderData.preemptive_plans.slice(0, 5).map((p: any) => (
                <div key={p.plan_code} className="p-3 rounded-lg bg-[#182235] border border-[#263248] text-xs space-y-1">
                  <div className="flex justify-between font-bold text-white">
                    <span>{p.product_name} → {p.receiving_state}</span>
                    <span className="text-blue-300">{p.required_qty} units</span>
                  </div>
                  <div className="text-[11px] text-slate-300">
                    From: {p.recommended_source_depot} ({p.transport_mode}) · ETA {p.expected_arrival_hours}h
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Combined 4-Way Scenario Comparison */}
      {comparison && (
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-violet-400" />
              Combined Scenario Comparison — {comparison.state_name} ({comparison.state_code})
            </h2>
            <span className="text-[11px] text-slate-400">
              NORMAL vs COUNTRY BLOCKADE vs DISASTER vs COMBINED DISRUPTION
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#263248] text-slate-400">
                  <th className="py-2 px-2">Scenario Mode</th>
                  <th className="py-2 px-2">Affected Products</th>
                  <th className="py-2 px-2">Blocked Corridors</th>
                  <th className="py-2 px-2">Affected Slices</th>
                  <th className="py-2 px-2">Projected Shortage</th>
                  <th className="py-2 px-2">Recommended Posture</th>
                </tr>
              </thead>
              <tbody>
                {comparison.scenarios.map((sc: any) => (
                  <tr key={sc.mode} className="border-b border-[#1E293B]">
                    <td className="py-2.5 px-2 font-bold text-white">{sc.mode}</td>
                    <td className="py-2.5 px-2 text-slate-200">{sc.affected_products}</td>
                    <td className="py-2.5 px-2 text-red-300">{sc.blocked_corridors}</td>
                    <td className="py-2.5 px-2 text-orange-300">{sc.affected_slices}</td>
                    <td className="py-2.5 px-2 font-semibold text-amber-300">{sc.projected_shortage_units} u</td>
                    <td className="py-2.5 px-2 text-slate-300">{sc.recommended_posture}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
