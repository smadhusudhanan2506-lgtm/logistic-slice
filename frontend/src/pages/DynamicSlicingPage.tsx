import React, { useState } from 'react';
import { BarChart2, Grid, Hexagon, Layers, PenTool } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { GisMap } from '../components/GisMap';
import { InspectorPanel } from '../components/InspectorPanel';
import { api } from '../api/client';

export const DynamicSlicingPage: React.FC = () => {
  const {
    workspace,
    selectedStateCode,
    refreshWorkspace,
    setInspected,
    setToolMode,
    layers,
    toggleLayer,
    notify,
  } = useLogiSliceStore();

  React.useEffect(() => {
    if (!layers.geographicalSlices) {
      toggleLayer('geographicalSlices');
    }
  }, []);

  const [method, setMethod] = useState<'grid' | 'hexagonal' | 'district'>('grid');
  const [gridKm, setGridKm] = useState(35);
  const [hexRes, setHexRes] = useState(6);
  const [filterStatus, setFilterStatus] = useState('All');
  const [resComparison, setResComparison] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  if (!workspace) {
    return <div className="p-6 text-sm text-slate-400">Loading slicing engine...</div>;
  }

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const resolution = method === 'hexagonal' ? hexRes : method === 'grid' ? gridKm : 1;
      const res = await api.generateSlices(selectedStateCode, method, resolution);
      await refreshWorkspace();
      notify(`Generated ${res.count} ${method} slices for ${workspace.state.name}.`);
    } catch (e: any) {
      notify(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompareResolutions = async () => {
    setLoading(true);
    try {
      const res = await api.compareHexResolutions(selectedStateCode);
      setResComparison(res.comparison || []);
      notify('Hexagonal resolution comparison (H3-Res 5, 6, 7) calculated.');
    } catch (e: any) {
      notify(e.message);
    } finally {
      setLoading(false);
    }
  };

  const filteredSlices = workspace.slices.filter((sl) => {
    if (filterStatus === 'Affected') return sl.affected_percentage > 0;
    if (filterStatus === 'Cut Off') return sl.transport_connectivity !== 'Open';
    return true;
  });

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Slicing Engine Controls */}
      <div className="bg-[#111827] border-b border-[#263248] p-4 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-sm font-bold text-white flex items-center gap-2">
            <Hexagon className="w-4 h-4 text-violet-400" />
            Dynamic Geographical Slicing Engine — {workspace.state.name}
          </h1>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Hierarchy: State → District → Operational Zone → Service Slice → Destination
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1 bg-[#182235] border border-[#263248] rounded-lg p-1">
            {(['grid', 'hexagonal', 'district'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMethod(m)}
                className={`px-2.5 py-1 rounded capitalize font-medium ${
                  method === m ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-[#23324D]'
                }`}
              >
                {m === 'hexagonal' ? 'Hexagonal (H3-Compat)' : `${m} Slicing`}
              </button>
            ))}
          </div>

          {method === 'grid' && (
            <label className="flex items-center gap-2 bg-[#182235] border border-[#263248] rounded-lg px-3 py-1.5">
              <span className="text-slate-400">Cell Size: {gridKm} km</span>
              <input
                type="range"
                min={18}
                max={65}
                value={gridKm}
                onChange={(e) => setGridKm(Number(e.target.value))}
                className="accent-violet-500 w-24"
              />
            </label>
          )}

          {method === 'hexagonal' && (
            <label className="flex items-center gap-2 bg-[#182235] border border-[#263248] rounded-lg px-3 py-1.5">
              <span className="text-slate-400">Hex Resolution: {hexRes}</span>
              <input
                type="range"
                min={5}
                max={8}
                value={hexRes}
                onChange={(e) => setHexRes(Number(e.target.value))}
                className="accent-violet-500 w-20"
              />
            </label>
          )}

          <button
            disabled={loading}
            onClick={handleGenerate}
            className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
          >
            <Grid className="w-3.5 h-3.5" />
            {loading ? 'Slicing...' : 'Generate Slices'}
          </button>

          <button
            disabled={loading}
            onClick={handleCompareResolutions}
            className="px-3 py-1.5 rounded-lg bg-[#182235] hover:bg-[#23324D] border border-[#263248] text-slate-200 flex items-center gap-1.5"
          >
            <BarChart2 className="w-3.5 h-3.5 text-cyan-400" />
            Compare Hex Resolutions
          </button>

          <button
            onClick={() => setToolMode('draw_slice')}
            className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 flex items-center gap-1.5"
          >
            <PenTool className="w-3.5 h-3.5" />
            Draw Custom Slice
          </button>
        </div>
      </div>

      {/* Main Split: Left Map + Bottom Table, Right Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="h-[54%] min-h-[260px]">
            <GisMap compact />
          </div>

          {/* Resolution Comparison & Slice Table */}
          <div className="flex-1 bg-[#0E1629] border-t border-[#263248] p-3 overflow-y-auto space-y-3">
            {resComparison.length > 0 && (
              <div className="bg-[#111827] border border-violet-500/30 rounded-lg p-3">
                <div className="text-xs font-semibold text-violet-300 mb-2">
                  Hexagonal Resolution Sensitivity Comparison
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  {resComparison.map((rc) => (
                    <div key={rc.resolution} className="bg-[#182235] p-2.5 rounded border border-[#263248]">
                      <div className="font-bold text-white">{rc.resolution}</div>
                      <div className="text-slate-300 mt-1">
                        Total: {rc.total_slices} · Affected: <b className="text-orange-300">{rc.affected_slices}</b>
                      </div>
                      <div className="text-[11px] text-slate-400">Avg Area: {rc.avg_area_km2} km²</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-400" />
                Operational Slices ({filteredSlices.length})
              </div>
              <div className="flex gap-1.5 text-[11px]">
                {['All', 'Affected', 'Cut Off'].map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilterStatus(f)}
                    className={`px-2.5 py-1 rounded ${
                      filterStatus === f
                        ? 'bg-blue-600 text-white'
                        : 'bg-[#182235] text-slate-300 hover:bg-[#22304A]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#263248] text-slate-400 text-[11px]">
                    <th className="py-2 px-2">Slice ID</th>
                    <th className="py-2 px-2">District</th>
                    <th className="py-2 px-2">Area</th>
                    <th className="py-2 px-2">Impact</th>
                    <th className="py-2 px-2">Connectivity</th>
                    <th className="py-2 px-2">Crit / Reg / Bulk</th>
                    <th className="py-2 px-2">Nearest Depot</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSlices.map((sl) => (
                    <tr
                      key={sl.slice_id}
                      onClick={() => setInspected({ kind: 'slice', id: sl.slice_id })}
                      className="border-b border-[#1E293B] hover:bg-[#182235] cursor-pointer"
                    >
                      <td className="py-2 px-2 font-mono text-blue-300 font-semibold">{sl.slice_id}</td>
                      <td className="py-2 px-2 text-slate-200">{sl.district_name}</td>
                      <td className="py-2 px-2 text-slate-300">{sl.area_sq_km} km²</td>
                      <td className="py-2 px-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            sl.impact_status === 'Fully Affected'
                              ? 'bg-red-500/20 text-red-300'
                              : sl.impact_status === 'Partially Affected'
                              ? 'bg-orange-500/20 text-orange-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {sl.impact_status} ({sl.affected_percentage}%)
                        </span>
                      </td>
                      <td className="py-2 px-2 text-slate-200">{sl.transport_connectivity}</td>
                      <td className="py-2 px-2 text-slate-300">
                        {sl.critical_demand} / {sl.regular_demand} / {sl.bulk_demand}
                      </td>
                      <td className="py-2 px-2 text-slate-300">{sl.primary_depot_id || 'N/A'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <InspectorPanel />
      </div>
    </div>
  );
};
