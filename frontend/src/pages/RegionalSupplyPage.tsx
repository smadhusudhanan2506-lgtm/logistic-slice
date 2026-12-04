import React, { useEffect, useState } from 'react';
import { MapContainer, Polygon, TileLayer, Tooltip } from 'react-leaflet';
import { ArrowRight, BarChart3, Layers } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';

export const RegionalSupplyPage: React.FC = () => {
  const { selectState, setSupplyMapMode } = useLogiSliceStore();
  const [rows, setRows] = useState<any[]>([]);
  const [mapChannel, setMapChannel] = useState<'combined' | 'critical' | 'regular' | 'bulk'>('combined');
  const [filterState, setFilterState] = useState('All');
  const [filterRisk, setFilterRisk] = useState('All');

  useEffect(() => {
    api.supplySlicing
      .getRegional()
      .then((res) => setRows(res.states || []))
      .catch(() => setRows([]));
  }, []);

  const filtered = rows.filter((r) => {
    if (filterState !== 'All' && r.state_code !== filterState) return false;
    if (filterRisk === 'Shortage' && r.shortage_alerts === 0) return false;
    if (filterRisk === 'Normal' && r.shortage_alerts > 0) return false;
    return true;
  });

  const getStateColor = (st: any) => {
    if (mapChannel === 'combined') {
      return st.shortage_alerts > 0 ? '#EF4444' : st.affected_slices > 0 ? '#F97316' : '#10B981';
    }
    const ch = st[mapChannel];
    if (!ch) return '#64748B';
    return ch.status === 'Shortage' ? '#EF4444' : ch.status === 'Watch' ? '#F97316' : '#10B981';
  };

  const openStateChannel = async (stateCode: string) => {
    setSupplyMapMode(mapChannel === 'combined' ? 'combined' : mapChannel);
    await selectState(stateCode, 'state_ops');
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-violet-400" />
            Regional Supply Distribution — Critical, Regular &amp; Bulk Across 8 States
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Click any state row or map polygon to open its detailed slice-level supply workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={filterState}
            onChange={(e) => setFilterState(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="All">All 8 States</option>
            {rows.map((r) => (
              <option key={r.state_code} value={r.state_code}>{r.state_name}</option>
            ))}
          </select>
          <select
            value={filterRisk}
            onChange={(e) => setFilterRisk(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="All">All Risk States</option>
            <option value="Shortage">With Shortage Alerts</option>
            <option value="Normal">Sufficient Only</option>
          </select>
        </div>
      </div>

      {/* Regional Supply Map + Summary Table */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="bg-[#111827] border border-[#263248] rounded-xl overflow-hidden flex flex-col min-h-[380px]">
          <div className="px-3.5 py-2.5 border-b border-[#263248] flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-blue-400" />
              NE Supply Map
            </span>
            <div className="flex gap-1 text-xs">
              {(['combined', 'critical', 'regular', 'bulk'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMapChannel(m)}
                  className={`px-2 py-0.5 rounded capitalize ${
                    mapChannel === m ? 'bg-blue-600 text-white font-semibold' : 'bg-[#182235] text-slate-300'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 min-h-[320px]">
            <MapContainer center={[25.8, 92.6]} zoom={6} zoomControl={false} className="w-full h-full min-h-[320px]">
              <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
              {rows.map((st) => {
                const coords = st.boundary_geojson?.coordinates?.[0] || [];
                const col = getStateColor(st);
                return (
                  <Polygon
                    key={st.state_code}
                    positions={coords.map((c: number[]) => [c[1], c[0]])}
                    pathOptions={{ color: col, weight: 2, fillColor: col, fillOpacity: 0.28 }}
                    eventHandlers={{ click: () => openStateChannel(st.state_code) }}
                  >
                    <Tooltip sticky>
                      <strong>{st.state_name}</strong><br />
                      Critical: {st.critical.status} ({st.critical.shortage} short)<br />
                      Regular: {st.regular.status} ({st.regular.shortage} short)<br />
                      Bulk: {st.bulk.status} ({st.bulk.shortage} short)
                    </Tooltip>
                  </Polygon>
                );
              })}
            </MapContainer>
          </div>
        </div>

        <div className="xl:col-span-2 bg-[#111827] border border-[#263248] rounded-xl p-4 overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#263248] text-slate-400">
                <th className="py-2.5 px-2">State</th>
                <th className="py-2.5 px-2">Critical Status</th>
                <th className="py-2.5 px-2">Regular Status</th>
                <th className="py-2.5 px-2">Bulk Status</th>
                <th className="py-2.5 px-2">Affected Slices</th>
                <th className="py-2.5 px-2">Shortage Alerts</th>
                <th className="py-2.5 px-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((st) => (
                <tr
                  key={st.state_code}
                  onClick={() => openStateChannel(st.state_code)}
                  className="border-b border-[#1E293B] hover:bg-[#182235] cursor-pointer"
                >
                  <td className="py-3 px-2 font-bold text-white">
                    {st.state_name} ({st.state_code})
                  </td>
                  <td className="py-3 px-2">
                    <StatusBadge status={st.critical.status} sub={`${st.critical.allocated}/${st.critical.demand} u`} />
                  </td>
                  <td className="py-3 px-2">
                    <StatusBadge status={st.regular.status} sub={`${st.regular.allocated}/${st.regular.demand} u`} />
                  </td>
                  <td className="py-3 px-2">
                    <StatusBadge status={st.bulk.status} sub={`${st.bulk.allocated}/${st.bulk.demand} u`} />
                  </td>
                  <td className="py-3 px-2 text-slate-200">
                    {st.affected_slices} / {st.total_slices}
                  </td>
                  <td className="py-3 px-2">
                    <span className={`font-bold ${st.shortage_alerts > 0 ? 'text-red-300' : 'text-emerald-300'}`}>
                      {st.shortage_alerts} slice(s)
                    </span>
                  </td>
                  <td className="py-3 px-2 text-blue-400 font-semibold flex items-center gap-1">
                    Inspect <ArrowRight className="w-3.5 h-3.5" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const StatusBadge: React.FC<{ status: string; sub: string }> = ({ status, sub }) => (
  <div>
    <span
      className={`px-2 py-0.5 rounded font-semibold ${
        status === 'Shortage'
          ? 'bg-red-500/20 text-red-300'
          : status === 'Watch'
          ? 'bg-orange-500/20 text-orange-300'
          : 'bg-emerald-500/15 text-emerald-300'
      }`}
    >
      {status}
    </span>
    <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>
  </div>
);
