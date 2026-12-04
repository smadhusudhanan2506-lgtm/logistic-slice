import React, { useEffect, useState } from 'react';
import { Network, Route, Scissors } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { InspectorPanel } from '../components/InspectorPanel';
import { api } from '../api/client';

export const TransportationPage: React.FC = () => {
  const {
    workspace,
    selectedStateCode,
    setInspected,
    routeSegmentationMode,
    setRouteSegmentationMode,
    setActivePage,
    notify,
  } = useLogiSliceStore();

  const [selectedDest, setSelectedDest] = useState('');
  const [urgency, setUrgency] = useState('Critical');
  const [mmResult, setMmResult] = useState<any>(null);
  const [modeFilter, setModeFilter] = useState('all');

  useEffect(() => {
    if (workspace?.destinations?.length) {
      setSelectedDest(workspace.destinations[0].destination_id);
    }
  }, [workspace?.state?.code]);

  useEffect(() => {
    if (selectedDest) {
      api
        .getMultimodalRoutes(selectedStateCode, selectedDest, urgency)
        .then(setMmResult)
        .catch(() => setMmResult(null));
    }
  }, [selectedStateCode, selectedDest, urgency, workspace?.latest_simulation?.run_code]);

  if (!workspace) {
    return <div className="p-6 text-sm text-slate-400">Loading transport network...</div>;
  }

  const segments = workspace.segments.filter(
    (sg) => modeFilter === 'all' || sg.transport_mode === modeFilter
  );

  return (
    <div className="flex h-full overflow-hidden">
      <div className="flex-1 p-4 lg:p-6 space-y-5 overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-[#263248] rounded-xl p-4">
          <div>
            <h1 className="text-base font-bold text-white flex items-center gap-2">
              <Network className="w-4 h-4 text-emerald-400" />
              Transportation Network Slicing & Multi-Modal Optimisation — {workspace.state.name}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Roads, bridges, railways, waterways, and verified air/heli corridors sliced between junctions.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              onClick={() => {
                setRouteSegmentationMode(!routeSegmentationMode);
                notify(`Route-segmentation mode ${!routeSegmentationMode ? 'enabled' : 'disabled'} on GIS map.`);
              }}
              className={`px-3 py-1.5 rounded-lg border font-medium flex items-center gap-1.5 ${
                routeSegmentationMode
                  ? 'bg-violet-600 border-violet-500 text-white'
                  : 'bg-[#182235] border-[#263248] text-slate-200'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              Route-Segmentation Mode: {routeSegmentationMode ? 'ON' : 'OFF'}
            </button>
            <button
              onClick={() => setActivePage('live_map')}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
            >
              Inspect on Map
            </button>
          </div>
        </div>

        {/* Multi-Modal Route Comparison Panel */}
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Route className="w-4 h-4 text-blue-400" />
              Multi-Modal Transport Comparison (NetworkX)
            </h2>
            <div className="flex items-center gap-2 text-xs">
              <select
                value={selectedDest}
                onChange={(e) => setSelectedDest(e.target.value)}
                className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
              >
                {workspace.destinations.map((d) => (
                  <option key={d.destination_id} value={d.destination_id}>
                    {d.name} ({d.connectivity_status})
                  </option>
                ))}
              </select>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value)}
                className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
              >
                <option value="Critical">Urgency: Critical</option>
                <option value="High">Urgency: High</option>
                <option value="Standard">Urgency: Standard</option>
              </select>
            </div>
          </div>

          {mmResult && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {mmResult.options?.map((opt: any, i: number) => (
                <div
                  key={i}
                  className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                    i === 0 ? 'bg-emerald-500/10 border-emerald-500/40' : 'bg-[#182235] border-[#263248]'
                  }`}
                >
                  <div className="flex justify-between font-bold text-white">
                    <span>{opt.option_label}</span>
                    {i === 0 && <span className="text-[10px] text-emerald-300">Best Option</span>}
                  </div>
                  <div className="text-blue-300 font-medium">Origin: {opt.depot_name}</div>
                  <div className="text-slate-300">
                    Distance: <b>{opt.distance_km} km</b> · Time: <b>{opt.estimated_time_min} min</b> · Payload:{' '}
                    {opt.max_payload_tons}t
                  </div>
                  <div className="text-[11px] text-slate-400">Path: {opt.node_sequence.join(' → ')}</div>
                  <div className="text-[10px] text-slate-400 italic">{opt.safety_note}</div>
                </div>
              ))}
              {(!mmResult.options || mmResult.options.length === 0) && (
                <div className="col-span-full text-xs text-red-300 py-3">
                  No verified multi-modal route open under current disaster constraints.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Transport Segments Table */}
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase text-white">
              Network Segments ({segments.length}) — Click row to inspect or override status
            </h2>
            <div className="flex gap-1.5 text-[11px]">
              {['all', 'road', 'rail', 'water', 'air', 'helicopter'].map((m) => (
                <button
                  key={m}
                  onClick={() => setModeFilter(m)}
                  className={`px-2.5 py-1 rounded capitalize ${
                    modeFilter === m ? 'bg-blue-600 text-white' : 'bg-[#182235] text-slate-300'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#263248] text-slate-400">
                  <th className="py-2 px-2">Segment ID</th>
                  <th className="py-2 px-2">Corridor</th>
                  <th className="py-2 px-2">Type / Mode</th>
                  <th className="py-2 px-2">Length / ETA</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 px-2">Risk</th>
                  <th className="py-2 px-2">Reason</th>
                </tr>
              </thead>
              <tbody>
                {segments.map((sg) => (
                  <tr
                    key={sg.segment_id}
                    onClick={() => setInspected({ kind: 'segment', id: sg.segment_id })}
                    className="border-b border-[#1E293B] hover:bg-[#182235] cursor-pointer"
                  >
                    <td className="py-2 px-2 font-mono text-blue-300">{sg.segment_id}</td>
                    <td className="py-2 px-2 text-white font-medium">{sg.name}</td>
                    <td className="py-2 px-2 text-slate-300">
                      {sg.road_type} ({sg.transport_mode})
                    </td>
                    <td className="py-2 px-2 text-slate-200">
                      {sg.length_km} km · {sg.estimated_travel_time_min}m
                    </td>
                    <td className="py-2 px-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          sg.current_status === 'Blocked'
                            ? 'bg-red-500/20 text-red-300'
                            : sg.current_status === 'Open'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-orange-500/20 text-orange-300'
                        }`}
                      >
                        {sg.current_status}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-slate-300">{sg.risk_level}</td>
                    <td className="py-2 px-2 text-slate-400 truncate max-w-[220px]">{sg.status_reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <InspectorPanel />
    </div>
  );
};
