import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowUpCircle, ShieldAlert } from 'lucide-react';
import { useLogiSliceStore } from '../../store/useLogiSliceStore';
import { SparkLineChart } from '../../components/Charts';
import { api } from '../../api/client';

export const UpcomingShortagesPage: React.FC = () => {
  const { crossBorderData, loadCrossBorder, refreshWorkspace, notify } = useLogiSliceStore();
  const [filterState, setFilterState] = useState('All');
  const [filterCountry, setFilterCountry] = useState('All');
  const [filterCategory, setFilterCategory] = useState('All');
  const [filterRisk, setFilterRisk] = useState('All');
  const [selectedDepId, setSelectedDepId] = useState<string | null>(null);

  useEffect(() => {
    if (!crossBorderData) loadCrossBorder();
  }, [crossBorderData, loadCrossBorder]);

  const deps = (crossBorderData?.dependencies || []).filter((d: any) => {
    if (filterState !== 'All' && d.receiving_state !== filterState) return false;
    if (filterCountry !== 'All' && d.supplier_country !== filterCountry) return false;
    if (filterCategory !== 'All' && d.product_category !== filterCategory) return false;
    if (filterRisk !== 'All' && d.forecast.risk_status !== filterRisk) return false;
    return true;
  });

  const selectedDep =
    deps.find((d: any) => d.dependency_id === selectedDepId) || deps[0] || null;

  const handleElevate = async (dep: any) => {
    try {
      await api.crossBorder.elevateDependency(dep.dependency_id, !dep.elevated_to_critical);
      await refreshWorkspace();
      notify(
        !dep.elevated_to_critical
          ? `Elevated ${dep.product_name} to CRITICAL supply channel.`
          : `Restored ${dep.product_name} to ${dep.base_channel} channel.`
      );
    } catch (e: any) {
      notify(e.message);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            Early Warning Dashboard — Upcoming Supply Shortages
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Calculates usable stock (excluding reserved stock), incoming batch schedule, and expected shortage dates.
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-2 text-xs">
          <select
            value={filterState}
            onChange={(e) => setFilterState(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="All">All States</option>
            {['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            value={filterCountry}
            onChange={(e) => setFilterCountry(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="All">All Countries</option>
            {['Bangladesh', 'Bhutan', 'China', 'Myanmar', 'Nepal'].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="All">All Categories</option>
            {['Medicine', 'Food', 'Water', 'Fuel', 'Equipment', 'Other Essentials'].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={filterRisk}
            onChange={(e) => setFilterRisk(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="All">All Risk Levels</option>
            {['Normal', 'Watch', 'Warning', 'Critical', 'Stockout'].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Upcoming Shortages Table */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[#263248] text-slate-400">
              <th className="py-2 px-2">Receiving State</th>
              <th className="py-2 px-2">Product</th>
              <th className="py-2 px-2">Supplier</th>
              <th className="py-2 px-2">Usable / Total Stock</th>
              <th className="py-2 px-2">Days Remaining</th>
              <th className="py-2 px-2">Expected Shortage</th>
              <th className="py-2 px-2">Risk</th>
              <th className="py-2 px-2">Channel Priority</th>
            </tr>
          </thead>
          <tbody>
            {deps.map((d: any) => {
              const fc = d.forecast;
              const badgeCls =
                fc.risk_status === 'Stockout' || fc.risk_status === 'Critical'
                  ? 'bg-red-500/20 text-red-300 border-red-500/40'
                  : fc.risk_status === 'Warning'
                  ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                  : fc.risk_status === 'Watch'
                  ? 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
              return (
                <tr
                  key={d.dependency_id}
                  onClick={() => setSelectedDepId(d.dependency_id)}
                  className={`border-b border-[#1E293B] cursor-pointer ${
                    selectedDep?.dependency_id === d.dependency_id ? 'bg-[#182235]' : 'hover:bg-[#182235]/60'
                  }`}
                >
                  <td className="py-2.5 px-2 font-semibold text-white">
                    {d.receiving_state_name} ({d.receiving_state})
                  </td>
                  <td className="py-2.5 px-2 text-slate-200">
                    {d.product_name}
                    {d.is_synthetic && (
                      <span className="ml-1.5 text-[9px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-300">
                        DEMO DATA
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-slate-300">
                    {d.supplier_country} ({d.current_corridor_status})
                  </td>
                  <td className="py-2.5 px-2 text-slate-200">
                    <b>{fc.usable_stock}</b> / {d.current_stock} {d.supply_unit}
                  </td>
                  <td className="py-2.5 px-2 font-bold text-white">{fc.days_remaining} d</td>
                  <td className="py-2.5 px-2 text-slate-300">{fc.expected_shortage_date}</td>
                  <td className="py-2.5 px-2">
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${badgeCls}`}>
                      {fc.risk_status}
                    </span>
                  </td>
                  <td className="py-2.5 px-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => handleElevate(d)}
                      className={`px-2 py-1 rounded text-[10px] font-semibold flex items-center gap-1 ${
                        d.supply_channel === 'CRITICAL'
                          ? 'bg-red-600/25 text-red-300 border border-red-500/40'
                          : 'bg-[#182235] text-blue-300 border border-[#263248] hover:border-red-400'
                      }`}
                    >
                      <ArrowUpCircle className="w-3 h-3" />
                      {d.elevated_to_critical ? 'CRITICAL (Elevated)' : `${d.supply_channel} · Elevate`}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Selected Product Forecast Curve & Warning Card */}
      {selectedDep && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase text-white">
              30-Day Projected Usable Stock Trajectory — {selectedDep.product_name}
            </h2>
            <SparkLineChart
              color={selectedDep.forecast.risk_status === 'Critical' ? '#EF4444' : '#3B82F6'}
              points={selectedDep.forecast.trajectory
                .filter((_: any, i: number) => i % 5 === 0)
                .map((pt: any) => ({
                  label: `D${pt.day}`,
                  value: pt.projected_stock,
                }))}
            />
            <div className="text-[11px] text-slate-400">
              Daily consumption: {selectedDep.forecast.effective_daily_demand} {selectedDep.supply_unit}/day · Reserved stock excluded: {selectedDep.reserved_stock}
            </div>
          </div>

          <div className="bg-[#111827] border border-amber-500/30 rounded-xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
              <ShieldAlert className="w-4 h-4" />
              SUPPLY SHORTAGE FORECAST CARD
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="bg-[#182235] p-2.5 rounded">
                <div className="text-slate-400">Receiving State</div>
                <div className="font-bold text-white">{selectedDep.receiving_state_name}</div>
              </div>
              <div className="bg-[#182235] p-2.5 rounded">
                <div className="text-slate-400">Supplier & Corridor</div>
                <div className="font-bold text-white">{selectedDep.supplier_country} ({selectedDep.current_corridor_status})</div>
              </div>
              <div className="bg-[#182235] p-2.5 rounded">
                <div className="text-slate-400">Current Stock Coverage</div>
                <div className="font-bold text-blue-300">{selectedDep.forecast.days_remaining} days</div>
              </div>
              <div className="bg-[#182235] p-2.5 rounded">
                <div className="text-slate-400">Interruption Window</div>
                <div className="font-bold text-orange-300">{selectedDep.forecast.interruption_window_days} days</div>
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#0E1629] border border-[#263248] text-slate-200">
              {selectedDep.forecast.days_before_replenishment > 0 ? (
                <>
                  <strong className="text-red-300">
                    Forecast Shortage: {selectedDep.forecast.days_before_replenishment} days before replenishment resumes.
                  </strong>{' '}
                  Procure {selectedDep.forecast.required_replenishment_qty} {selectedDep.supply_unit} immediately from{' '}
                  <b>{selectedDep.domestic_alternative_depot}</b> ({selectedDep.alternative_supplier}).
                </>
              ) : (
                <span className="text-emerald-300">
                  Stock coverage currently spans scheduled replenishment window. Monitor corridor status.
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
