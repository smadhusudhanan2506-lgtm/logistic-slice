import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Filter,
  Package,
  Truck,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { DonutChart, SimpleBarChart, SparkLineChart } from '../components/Charts';
import { api } from '../api/client';

const CHANNEL_STYLE: Record<string, { badge: string; bar: string; text: string; bg: string; border: string }> = {
  CRITICAL: {
    badge: 'bg-red-500/20 text-red-300 border border-red-500/40',
    bar: '#EF4444',
    text: 'text-red-300',
    bg: 'bg-red-950/25',
    border: 'border-red-500/35',
  },
  REGULAR: {
    badge: 'bg-sky-500/20 text-sky-300 border border-sky-500/40',
    bar: '#0EA5E9',
    text: 'text-sky-300',
    bg: 'bg-sky-950/25',
    border: 'border-sky-500/35',
  },
  BULK: {
    badge: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
    bar: '#10B981',
    text: 'text-emerald-300',
    bg: 'bg-emerald-950/25',
    border: 'border-emerald-500/35',
  },
};

const STATUS_BADGE: Record<string, string> = {
  Delivered: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
  'In transit': 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40',
  Rerouted: 'bg-teal-500/20 text-teal-300 border border-teal-500/40',
  Dispatched: 'bg-blue-500/20 text-blue-300 border border-blue-500/40',
  Prepared: 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40',
  Planned: 'bg-slate-600/25 text-slate-300 border border-slate-500/40',
  Delayed: 'bg-red-500/20 text-red-300 border border-red-500/40',
  Cancelled: 'bg-zinc-700/40 text-zinc-400 border border-zinc-600/40',
};

const GOODS_ICON: Record<string, string> = {
  Medicine: '💊',
  Food: '🍱',
  Water: '💧',
  Fuel: '⛽',
  'Emergency Supplies': '🚑',
};

export const ReportsAnalyticsPage: React.FC = () => {
  const { selectedStateCode, workspace, selectState, overview } = useLogiSliceStore();
  const [scopeAll, setScopeAll] = useState(false);
  const [analytics, setAnalytics] = useState<any>(null);
  const [stateFilter, setStateFilter] = useState<string>('ALL');
  const [channelFilter, setChannelFilter] = useState<'ALL' | 'CRITICAL' | 'REGULAR' | 'BULK'>('ALL');

  useEffect(() => {
    api
      .getAnalytics(scopeAll ? undefined : selectedStateCode)
      .then(setAnalytics)
      .catch(() => setAnalytics(null));
  }, [selectedStateCode, scopeAll, workspace?.latest_simulation?.run_code, overview?.summary?.pending_shipments]);

  const statesDetailed: any[] = analytics?.states_detailed || [];

  const visibleStates = useMemo(() => {
    if (stateFilter === 'ALL') return statesDetailed;
    return statesDetailed.filter((s) => s.state_code === stateFilter);
  }, [statesDetailed, stateFilter]);

  const regionalStats = useMemo(() => {
    const totalSent = statesDetailed.reduce((acc, s) => acc + (s.total_units_sent || 0), 0);
    const totalDelivered = statesDetailed.reduce((acc, s) => acc + (s.total_units_delivered || 0), 0);
    const totalTransit = statesDetailed.reduce((acc, s) => acc + (s.total_units_in_transit || 0), 0);
    const totalShipments = statesDetailed.reduce((acc, s) => acc + (s.total_shipments || 0), 0);
    const avgFulfil =
      statesDetailed.length > 0
        ? Math.round(
            (statesDetailed.reduce((acc, s) => acc + (s.overall_fulfilment_pct || 0), 0) /
              statesDetailed.length) *
              10
          ) / 10
        : 100;
    return { totalSent, totalDelivered, totalTransit, totalShipments, avgFulfil };
  }, [statesDetailed]);

  if (!analytics) {
    return <div className="p-6 text-sm text-slate-400">Loading 8-state logistics analytics...</div>;
  }

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-[#263248] rounded-xl p-4">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-400" />
            All 8 NE States — Delivery Analytics &amp; Operational Reports
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Separate state-by-state ledger of delivered &amp; dispatched goods, timestamps/ETAs, and CRITICAL / REGULAR / BULK supply splits.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            onClick={() => setScopeAll(false)}
            className={`px-3 py-1.5 rounded-lg ${!scopeAll ? 'bg-blue-600 text-white font-semibold' : 'bg-[#182235] text-slate-300'}`}
          >
            Charts: {selectedStateCode} Scope
          </button>
          <button
            onClick={() => setScopeAll(true)}
            className={`px-3 py-1.5 rounded-lg ${scopeAll ? 'bg-blue-600 text-white font-semibold' : 'bg-[#182235] text-slate-300'}`}
          >
            Charts: All 8 NE States
          </button>
          <a
            href={`/api/states/${selectedStateCode}/reports/csv`}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Export CSV
          </a>
          <a
            href={`/api/states/${selectedStateCode}/reports/pdf`}
            className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" /> Export PDF
          </a>
        </div>
      </div>

      {/* Top 4-Card Regional Delivery Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-3.5">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">Total Goods Sent (8 States)</div>
          <div className="text-xl font-bold text-white mt-1">{Math.round(regionalStats.totalSent).toLocaleString()} u</div>
          <div className="text-[11px] text-sky-300 mt-0.5">{regionalStats.totalShipments} active/logged consignments</div>
        </div>
        <div className="bg-[#111827] border border-emerald-500/30 rounded-xl p-3.5">
          <div className="text-[11px] text-emerald-300 uppercase font-semibold">Goods Delivered</div>
          <div className="text-xl font-bold text-emerald-300 mt-1">
            {Math.round(regionalStats.totalDelivered).toLocaleString()} u
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Confirmed arrival at destination slice</div>
        </div>
        <div className="bg-[#111827] border border-cyan-500/30 rounded-xl p-3.5">
          <div className="text-[11px] text-cyan-300 uppercase font-semibold">Currently In Transit</div>
          <div className="text-xl font-bold text-cyan-300 mt-1">
            {Math.round(regionalStats.totalTransit).toLocaleString()} u
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Moving across NE roadways &amp; bypasses</div>
        </div>
        <div className="bg-[#111827] border border-violet-500/30 rounded-xl p-3.5">
          <div className="text-[11px] text-violet-300 uppercase font-semibold">Avg 8-State Fulfilment</div>
          <div className="text-xl font-bold text-white mt-1">{regionalStats.avgFulfil}%</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Live demand vs allocation across NE India</div>
        </div>
      </div>

      {/* State & Channel Filter Strip */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-400 font-semibold mr-1 flex items-center gap-1">
            <Filter className="w-3.5 h-3.5 text-sky-400" /> State Analytics:
          </span>
          <button
            onClick={() => setStateFilter('ALL')}
            className={`px-2.5 py-1 rounded-lg font-semibold border transition ${
              stateFilter === 'ALL'
                ? 'bg-sky-600 border-sky-400 text-white'
                : 'bg-[#182235] border-[#263248] text-slate-300 hover:text-white'
            }`}
          >
            All 8 States ({statesDetailed.length})
          </button>
          {statesDetailed.map((st) => (
            <button
              key={st.state_code}
              onClick={() => setStateFilter(st.state_code)}
              className={`px-2.5 py-1 rounded-lg font-semibold border transition flex items-center gap-1.5 ${
                stateFilter === st.state_code
                  ? 'bg-blue-600 border-blue-400 text-white'
                  : 'bg-[#182235] border-[#263248] text-slate-300 hover:text-white'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  st.operational_status === 'Critical' ? 'bg-red-400' : 'bg-emerald-400'
                }`}
              />
              {st.state_code} · {st.state_name.split(' ')[0]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {(['ALL', 'CRITICAL', 'REGULAR', 'BULK'] as const).map((ch) => (
            <button
              key={ch}
              onClick={() => setChannelFilter(ch)}
              className={`px-2.5 py-1 rounded-lg font-semibold border transition ${
                channelFilter === ch
                  ? 'bg-violet-600 border-violet-400 text-white'
                  : 'bg-[#182235] border-[#263248] text-slate-300 hover:text-white'
              }`}
            >
              {ch === 'ALL' ? 'All Channels' : ch}
            </button>
          ))}
        </div>
      </div>

      {/* Separate Per-State Analytics Cards for All 8 States */}
      <div className={`grid grid-cols-1 ${stateFilter === 'ALL' ? '2xl:grid-cols-2' : ''} gap-4`}>
        {visibleStates.map((st) => {
          const chCrit = st.channels?.CRITICAL || {};
          const chReg = st.channels?.REGULAR || {};
          const chBulk = st.channels?.BULK || {};
          const filteredDeliveries = (st.deliveries || []).filter(
            (d: any) => channelFilter === 'ALL' || d.supply_channel === channelFilter
          );
          const filteredGoods = (st.goods_summary || []).filter(
            (g: any) => channelFilter === 'ALL' || g.channel === channelFilter
          );

          return (
            <div
              key={st.state_code}
              className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3.5 shadow-lg"
            >
              {/* Card Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#1E293B]">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 font-mono text-xs font-bold">
                      {st.state_code}
                    </span>
                    <h2 className="text-sm font-bold text-white">{st.state_name}</h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        st.operational_status === 'Critical'
                          ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                      }`}
                    >
                      {st.operational_status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-3">
                    <span>Capital: <b className="text-slate-200">{st.capital}</b></span>
                    <span>Sent: <b className="text-cyan-300">{st.total_units_sent} u</b></span>
                    <span>Delivered: <b className="text-emerald-300">{st.total_units_delivered} u</b></span>
                    <span>Fulfilment: <b className="text-white">{st.overall_fulfilment_pct}%</b></span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    onClick={() => selectState(st.state_code, 'shipments')}
                    className="px-2.5 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-200 font-semibold flex items-center gap-1"
                  >
                    <Truck className="w-3 h-3" /> Track
                  </button>
                  <button
                    onClick={() => selectState(st.state_code, 'state_ops')}
                    className="px-2.5 py-1 rounded-lg bg-blue-600/25 hover:bg-blue-600/45 border border-blue-500/40 text-blue-200 font-semibold flex items-center gap-1"
                  >
                    Workspace <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Circular CRITICAL / REGULAR / BULK Analytics Structure */}
              <div className="bg-[#0E1629] border border-[#1E293B] rounded-xl p-3 flex flex-col sm:flex-row items-center gap-4">
                {/* Main Tri-Color Channel Mix Donut Circle */}
                {(() => {
                  const critShare = Number(chCrit.share_pct ?? 0);
                  const regShare = Number(chReg.share_pct ?? 0);
                  const bulkShare = Number(chBulk.share_pct ?? 0);
                  const r = 34;
                  const c = 2 * Math.PI * r;
                  const dCrit = (critShare / 100) * c;
                  const dReg = (regShare / 100) * c;
                  const dBulk = (bulkShare / 100) * c;
                  return (
                    <div className="flex flex-col items-center shrink-0">
                      <div className="relative w-24 h-24">
                        <svg viewBox="0 0 88 88" className="w-full h-full -rotate-90">
                          <circle cx="44" cy="44" r={r} fill="none" stroke="#1E293B" strokeWidth="10" />
                          {critShare > 0 && (
                            <circle
                              cx="44"
                              cy="44"
                              r={r}
                              fill="none"
                              stroke="#EF4444"
                              strokeWidth="10"
                              strokeDasharray={`${dCrit} ${c - dCrit}`}
                              strokeDashoffset={0}
                            />
                          )}
                          {regShare > 0 && (
                            <circle
                              cx="44"
                              cy="44"
                              r={r}
                              fill="none"
                              stroke="#0EA5E9"
                              strokeWidth="10"
                              strokeDasharray={`${dReg} ${c - dReg}`}
                              strokeDashoffset={-dCrit}
                            />
                          )}
                          {bulkShare > 0 && (
                            <circle
                              cx="44"
                              cy="44"
                              r={r}
                              fill="none"
                              stroke="#10B981"
                              strokeWidth="10"
                              strokeDasharray={`${dBulk} ${c - dBulk}`}
                              strokeDashoffset={-(dCrit + dReg)}
                            />
                          )}
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                          <span className="text-xs font-extrabold text-white">{st.overall_fulfilment_pct}%</span>
                          <span className="text-[9px] text-slate-400 leading-tight">Mix / Fulfil</span>
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold text-slate-400 mt-1">Channel Circle</span>
                    </div>
                  );
                })()}

                {/* 3 Individual Circular Gauges (CRITICAL, REGULAR, BULK) */}
                <div className="grid grid-cols-3 gap-2.5 flex-1 w-full">
                  {(['CRITICAL', 'REGULAR', 'BULK'] as const).map((chKey) => {
                    const ch = st.channels?.[chKey] || {};
                    const sty = CHANNEL_STYLE[chKey];
                    const share = Math.max(0, Math.min(100, Number(ch.share_pct ?? 0)));
                    const r = 24;
                    const circ = 2 * Math.PI * r;
                    const dash = (share / 100) * circ;
                    const subText =
                      chKey === 'CRITICAL'
                        ? 'Meds · Rescue'
                        : chKey === 'REGULAR'
                        ? 'Food · Milk'
                        : 'Water · Fuel';
                    return (
                      <div
                        key={chKey}
                        className={`rounded-xl p-2 border ${sty.bg} ${sty.border} flex flex-col items-center text-center`}
                      >
                        <div className="relative w-16 h-16">
                          <svg viewBox="0 0 60 60" className="w-full h-full -rotate-90">
                            <circle cx="30" cy="30" r={r} fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="6" />
                            <circle
                              cx="30"
                              cy="30"
                              r={r}
                              fill="none"
                              stroke={sty.bar}
                              strokeWidth="6"
                              strokeLinecap="round"
                              strokeDasharray={`${dash} ${circ - dash}`}
                            />
                          </svg>
                          <div className="absolute inset-0 flex flex-col items-center justify-center">
                            <span className="text-[11px] font-extrabold text-white">{share}%</span>
                          </div>
                        </div>
                        <div className={`text-[10px] font-bold mt-1 ${sty.text}`}>{chKey}</div>
                        <div className="text-[9px] text-slate-400 truncate max-w-full">{subText}</div>
                        <div className="text-[10px] text-slate-200 mt-1">
                          Req <b>{Math.round(ch.required || 0)}</b> / All <b>{Math.round(ch.allocated || 0)}</b>
                        </div>
                        <div className="text-[10px] text-cyan-300 font-semibold">
                          Sent {Math.round(ch.sent_qty || 0)}u · Del {Math.round(ch.delivered_qty || 0)}u
                        </div>
                        <div
                          className={`text-[10px] font-bold ${
                            (ch.shortage || 0) > 0 ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          {ch.fulfilment_pct ?? 100}%
                          {(ch.shortage || 0) > 0 ? ` (-${Math.round(ch.shortage)})` : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Goods Sent Summary Pills */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-amber-400" />
                  Goods Dispatched &amp; Delivered Summary
                </div>
                {filteredGoods.length === 0 ? (
                  <div className="text-[11px] text-slate-500">No consignments matching channel filter.</div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {filteredGoods.map((g: any, idx: number) => {
                      const sty = CHANNEL_STYLE[g.channel] || CHANNEL_STYLE.REGULAR;
                      return (
                        <div
                          key={`${g.goods_category}-${g.channel}-${idx}`}
                          className="px-2.5 py-1 rounded-lg bg-[#0E1629] border border-[#263248] text-[11px] flex items-center gap-2"
                        >
                          <span>{GOODS_ICON[g.goods_category] || '📦'}</span>
                          <span className="font-semibold text-white">{g.goods_category}</span>
                          <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${sty.badge}`}>
                            {g.channel}
                          </span>
                          <span className="text-cyan-300 font-semibold">{g.total_sent_qty}u sent</span>
                          {g.delivered_qty > 0 && (
                            <span className="text-emerald-300 font-semibold">· {g.delivered_qty}u delivered</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Detailed Per-Shipment Delivery & Timestamp Table */}
              <div className="overflow-x-auto rounded-lg border border-[#1E293B] bg-[#0E1629]">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead>
                    <tr className="border-b border-[#1E293B] text-slate-400 bg-[#151F34]">
                      <th className="py-2 px-2.5">Goods &amp; Channel</th>
                      <th className="py-2 px-2.5">Sent From → Delivered To</th>
                      <th className="py-2 px-2.5">When Sent &amp; ETA</th>
                      <th className="py-2 px-2.5">Delivery Stage &amp; Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDeliveries.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-3 px-2.5 text-center text-slate-500">
                          No shipments matching current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredDeliveries.map((deliv: any) => {
                        const chSty = CHANNEL_STYLE[deliv.supply_channel] || CHANNEL_STYLE.REGULAR;
                        const stBadge = STATUS_BADGE[deliv.status] || STATUS_BADGE.Planned;
                        return (
                          <tr key={deliv.shipment_id} className="border-b border-[#1E293B]/70 last:border-b-0">
                            <td className="py-2 px-2.5">
                              <div className="flex items-center gap-1.5 font-semibold text-white">
                                <span>{GOODS_ICON[deliv.goods_category] || '📦'}</span>
                                <span>
                                  {deliv.goods_category} ({deliv.quantity}u)
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="font-mono text-[10px] text-cyan-300">{deliv.shipment_id}</span>
                                <span className={`px-1.5 rounded text-[9px] font-bold ${chSty.badge}`}>
                                  {deliv.supply_channel}
                                </span>
                              </div>
                            </td>
                            <td className="py-2 px-2.5">
                              <div className="text-slate-200 font-medium">
                                {deliv.origin_name} → <span className="text-white">{deliv.destination_name}</span>
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {deliv.vehicle_assignment} · Mode: {deliv.transport_mode} · Slice {deliv.assigned_slice_id}
                              </div>
                            </td>
                            <td className="py-2 px-2.5">
                              <div className="text-slate-200 flex items-center gap-1">
                                <Clock className="w-3 h-3 text-sky-400 shrink-0" />
                                <span>{deliv.when_label}</span>
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5">{deliv.eta_label}</div>
                            </td>
                            <td className="py-2 px-2.5">
                              <div className="flex items-center gap-1.5">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${stBadge}`}>
                                  {deliv.status === 'Delivered' && <CheckCircle2 className="w-2.5 h-2.5 inline mr-0.5" />}
                                  {deliv.status}
                                </span>
                                <span className="text-[10px] text-slate-400">{deliv.simulated_progress_pct}%</span>
                              </div>
                              <div className="text-[10px] text-amber-300/90 mt-0.5">
                                {deliv.stage_label || deliv.aws_stage}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            Channel-wise Allocation (Required vs Allocated)
          </h2>
          <SimpleBarChart
            primaryLabel="Required Units"
            secondaryLabel="Allocated Units"
            data={analytics.channel_allocation.map((c: any) => ({
              label: c.channel,
              value: c.required,
              secondaryValue: c.allocated,
            }))}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            District-wise Critical vs Regular Demand
          </h2>
          <SimpleBarChart
            primaryLabel="Critical Demand"
            secondaryLabel="Regular Demand"
            data={analytics.district_demand.slice(0, 7).map((d: any) => ({
              label: d.district.split(' ')[0],
              value: d.critical,
              secondaryValue: d.regular,
            }))}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            Geographical Slice Status Breakdown
          </h2>
          <DonutChart
            centerLabel="Slices"
            segments={[
              { name: 'Unaffected', value: analytics.slice_status[0]?.value ?? 0, color: '#10B981' },
              { name: 'Partially Affected', value: analytics.slice_status[1]?.value ?? 0, color: '#F97316' },
              { name: 'Fully Affected', value: analytics.slice_status[2]?.value ?? 0, color: '#EF4444' },
            ]}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            Transport Segment Accessibility
          </h2>
          <DonutChart
            centerLabel="Segments"
            segments={[
              { name: 'Open', value: analytics.transport_status[0]?.value ?? 0, color: '#10B981' },
              { name: 'Partially Accessible', value: analytics.transport_status[1]?.value ?? 0, color: '#EAB308' },
              { name: 'High Risk', value: analytics.transport_status[2]?.value ?? 0, color: '#F97316' },
              { name: 'Blocked', value: analytics.transport_status[3]?.value ?? 0, color: '#EF4444' },
            ]}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            Depot Storage Utilisation (%)
          </h2>
          <SimpleBarChart
            valueSuffix="%"
            data={analytics.depot_utilisation.slice(0, 8).map((d: any) => ({
              label: d.depot_id.replace(`${selectedStateCode}-`, ''),
              value: d.utilisation_pct,
              color: d.utilisation_pct > 80 ? '#F97316' : '#3B82F6',
            }))}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            State Risk Score Profile (%)
          </h2>
          <SparkLineChart
            points={analytics.state_risk.map((s: any) => ({
              label: s.state_code,
              value: Math.round(s.avg_risk_score * 100),
            }))}
          />
        </div>
      </div>
    </div>
  );
};
