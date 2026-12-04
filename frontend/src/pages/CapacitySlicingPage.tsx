import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Layers,
  Link2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import profilesJson from '../data/capacity_profiles.json';
import geographyJson from '../data/geography_hazards.json';
import {
  DisruptionType,
  GeographyConfig,
  LocalStockReport,
  StateProfile,
  runCapacitySlicingSimulation,
} from '../engine/capacitySlicingEngine';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { GisMap } from '../components/GisMap';

const LS_REPORTS_KEY = 'logislice_capacity_stock_reports_v1';
const LS_CACHE_KEY = 'logislice_capacity_workspace_cache_v1';

export const CapacitySlicingPage: React.FC = () => {
  const {
    workspace,
    selectedStateCode,
    selectState,
    inspected,
    setInspected,
    notify,
  } = useLogiSliceStore();

  const [profilesData, setProfilesData] = useState<any>(profilesJson);
  const [geoData, setGeoData] = useState<GeographyConfig>(geographyJson as GeographyConfig);
  const [disruption, setDisruption] = useState<DisruptionType>('None');
  const [networkOnline, setNetworkOnline] = useState<boolean>(true);
  const [expandedWhy, setExpandedWhy] = useState<Record<string, boolean>>({});
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>('');

  // Local stock reports persisted in localStorage (and synced to SQLite when online)
  const [reports, setReports] = useState<LocalStockReport[]>(() => {
    try {
      const raw = localStorage.getItem(LS_REPORTS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Cached workspaces per state for true offline operation
  const [cachedWorkspaces, setCachedWorkspaces] = useState<Record<string, any>>(() => {
    try {
      const raw = localStorage.getItem(LS_CACHE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // New stock report form state
  const [reportPostId, setReportPostId] = useState('');
  const [reportStock, setReportStock] = useState(250);
  const [reportDaily, setReportDaily] = useState(40);
  const [reportAgeDays, setReportAgeDays] = useState(0);

  // Persist reports to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(LS_REPORTS_KEY, JSON.stringify(reports));
    } catch {
      // ignore storage quota errors
    }
  }, [reports]);

  // Cache live workspace whenever fetched online
  useEffect(() => {
    if (workspace && workspace.state?.code) {
      setCachedWorkspaces((prev) => {
        const next = { ...prev, [workspace.state.code]: workspace };
        try {
          localStorage.setItem(LS_CACHE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }
  }, [workspace]);

  // Fetch profiles/geography from backend when online, fallback to bundled JSON when offline
  useEffect(() => {
    if (!networkOnline) return;
    fetch('/api/capacity-slicing/profiles')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.states) setProfilesData(d);
      })
      .catch(() => {});
    fetch('/api/capacity-slicing/geography')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.terrain_behaviors) setGeoData(d);
      })
      .catch(() => {});
  }, [networkOnline]);

  // Sync clicked road segment on existing GisMap into Link View
  useEffect(() => {
    if (inspected?.kind === 'segment') {
      setSelectedSegmentId(inspected.id);
    }
  }, [inspected]);

  const activeWorkspace =
    networkOnline && workspace?.state?.code === selectedStateCode
      ? workspace
      : cachedWorkspaces[selectedStateCode] || workspace;

  const profiles: StateProfile[] = profilesData.states || [];
  const currentProfile: StateProfile =
    profiles.find((p) => p.code === selectedStateCode) || profiles[0];

  const stateReports = useMemo(
    () => reports.filter((r) => r.state_code === selectedStateCode),
    [reports, selectedStateCode]
  );

  // Run pure capacity slicing engine
  const simResult = useMemo(() => {
    if (!activeWorkspace || !currentProfile) return null;
    return runCapacitySlicingSimulation({
      profile: currentProfile,
      geography: geoData,
      segments: activeWorkspace.segments || [],
      destinations: activeWorkspace.destinations || [],
      disruption,
      networkOnline,
      stockReports: stateReports,
    });
  }, [activeWorkspace, currentProfile, geoData, disruption, networkOnline, stateReports]);

  useEffect(() => {
    if (simResult?.links?.length && !simResult.links.some((l) => l.segment_id === selectedSegmentId)) {
      setSelectedSegmentId(simResult.links[0].segment_id);
    }
    if (simResult?.posts?.length && !simResult.posts.some((p) => p.post_id === reportPostId)) {
      setReportPostId(simResult.posts[0].post_id);
    }
  }, [simResult, selectedStateCode]);

  const handleStateSwitch = async (code: string) => {
    setDisruption('None');
    if (networkOnline) {
      await selectState(code);
    } else {
      // Offline: update selected state code locally without failing network call
      useLogiSliceStore.setState({ selectedStateCode: code });
      notify(`Switched to ${code} using local offline cache.`);
    }
  };

  const handleToggleNetwork = async () => {
    const nextOnline = !networkOnline;
    setNetworkOnline(nextOnline);
    if (nextOnline) {
      const pending = reports.filter((r) => !r.synced);
      if (pending.length > 0) {
        try {
          const res = await fetch('/api/capacity-slicing/stock-reports/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reports: pending }),
          });
          if (res.ok) {
            setReports((prev) => prev.map((r) => ({ ...r, synced: true })));
            notify(`Network ON: Synced ${pending.length} local stock report(s) to SQLite.`);
            return;
          }
        } catch {
          // fallback message
        }
      }
      notify('Network ON: Live local API connected.');
    } else {
      notify('Network OFF: Operating offline from local JSON profiles & cached stock.');
    }
  };

  const handleAddStockReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const post = simResult?.posts.find((p) => p.post_id === reportPostId);
    if (!post) return;
    const newRep: LocalStockReport = {
      report_id: `REP-${selectedStateCode}-${Date.now()}`,
      state_code: selectedStateCode,
      post_id: post.post_id,
      post_name: post.post_name,
      category: 'critical',
      reported_stock: reportStock,
      daily_consumption: reportDaily,
      reported_at: new Date().toISOString(),
      age_days_override: reportAgeDays > 0 ? reportAgeDays : undefined,
      synced: networkOnline,
    };

    if (networkOnline) {
      try {
        await fetch('/api/capacity-slicing/stock-reports/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reports: [newRep] }),
        });
      } catch {
        newRep.synced = false;
      }
    }

    setReports((prev) => [newRep, ...prev]);
    notify(
      newRep.synced
        ? `Saved & synced stock report for ${post.post_name}.`
        : `Saved locally for ${post.post_name} (pending sync).`
    );
  };

  if (!simResult) {
    return <div className="p-6 text-sm text-slate-400">Loading Capacity Slicing module...</div>;
  }

  const selectedLink =
    simResult.links.find((l) => l.segment_id === selectedSegmentId) || simResult.links[0];
  const pendingCount = reports.filter((r) => !r.synced).length;
  const sliceDefs = profilesData.metadata?.slice_definitions || {};

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Top Bar: 8-State Tabs + Placeholder Badge + Network ON/OFF Toggle */}
      <div className="bg-[#111827] border-b border-[#263248] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 mr-2">
            <Layers className="w-4 h-4 text-violet-400" />
            <span className="text-sm font-bold text-white">Capacity Slicing</span>
            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-semibold">
              Placeholder, to be validated with state data
            </span>
          </div>

          <div className="flex flex-wrap gap-1 bg-[#182235] border border-[#263248] rounded-lg p-1">
            {profiles.map((p) => (
              <button
                key={p.code}
                onClick={() => handleStateSwitch(p.code)}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors ${
                  selectedStateCode === p.code
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-300 hover:bg-[#23324D]'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        {/* Network ON/OFF Toggle */}
        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <span className="px-2.5 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs font-semibold">
              {pendingCount} pending sync
            </span>
          )}
          <button
            onClick={handleToggleNetwork}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors ${
              networkOnline
                ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                : 'bg-red-600/25 border-red-500/50 text-red-200'
            }`}
          >
            {networkOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            Network: {networkOnline ? 'ON' : 'OFF (Offline Local)'}
          </button>
        </div>
      </div>

      {/* Main Split: Left Existing Map + Right Modular Slicing Engine Panel */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Existing GIS Map (Unmodified & Unrestyled) */}
        <div className="w-full lg:w-[46%] h-72 lg:h-full border-b lg:border-b-0 lg:border-r border-[#263248] shrink-0">
          <GisMap />
        </div>

        {/* Right Scrollable Slicing Engine Workspace */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#0B1120]">
          {/* 1. State Profile Summary & 4 Disruption Buttons */}
          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  {currentProfile.name} Capacity Profile
                </h2>
                <div className="text-xs text-slate-300 mt-0.5">
                  <strong>Dominant Hazard:</strong> {currentProfile.dominant_hazard} ·{' '}
                  <strong>Season Trigger:</strong> {currentProfile.season_trigger}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  <strong>Route Dependency:</strong> {currentProfile.route_dependency} ·{' '}
                  <strong>Fallback Modes:</strong> {currentProfile.fallback_modes.join(', ')}
                </div>
                <div className="text-xs text-amber-300/90 mt-1 italic">{currentProfile.note}</div>
              </div>

              <div className="flex flex-wrap gap-1.5 text-xs">
                {(['Landslide', 'Flood', 'Derailment', 'Earthquake'] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setDisruption(disruption === d ? 'None' : d)}
                    className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors ${
                      disruption === d
                        ? 'bg-red-600 border-red-500 text-white'
                        : 'bg-[#182235] border-[#263248] text-slate-200 hover:border-orange-400'
                    }`}
                  >
                    {d}
                  </button>
                ))}
                <button
                  onClick={() => setDisruption('None')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#182235] border border-[#263248] text-slate-300 hover:text-white flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </button>
              </div>
            </div>

            {/* 2. Animated Stacked Bar (Critical / Bulk / Routine / Shared Pool) */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  Shared Network Capacity Slices {disruption !== 'None' && `(Re-sliced under ${disruption})`}
                </span>
                <span className="text-slate-400">
                  Critical {simResult.effective_shares.critical}% · Bulk {simResult.effective_shares.bulk}% · Routine {simResult.effective_shares.routine}% · Shared Pool {simResult.effective_shares.shared_pool}%
                </span>
              </div>
              <div className="w-full h-7 rounded-lg overflow-hidden flex border border-[#263248] bg-[#182235]">
                <div
                  style={{ width: `${simResult.effective_shares.critical}%` }}
                  className="bg-red-500 transition-all duration-500 flex items-center justify-center text-xs font-bold text-white truncate px-1"
                >
                  {simResult.effective_shares.critical >= 10 && `Critical ${simResult.effective_shares.critical}%`}
                </div>
                <div
                  style={{ width: `${simResult.effective_shares.bulk}%` }}
                  className="bg-violet-600 transition-all duration-500 flex items-center justify-center text-xs font-bold text-white truncate px-1"
                >
                  {simResult.effective_shares.bulk >= 10 && `Bulk ${simResult.effective_shares.bulk}%`}
                </div>
                <div
                  style={{ width: `${simResult.effective_shares.routine}%` }}
                  className="bg-blue-600 transition-all duration-500 flex items-center justify-center text-xs font-bold text-white truncate px-1"
                >
                  {simResult.effective_shares.routine >= 8 && `Routine ${simResult.effective_shares.routine}%`}
                </div>
                <div
                  style={{ width: `${simResult.effective_shares.shared_pool}%` }}
                  className="bg-emerald-600 transition-all duration-500 flex items-center justify-center text-xs font-bold text-white truncate px-1"
                >
                  {simResult.effective_shares.shared_pool >= 7 && `Pool ${simResult.effective_shares.shared_pool}%`}
                </div>
              </div>

              {/* Slice Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 pt-1 text-xs">
                {(['critical', 'bulk', 'routine', 'shared_pool'] as const).map((k) => {
                  const def = sliceDefs[k] || {};
                  const buf = k === 'shared_pool' ? 'Dynamic' : `${currentProfile.buffer_days[k]} days`;
                  const modes =
                    k === 'shared_pool'
                      ? 'Any slice on demand'
                      : (currentProfile.allowed_modes[k] || []).join(', ');
                  const colorBorder =
                    k === 'critical'
                      ? 'border-red-500/40'
                      : k === 'bulk'
                      ? 'border-violet-500/40'
                      : k === 'routine'
                      ? 'border-blue-500/40'
                      : 'border-emerald-500/40';
                  return (
                    <div key={k} className={`bg-[#182235] border ${colorBorder} rounded-lg p-2.5 space-y-1`}>
                      <div className="font-bold text-white flex justify-between">
                        <span>{def.label || k}</span>
                        <span>{simResult.effective_shares[k]}%</span>
                      </div>
                      <div className="text-slate-300">{(def.items || []).join(', ')}</div>
                      <div className="text-slate-400">Buffer: <b className="text-slate-200">{buf}</b></div>
                      <div className="text-slate-400">Modes: <b className="text-slate-200">{modes}</b></div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Headline Result: With Slicing vs Without Slicing */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[#111827] border border-emerald-500/40 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  WITH SLICING (Protected Floor + Pool + Fallback)
                </span>
                <span className="text-xs text-slate-400">Synthetic Calc</span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                <div className="bg-[#182235] rounded-lg p-2.5">
                  <div className="text-xs text-slate-400">Critical Delivered</div>
                  <div className="text-xl font-bold text-emerald-300">
                    {simResult.comparison.with_slicing.critical_delivered_pct}%
                  </div>
                </div>
                <div className="bg-[#182235] rounded-lg p-2.5">
                  <div className="text-xs text-slate-400">Posts at Risk</div>
                  <div className="text-xl font-bold text-white">
                    {simResult.comparison.with_slicing.posts_at_risk}
                  </div>
                </div>
                <div className="bg-[#182235] rounded-lg p-2.5">
                  <div className="text-xs text-slate-400">1st Stock-Out</div>
                  <div className="text-xl font-bold text-blue-300">
                    {simResult.comparison.with_slicing.days_until_first_stockout}d
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-[#111827] border border-red-500/35 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-red-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  WITHOUT SLICING (Proportional Baseline)
                </span>
                <span className="text-xs text-slate-400">No Guarantees</span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                <div className="bg-[#182235] rounded-lg p-2.5">
                  <div className="text-xs text-slate-400">Critical Delivered</div>
                  <div className="text-xl font-bold text-red-300">
                    {simResult.comparison.without_slicing.critical_delivered_pct}%
                  </div>
                </div>
                <div className="bg-[#182235] rounded-lg p-2.5">
                  <div className="text-xs text-slate-400">Posts at Risk</div>
                  <div className="text-xl font-bold text-amber-300">
                    {simResult.comparison.without_slicing.posts_at_risk}
                  </div>
                </div>
                <div className="bg-[#182235] rounded-lg p-2.5">
                  <div className="text-xs text-slate-400">1st Stock-Out</div>
                  <div className="text-xl font-bold text-red-300">
                    {simResult.comparison.without_slicing.days_until_first_stockout}d
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4. Link View (Click any road on map or select link) */}
          {selectedLink && (
            <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm text-white flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-blue-400" />
                  Link Capacity View (Click any road on map)
                </div>
                <select
                  value={selectedLink.segment_id}
                  onChange={(e) => {
                    setSelectedSegmentId(e.target.value);
                    setInspected({ kind: 'segment', id: e.target.value });
                  }}
                  className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white text-xs"
                >
                  {simResult.links.map((l) => (
                    <option key={l.segment_id} value={l.segment_id}>
                      {l.segment_id}: {l.name} [{l.terrain_tag}]
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-[#182235] p-2.5 rounded-lg">
                  <div className="text-slate-400">Terrain Tag</div>
                  <div className="font-bold text-white">{selectedLink.terrain_label} ({selectedLink.terrain_tag})</div>
                </div>
                <div className="bg-[#182235] p-2.5 rounded-lg">
                  <div className="text-slate-400">Remaining / Base Cap</div>
                  <div className="font-bold text-white">
                    {selectedLink.remaining_capacity_units} / {selectedLink.base_capacity_units} u/d
                  </div>
                </div>
                <div className="bg-[#182235] p-2.5 rounded-lg">
                  <div className="text-slate-400">Active Critical Mode</div>
                  <div className="font-bold text-emerald-300 uppercase">{selectedLink.active_critical_mode}</div>
                </div>
                <div className="bg-[#182235] p-2.5 rounded-lg">
                  <div className="text-slate-400">Disruption Impact</div>
                  <div className={`font-bold ${selectedLink.affected ? 'text-red-300' : 'text-emerald-300'}`}>
                    {selectedLink.affected
                      ? `-${selectedLink.capacity_drop_pct}% (~${selectedLink.blockage_days}d)`
                      : 'Normal (0% drop)'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="p-2 rounded bg-red-500/15 border border-red-500/30">
                  <div className="text-red-300 font-bold">Critical</div>
                  <div className="text-white font-semibold">{selectedLink.slices.critical} u</div>
                </div>
                <div className="p-2 rounded bg-violet-500/15 border border-violet-500/30">
                  <div className="text-violet-300 font-bold">Bulk</div>
                  <div className="text-white font-semibold">{selectedLink.slices.bulk} u</div>
                </div>
                <div className="p-2 rounded bg-blue-500/15 border border-blue-500/30">
                  <div className="text-blue-300 font-bold">Routine</div>
                  <div className="text-white font-semibold">{selectedLink.slices.routine} u</div>
                </div>
                <div className="p-2 rounded bg-emerald-500/15 border border-emerald-500/30">
                  <div className="text-emerald-300 font-bold">Shared Pool</div>
                  <div className="text-white font-semibold">
                    {selectedLink.slices.shared_pool} u ({selectedLink.used_shared_pool} used)
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 5. Plain-Language Recommendations with "Why?" Expander & Post Health */}
          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white">
              Post Cover &amp; Plain-Language Recommendations (Synthetic Demo)
            </h3>
            <div className="space-y-2.5">
              {simResult.posts.map((p) => {
                const badgeCls =
                  p.status === 'red'
                    ? 'bg-red-500/20 border-red-500/40 text-red-300'
                    : p.status === 'amber'
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                    : p.status === 'unknown'
                    ? 'bg-slate-600/30 border-slate-400/50 text-slate-200'
                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300';
                const isOpen = Boolean(expandedWhy[p.post_id]);
                return (
                  <div key={p.post_id} className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded border font-bold ${badgeCls}`}>
                          {p.status_label}
                        </span>
                        <span className="font-bold text-white text-sm">{p.post_name}</span>
                      </div>
                      <div className="text-slate-300">
                        Est. Stock: <b>{p.estimated_stock}</b>
                        {!networkOnline && ` (±${p.confidence_range})`} · Cover: <b>{p.days_of_cover}d</b> / Buffer:{' '}
                        <b>{p.required_buffer_days}d</b>
                      </div>
                    </div>

                    <div className="text-slate-100 font-medium">{p.recommended_action}</div>

                    <div>
                      <button
                        onClick={() =>
                          setExpandedWhy((prev) => ({ ...prev, [p.post_id]: !prev[p.post_id] }))
                        }
                        className="text-violet-300 hover:underline font-semibold flex items-center gap-1"
                      >
                        {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        Why?
                      </button>
                      {isOpen && (
                        <ul className="mt-1.5 pl-4 list-disc space-y-0.5 text-slate-300">
                          {p.why_reasons.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 6. Local Stock Report Entry (Persists Offline in localStorage as "pending sync") */}
          <form
            onSubmit={handleAddStockReport}
            className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3 text-xs"
          >
            <div className="font-bold text-white text-sm flex items-center justify-between">
              <span>Submit Local Post Stock Report (Offline-Capable)</span>
              <span className="text-slate-400 font-normal">
                {networkOnline ? 'Saves & syncs immediately' : 'Saves locally as "pending sync"'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              <select
                value={reportPostId}
                onChange={(e) => setReportPostId(e.target.value)}
                className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white sm:col-span-2"
              >
                {simResult.posts.map((p) => (
                  <option key={p.post_id} value={p.post_id}>
                    {p.post_name}
                  </option>
                ))}
              </select>
              <label className="flex flex-col text-slate-400">
                Stock (u)
                <input
                  type="number"
                  min={0}
                  value={reportStock}
                  onChange={(e) => setReportStock(Number(e.target.value))}
                  className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white mt-0.5"
                />
              </label>
              <label className="flex flex-col text-slate-400">
                Daily Use
                <input
                  type="number"
                  min={1}
                  value={reportDaily}
                  onChange={(e) => setReportDaily(Number(e.target.value))}
                  className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white mt-0.5"
                />
              </label>
              <label className="flex flex-col text-slate-400">
                Report Age (days)
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={reportAgeDays}
                  onChange={(e) => setReportAgeDays(Number(e.target.value))}
                  className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white mt-0.5"
                />
              </label>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Log Stock Report
            </button>

            {stateReports.length > 0 && (
              <div className="pt-2 border-t border-[#263248] space-y-1">
                {stateReports.slice(0, 4).map((r) => (
                  <div key={r.report_id} className="flex items-center justify-between text-slate-300">
                    <span>
                      {r.post_name}: <b>{r.reported_stock} u</b> ({r.daily_consumption}/day)
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        r.synced
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {r.synced ? 'synced' : 'pending sync'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
