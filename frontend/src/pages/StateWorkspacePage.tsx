import React, { useEffect, useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp, FileText, Flame, Grid, Layers, RefreshCw, RotateCcw, Truck, X } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { GisMap } from '../components/GisMap';
import { InspectorPanel } from '../components/InspectorPanel';
import { SimpleBarChart } from '../components/Charts';
import { StateIntelligencePanel } from '../components/StateIntelligencePanel';
import { api } from '../api/client';

export const StateWorkspacePage: React.FC = () => {
  const {
    workspace,
    selectedStateCode,
    selectState,
    refreshWorkspace,
    setActivePage,
    notify,
  } = useLogiSliceStore();

  const [slicingMethod, setSlicingMethod] = useState<'grid' | 'hexagonal' | 'district'>('grid');
  const [quickHazard, setQuickHazard] = useState('Flood');
  const [busy, setBusy] = useState(false);
  const [showIntelDrawer, setShowIntelDrawer] = useState(false);

  useEffect(() => {
    if (!workspace || workspace.state.code !== selectedStateCode) {
      selectState(selectedStateCode);
    }
  }, [selectedStateCode]);

  useEffect(() => {
    if (workspace?.state?.default_scenario_type) {
      setQuickHazard(workspace.state.default_scenario_type);
    }
  }, [workspace?.state?.code]);

  if (!workspace) {
    return <div className="p-6 text-sm text-slate-400">Loading state workspace...</div>;
  }

  const handleQuickSlice = async (method: 'grid' | 'hexagonal' | 'district') => {
    setBusy(true);
    setSlicingMethod(method);
    try {
      const res = method === 'hexagonal' ? 6 : method === 'grid' ? 35 : 1;
      await api.generateSlices(selectedStateCode, method, res);
      await refreshWorkspace();
      notify(`Generated ${method} slices for ${workspace.state.name}.`);
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickSimulate = async () => {
    setBusy(true);
    try {
      const firstDist = workspace.districts[Math.min(4, workspace.districts.length - 1)];
      const res = await api.simulateDisaster(selectedStateCode, {
        disaster_type: quickHazard,
        intensity: 4.0,
        radius_km: selectedStateCode === 'SK' ? 18 : 34,
        center_lat: firstDist?.center_lat ?? workspace.state.center_lat,
        center_lng: firstDist?.center_lng ?? workspace.state.center_lng,
        scenario_name: `${workspace.state.name} ${quickHazard} Scenario`,
      });
      await refreshWorkspace();
      notify(
        `Simulated ${quickHazard} in ${workspace.state.name}: ${res.affected_slices_count} slices affected, ${res.blocked_segments_count} segments blocked.`
      );
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await api.resetSimulation(selectedStateCode);
      await refreshWorkspace();
      notify(`Reset ${workspace.state.name} simulation to clean baseline.`);
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRecalculateSupply = async () => {
    setBusy(true);
    try {
      await api.supplySlicing.recalculate(selectedStateCode);
      await refreshWorkspace();
      notify(`Recalculated state & slice-level Critical, Regular & Bulk supply for ${workspace.state.name}.`);
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  const affectedSlices = workspace.slices.filter((s) => s.affected_percentage > 0).length;
  const blockedSegs = workspace.segments.filter((s) => s.current_status === 'Blocked').length;
  const ss = workspace.slice_supply?.channels || {};
  const crit = ss.CRITICAL || { required_slices: 0, shortage_slices: 0, sufficient_slices: 0, total_demand: 0, total_available: 0, total_allocated: 0, total_shortage: 0, active_deliveries: 0 };
  const reg = ss.REGULAR || { required_slices: 0, shortage_slices: 0, sufficient_slices: 0, total_demand: 0, total_available: 0, total_allocated: 0, total_shortage: 0, active_deliveries: 0 };
  const blk = ss.BULK || { required_slices: 0, shortage_slices: 0, sufficient_slices: 0, total_demand: 0, total_available: 0, total_allocated: 0, total_shortage: 0, active_deliveries: 0 };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Compact Workspace Action Bar */}
      <div className="bg-[#111827] border-b border-[#263248] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-white">{workspace.state.name} Operations</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  workspace.state.operational_status === 'Critical'
                    ? 'bg-red-500/20 text-red-300'
                    : workspace.state.operational_status === 'High Risk'
                    ? 'bg-orange-500/20 text-orange-300'
                    : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {workspace.state.operational_status}
              </span>
            </div>
            <div className="text-xs text-slate-400">
              {workspace.slices.length} slices ({affectedSlices} affected) · {workspace.segments.length} segments ({blockedSegs} blocked) · {crit.active_deliveries} active deliveries
            </div>
          </div>

          <div className="h-6 w-px bg-[#263248] hidden md:block" />

          {/* Quick Slicing Switch */}
          <div className="flex items-center gap-1 bg-[#182235] border border-[#263248] rounded-lg p-1 text-xs">
            <Grid className="w-3.5 h-3.5 text-violet-400 ml-1.5 mr-1" />
            {(['grid', 'hexagonal', 'district'] as const).map((m) => (
              <button
                key={m}
                disabled={busy}
                onClick={() => handleQuickSlice(m)}
                className={`px-2.5 py-1 rounded capitalize ${
                  slicingMethod === m
                    ? 'bg-violet-600 text-white font-semibold'
                    : 'text-slate-300 hover:bg-[#22304A]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Quick Disaster Trigger + Reset + Supply Overview Toggle */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={quickHazard}
            onChange={(e) => setQuickHazard(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-xs text-white"
          >
            {workspace.state.primary_hazards.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
          <button
            disabled={busy}
            onClick={handleQuickSimulate}
            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
          >
            <Flame className="w-3.5 h-3.5" />
            Simulate {quickHazard}
          </button>
          <button
            disabled={busy}
            onClick={handleReset}
            className="px-2.5 py-1.5 rounded-lg bg-[#182235] hover:bg-[#22304A] border border-[#263248] text-slate-200 flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            onClick={() => setActivePage('simulator')}
            className="px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 font-medium"
          >
            Full Simulator &amp; Compare
          </button>
          <button
            onClick={() => setShowIntelDrawer(true)}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 font-semibold flex items-center gap-1"
          >
            <FileText className="w-3.5 h-3.5" />
            Damage, Allocation &amp; Trade
          </button>
        </div>
      </div>

      {/* Central Map + Side Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 min-w-0 h-full">
          <GisMap />
        </div>
        <InspectorPanel />
      </div>

      {/* Bottom Dynamic Channels Strip */}
      <div className="bg-[#0E1629] border-t border-[#263248] px-4 py-2 flex flex-wrap items-center justify-between gap-4 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-blue-400" />
            Supply Summary:
          </span>
          {workspace.channels.map((c) => {
            const cls =
              c.channel === 'CRITICAL'
                ? 'bg-red-500/15 border-red-500/40 text-red-200'
                : c.channel === 'REGULAR'
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200';
            return (
              <span
                key={c.channel}
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${cls}`}
              >
                {c.channel}: <b>{c.allocated}/{c.required}</b>
                {c.shortage > 0 ? <span className="ml-1 text-red-300">(Gap {c.shortage})</span> : null}
              </span>
            );
          })}
        </div>
        <button
          onClick={() => setActivePage('supply_chain')}
          className="text-xs text-blue-400 hover:underline flex items-center gap-1 font-medium"
        >
          <Truck className="w-3.5 h-3.5" />
          View Full Supply Chain
        </button>
      </div>

      {/* State Intelligence Slide-Over Modal (Damage Assessment, Allocation Delta, Trade, Prep Plan) */}
      {showIntelDrawer && (
        <div className="fixed inset-0 z-[950] bg-black/70 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-5xl bg-[#0B1120] border-l border-[#263248] h-full flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3 border-b border-[#263248] flex items-center justify-between bg-[#0E1629]">
              <div className="text-sm font-bold text-white">
                {workspace.state.name} ({workspace.state.code}) — Predictive Damage, Dynamic Allocation, Trade &amp; Prep Plan
              </div>
              <button onClick={() => setShowIntelDrawer(false)} className="text-slate-400 hover:text-white p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <StateIntelligencePanel stateCode={selectedStateCode} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
