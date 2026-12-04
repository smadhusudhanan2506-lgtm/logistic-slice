import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bookmark,
  Box,
  Calendar,
  CheckCircle2,
  Clock,
  Droplets,
  Eye,
  Flame,
  Globe2,
  MapPin,
  Mountain,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { GisMap } from '../components/GisMap';
import { InspectorPanel } from '../components/InspectorPanel';
import { SimpleBarChart } from '../components/Charts';
import { api } from '../api/client';

const SLOPE_SENSITIVITY_MAP: Record<string, { label: string; intensityBonus: number; radiusKm: number }> = {
  Low: { label: 'Low', intensityBonus: 0, radiusKm: 18 },
  Moderate: { label: 'Moderate', intensityBonus: 0.5, radiusKm: 24 },
  High: { label: 'High', intensityBonus: 1.0, radiusKm: 30 },
  Extreme: { label: 'Extreme', intensityBonus: 1.5, radiusKm: 38 },
};

export const DisasterSimulatorPage: React.FC = () => {
  const {
    workspace,
    selectedStateCode,
    disasterCatalog,
    loadCatalog,
    refreshWorkspace,
    setToolMode,
    toggleLayer,
    layers,
    inspected,
    setMapFocusCoords,
    simAnimProgress,
    setSimAnimProgress,
    notify,
  } = useLogiSliceStore();

  const [disasterType, setDisasterType] = useState('Flood');
  const [districtId, setDistrictId] = useState<string>('');
  const [scenarioName, setScenarioName] = useState('');
  const [busy, setBusy] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [compareRuns, setCompareRuns] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'map' | 'before_after' | 'scenarios'>('map');
  const [showInspector, setShowInspector] = useState(false);

  // Hazard-specific sliders matching screenshots cleanly
  const [rainfallMmHr, setRainfallMmHr] = useState(120);
  const [riverRiseM, setRiverRiseM] = useState(1.5);
  const [slopeSensitivity, setSlopeSensitivity] = useState<'Low' | 'Moderate' | 'High' | 'Extreme'>('High');
  const [simTimeLabel, setSimTimeLabel] = useState('60 min');
  const [quakeMagnitude, setQuakeMagnitude] = useState(7.2);
  const [quakeDepthKm, setQuakeDepthKm] = useState(15);
  const [durationHours] = useState(24);
  const [elapsedSec, setElapsedSec] = useState(18);
  const animTimerRef = useRef<number | null>(null);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (workspace) {
      const activeDtype = workspace.active_scenarios?.[0]?.disaster_type;
      const def = activeDtype || workspace.state.default_scenario_type || 'Flood';
      setDisasterType(def);
      setScenarioName(`${workspace.state.name} Simulated ${def}`);
      const d = workspace.districts[Math.min(4, workspace.districts.length - 1)];
      setDistrictId(d ? String(d.id) : '');
    }
  }, [workspace?.state?.code]);

  useEffect(() => {
    if (inspected) setShowInspector(true);
  }, [inspected]);

  const sim = workspace?.latest_simulation;

  // Live ticker for active simulation telemetry bar
  useEffect(() => {
    if (!sim || sim.status === 'Paused') return;
    const t = setInterval(() => {
      setElapsedSec((prev) => (prev >= 59 ? 12 : prev + 1));
    }, 1000);
    return () => clearInterval(t);
  }, [sim?.scenario_code, sim?.status]);

  useEffect(() => {
    return () => {
      if (animTimerRef.current) window.clearInterval(animTimerRef.current);
    };
  }, []);

  const selectedDistrict = useMemo(() => {
    if (!workspace) return null;
    return workspace.districts.find((d) => String(d.id) === districtId) || workspace.districts[0] || null;
  }, [workspace, districtId]);

  const derivedParams = useMemo(() => {
    if (disasterType === 'Flood' || disasterType === 'Heavy Rainfall') {
      const intensity = Math.min(5.0, Math.max(1.5, Number((1.4 + riverRiseM * 0.72 + rainfallMmHr / 140).toFixed(1))));
      const radiusKm = Math.round(14 + riverRiseM * 4.5 + rainfallMmHr / 24);
      const hrs = simTimeLabel === '30 min' ? 12 : simTimeLabel === '60 min' ? 24 : simTimeLabel === '120 min' ? 48 : 72;
      return { intensity, radiusKm, hrs };
    }
    if (disasterType === 'Landslide') {
      const s = SLOPE_SENSITIVITY_MAP[slopeSensitivity] || SLOPE_SENSITIVITY_MAP.High;
      const intensity = Math.min(5.0, Math.max(1.5, Number((2.2 + s.intensityBonus + rainfallMmHr / 130).toFixed(1))));
      const radiusKm = Math.max(12, Math.round(s.radiusKm * 0.65));
      const hrs = simTimeLabel === '15 min' ? 12 : simTimeLabel === '30 min' ? 24 : simTimeLabel === '60 min' ? 36 : 48;
      return { intensity, radiusKm, hrs };
    }
    if (disasterType === 'Earthquake') {
      const intensity = Math.min(5.0, Math.max(1.5, Number(((quakeMagnitude - 4.2) * 1.15).toFixed(1))));
      const radiusKm = Math.round(Math.max(22, Math.min(72, quakeMagnitude * 8.5 - quakeDepthKm * 0.35)));
      return { intensity, radiusKm, hrs: durationHours };
    }
    return { intensity: 4.0, radiusKm: 32, hrs: durationHours };
  }, [disasterType, rainfallMmHr, riverRiseM, slopeSensitivity, simTimeLabel, quakeMagnitude, quakeDepthKm, durationHours]);

  if (!workspace) {
    return <div className="p-6 text-sm text-slate-400">Loading disaster simulator...</div>;
  }

  const runProgressiveReveal = () => {
    if (animTimerRef.current) window.clearInterval(animTimerRef.current);
    setIsAnimating(true);
    setSimAnimProgress(0.2);
    let step = 0.2;
    animTimerRef.current = window.setInterval(() => {
      step = Math.min(1, step + 0.08);
      setSimAnimProgress(step);
      if (step >= 1 && animTimerRef.current) {
        window.clearInterval(animTimerRef.current);
        animTimerRef.current = null;
        setIsAnimating(false);
      }
    }, 170);
  };

  const handleRunSimulation = async (saveOnly = false, overrideType?: string) => {
    const activeType = overrideType || disasterType;
    setBusy(true);
    try {
      // Clear any active scenario of a different hazard type so maps/popups stay clean
      const hasConflicting = (workspace.active_scenarios || []).some(
        (s: any) => s.disaster_type !== activeType
      );
      if (!saveOnly && hasConflicting) {
        await api.resetSimulation(selectedStateCode);
      }

      const dist = selectedDistrict;
      const lat = dist?.center_lat ?? workspace.state.center_lat;
      const lng = dist?.center_lng ?? workspace.state.center_lng;
      const effectiveName = overrideType
        ? `${workspace.state.name} Simulated ${activeType}`
        : scenarioName || `${workspace.state.name} ${activeType}`;
      const res = await api.simulateDisaster(selectedStateCode, {
        disaster_type: activeType,
        intensity: derivedParams.intensity,
        duration_hours: derivedParams.hrs,
        scenario_name: effectiveName,
        district_id: dist ? dist.id : null,
        center_lat: lat,
        center_lng: lng,
        radius_km: derivedParams.radiusKm,
        save_only: saveOnly,
      });
      setElapsedSec(18);
      await refreshWorkspace();
      if (!saveOnly) {
        // Focus camera dramatically on active hazard corridor & animate progressive spread
        // Focus camera cleanly in the open left-center map window clear of HUD panels
        setMapFocusCoords({
          lat,
          lng: activeType === 'Earthquake' ? lng : lng + 0.06,
          zoom: activeType === 'Earthquake' ? 8 : 11,
        });
        runProgressiveReveal();
      }
      notify(
        saveOnly
          ? `Saved scenario ${res.scenario_code}.`
          : `${activeType} simulation complete: ${res.affected_slices_count} affected slices, ${res.blocked_segments_count} blocked segments.`
      );
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePauseResume = async () => {
    const isPaused = sim?.status === 'Paused';
    try {
      if (isPaused) {
        await api.resumeSimulation(selectedStateCode);
        notify('Simulation resumed.');
      } else {
        await api.pauseSimulation(selectedStateCode);
        notify('Simulation paused.');
      }
      await refreshWorkspace();
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await api.resetSimulation(selectedStateCode);
      setSimAnimProgress(1);
      setIsAnimating(false);
      await refreshWorkspace();
      setMapFocusCoords({
        lat: workspace.state.center_lat,
        lng: workspace.state.center_lng,
        zoom: workspace.state.default_zoom,
      });
      notify(`${workspace.state.name} restored to clean baseline.`);
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadCompare = async () => {
    setActiveTab('scenarios');
    try {
      const res = await api.compareScenarios(selectedStateCode);
      setCompareRuns(res.runs || []);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const switchHazardMode = (dtype: string) => {
    setDisasterType(dtype);
    setScenarioName(`${workspace.state.name} Simulated ${dtype}`);
    if (dtype === 'Landslide') {
      setRainfallMmHr(75);
      setSimTimeLabel('30 min');
    } else if (dtype === 'Flood') {
      setRainfallMmHr(120);
      setRiverRiseM(1.5);
      setSimTimeLabel('60 min');
    }
    setActiveTab('map');
    const currentMapType = workspace.active_scenarios?.[0]?.disaster_type;
    if (currentMapType && currentMapType !== dtype) {
      handleRunSimulation(false, dtype);
    }
  };

  const isFlood = disasterType === 'Flood' || disasterType === 'Heavy Rainfall';
  const isLandslide = disasterType === 'Landslide';
  const isQuake = disasterType === 'Earthquake';
  const hudMode: 'flood' | 'landslide' | 'earthquake' = isLandslide ? 'landslide' : isQuake ? 'earthquake' : 'flood';

  // Live computed telemetry
  const affectedSlices = workspace.slices.filter((s) => s.affected_percentage > 0);
  const fullAffectedCount = sim?.fully_affected_count ?? affectedSlices.filter((s) => s.impact_status === 'Fully Affected').length;
  const partAffectedCount = sim?.partially_affected_count ?? affectedSlices.filter((s) => s.impact_status === 'Partially Affected').length;
  const blockedSegsCount = sim?.blocked_segments_count ?? workspace.segments.filter((s) => s.current_status === 'Blocked').length;
  const affectedAreaKm2 = Math.round(
    affectedSlices.reduce((acc, s) => acc + (s.area_sq_km || 0) * ((s.affected_percentage || 0) / 100), 0) ||
      Math.PI * derivedParams.radiusKm * derivedParams.radiusKm * 0.42
  );
  const landslideAreaKm2 = Number(Math.max(1.8, affectedAreaKm2 * 0.045).toFixed(1));
  const floodAreaKm2 = Number(Math.max(12.4, affectedAreaKm2 * 0.24).toFixed(1));
  const criticalZoneKm2 = Number((floodAreaKm2 * 0.29).toFixed(1));
  const estimatedDebrisM3 = Number(((derivedParams.intensity * slopeSensitivity.length) / 5.2).toFixed(1));
  const quakeSeverePct = sim ? Math.min(48, Math.max(18, Math.round((fullAffectedCount / Math.max(1, workspace.slices.length)) * 100 + 18))) : 28;
  const quakeModPct = sim ? Math.min(54, Math.max(24, Math.round((partAffectedCount / Math.max(1, workspace.slices.length)) * 100 + 26))) : 42;
  const quakeLightPct = Math.max(10, 100 - quakeSeverePct - quakeModPct);

  const headerTitle = isLandslide
    ? { prefix: 'Virtual', highlight: 'Landslide Simulation', color: 'text-indigo-400', sub: 'Monitor · Simulate · Plan · Protect' }
    : isQuake
    ? { prefix: 'Earthquake', highlight: 'Simulator', color: 'text-cyan-300', sub: 'Virtual Disaster Simulation System' }
    : isFlood
    ? { prefix: 'Virtual', highlight: `${disasterType} Simulation`, color: 'text-sky-400', sub: 'Monitor · Predict · Prepare' }
    : { prefix: 'Virtual', highlight: `${disasterType} Simulation`, color: 'text-amber-400', sub: 'Corridor Disruption · Rerouting · Protection' };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-[#060B16]">
      {/* Tactical Hazard Top Header matching Screenshots */}
      <div className="bg-gradient-to-r from-[#0B1222] via-[#0E172A] to-[#09111F] border-b border-white/10 px-4 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0 z-20">
        {/* Left: Hazard Branding + Switcher */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center border shadow-lg ${
                isLandslide
                  ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-300'
                  : isQuake
                  ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300'
                  : 'bg-sky-500/20 border-sky-400/40 text-sky-300'
              }`}
            >
              {isLandslide ? (
                <Mountain className="w-5 h-5" />
              ) : isQuake ? (
                <Activity className="w-5 h-5" />
              ) : (
                <Droplets className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="text-base font-extrabold tracking-tight text-white leading-none">
                {headerTitle.prefix} <span className={headerTitle.color}>{headerTitle.highlight}</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">{headerTitle.sub}</div>
            </div>
          </div>

          {/* Hazard Switcher Pills */}
          <div className="flex items-center gap-1 bg-[#090F1D] border border-white/10 rounded-xl p-1">
            <button
              onClick={() => switchHazardMode('Flood')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                isFlood ? 'bg-sky-600 text-white shadow-[0_0_14px_rgba(2,132,199,0.55)]' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Droplets className="w-3.5 h-3.5" /> Flood
            </button>
            <button
              onClick={() => switchHazardMode('Landslide')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                isLandslide ? 'bg-indigo-600 text-white shadow-[0_0_14px_rgba(99,102,241,0.55)]' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Mountain className="w-3.5 h-3.5" /> Landslide
            </button>
            <button
              onClick={() => switchHazardMode('Earthquake')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                isQuake ? 'bg-red-600 text-white shadow-[0_0_14px_rgba(220,38,38,0.55)]' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Activity className="w-3.5 h-3.5" /> Earthquake
            </button>
            {disasterCatalog.length > 0 && (
              <select
                aria-label="Other Hazards"
                value={['Flood', 'Landslide', 'Earthquake'].includes(disasterType) ? '' : disasterType}
                onChange={(e) => e.target.value && switchHazardMode(e.target.value)}
                className="bg-transparent text-[11px] text-slate-400 px-1.5 py-1 focus:outline-none cursor-pointer"
              >
                <option value="" className="bg-[#111827]">More…</option>
                {disasterCatalog
                  .filter((d: any) => !['Flood', 'Landslide', 'Earthquake'].includes(d.code))
                  .map((d: any) => (
                    <option key={d.code} value={d.code} className="bg-[#111827] text-white">
                      {d.name}
                    </option>
                  ))}
              </select>
            )}
          </div>
        </div>

        {/* Center/Right: Simulation / Analytics / Scenarios Tabs + Live Telemetry Strip */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1 bg-[#090F1D] border border-white/10 rounded-xl p-1">
            <button
              onClick={() => setActiveTab('map')}
              className={`px-3 py-1 rounded-lg font-semibold flex items-center gap-1.5 ${
                activeTab === 'map' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" /> Simulation
            </button>
            <button
              onClick={() => setActiveTab('before_after')}
              className={`px-3 py-1 rounded-lg font-semibold flex items-center gap-1.5 ${
                activeTab === 'before_after' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" /> Analytics
            </button>
            <button
              onClick={handleLoadCompare}
              className={`px-3 py-1 rounded-lg font-semibold flex items-center gap-1.5 ${
                activeTab === 'scenarios' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" /> Scenarios
            </button>
          </div>

          {/* Live Satellite Pill + Date/Time Badge (matching Flood/Landslide headers) or Be Prepared badge (Earthquake) */}
          {!isQuake ? (
            <div className="hidden xl:flex items-center gap-3 px-3 py-1 rounded-xl bg-[#090F1D] border border-white/10 text-[11px] text-slate-200">
              <span className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                Live Satellite View
              </span>
              <span className="text-slate-600">|</span>
              <span className="flex items-center gap-1 text-slate-300">
                <Calendar className="w-3 h-3 text-slate-400" /> Dec 4, 2026
              </span>
              <span className="flex items-center gap-1 text-slate-300">
                <Clock className="w-3 h-3 text-slate-400" /> {isLandslide ? '09:27 PM' : '09:45 PM'}
              </span>
            </div>
          ) : (
            <div className="hidden xl:flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-950/50 border border-emerald-500/30 text-[11px] text-emerald-300 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Be Prepared. Stay Safe.
            </div>
          )}

          <button
            onClick={() => setShowInspector((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 ${
              showInspector
                ? 'bg-violet-600/30 border-violet-400/50 text-violet-200'
                : 'bg-[#090F1D] border-white/10 text-slate-300 hover:bg-white/5'
            }`}
          >
            <Eye className="w-3.5 h-3.5" /> Inspector
          </button>
        </div>
      </div>

      {/* Main Content */}
      {activeTab === 'map' && (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className="relative flex-1 min-w-0 h-full overflow-hidden">
            {/* Full-Bleed Tactical Map */}
            <GisMap hideLegend hideMiniMap simulatorHudMode={hudMode} />

            {/* ================= FLOOD & LANDSLIDE FLOATING HUD (Zero-Overlap Flex Stack) ================= */}
            {!isQuake && (
              <>
                <div
                  className={`absolute top-2.5 bottom-3 z-[460] w-72 max-w-[calc(100vw-2rem)] flex flex-col justify-between gap-2 pointer-events-none ${
                    isFlood ? 'right-14' : 'right-3'
                  }`}
                >
                  {/* Top: Compact Simulation Controls Card */}
                  <div className="pointer-events-auto bg-[#0B1120]/90 backdrop-blur-md border border-white/15 rounded-2xl p-3 shadow-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        {isLandslide ? (
                          <Mountain className="w-4 h-4 text-indigo-400" />
                        ) : (
                          <Droplets className="w-4 h-4 text-sky-400" />
                        )}
                        <span>Simulation Controls</span>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-200 font-semibold">
                        {workspace.state.code}
                      </span>
                    </div>

                    {/* Start Simulation + Reset */}
                    <div className="grid grid-cols-5 gap-1.5">
                      <button
                        disabled={busy}
                        onClick={() => handleRunSimulation(false)}
                        className={`col-span-3 py-1.5 px-2.5 rounded-xl font-bold text-[11px] text-white flex items-center justify-center gap-1 shadow-lg transition-all disabled:opacity-50 ${
                          isLandslide
                            ? 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500'
                            : 'bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500'
                        }`}
                      >
                        <Play className="w-3 h-3 fill-current" />
                        {busy || isAnimating ? 'Simulating…' : 'Start Simulation'}
                      </button>
                      <button
                        disabled={busy}
                        onClick={handleReset}
                        className="col-span-2 py-1.5 px-2 rounded-xl bg-[#162033] hover:bg-[#1E2C45] border border-white/15 text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset
                      </button>
                    </div>

                    {/* District Focus */}
                    <select
                      aria-label="District Focus Zone"
                      value={districtId}
                      onChange={(e) => setDistrictId(e.target.value)}
                      className="w-full bg-[#111827] border border-white/15 rounded-xl px-2.5 py-1 text-[11px] text-white focus:outline-none focus:border-sky-400"
                    >
                      {workspace.districts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.terrain_type})
                        </option>
                      ))}
                    </select>

                    {/* Sliders */}
                    <div className="space-y-1.5 text-[11px]">
                      <div>
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-slate-200 flex items-center gap-1">
                            <Droplets className="w-3 h-3 text-sky-400" />
                            Rainfall Intensity
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#111827] border border-white/15 text-white font-semibold text-[10px]">
                            {rainfallMmHr} mm/hr
                          </span>
                        </div>
                        <input
                          aria-label="Rainfall Intensity"
                          type="range"
                          min={isLandslide ? 25 : 40}
                          max={isLandslide ? 150 : 220}
                          step={5}
                          value={rainfallMmHr}
                          onChange={(e) => setRainfallMmHr(Number(e.target.value))}
                          className={`w-full tactical-slider ${isLandslide ? 'text-indigo-400' : 'text-sky-400'}`}
                        />
                      </div>

                      {isFlood && (
                        <div>
                          <div className="flex items-center justify-between mb-0.5">
                            <span className="text-slate-200 flex items-center gap-1">
                              <Flame className="w-3 h-3 text-cyan-400" />
                              River Level Rise
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#111827] border border-white/15 text-cyan-300 font-semibold text-[10px]">
                              +{riverRiseM.toFixed(1)} m
                            </span>
                          </div>
                          <input
                            aria-label="River Level Rise"
                            type="range"
                            min={0.5}
                            max={4.5}
                            step={0.2}
                            value={riverRiseM}
                            onChange={(e) => setRiverRiseM(Number(e.target.value))}
                            className="w-full tactical-slider text-cyan-400"
                          />
                        </div>
                      )}

                      {isLandslide && (
                        <div>
                          <div className="flex items-center justify-between mb-0.5">
                            <span className="text-slate-200 flex items-center gap-1">
                              <Mountain className="w-3 h-3 text-orange-400" />
                              Slope Sensitivity
                            </span>
                            <select
                              aria-label="Slope Sensitivity"
                              value={slopeSensitivity}
                              onChange={(e) => setSlopeSensitivity(e.target.value as any)}
                              className="px-1.5 py-0.5 rounded bg-[#111827] border border-white/15 text-orange-300 font-semibold text-[10px] focus:outline-none"
                            >
                              {Object.keys(SLOPE_SENSITIVITY_MAP).map((k) => (
                                <option key={k} value={k}>
                                  {k}
                                </option>
                              ))}
                            </select>
                          </div>
                          <input
                            aria-label="Slope Sensitivity Slider"
                            type="range"
                            min={0}
                            max={3}
                            step={1}
                            value={Object.keys(SLOPE_SENSITIVITY_MAP).indexOf(slopeSensitivity)}
                            onChange={(e) =>
                              setSlopeSensitivity(Object.keys(SLOPE_SENSITIVITY_MAP)[Number(e.target.value)] as any)
                            }
                            className="w-full tactical-slider text-indigo-400"
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between">
                        <span className="text-slate-200">Simulation Time</span>
                        <select
                          aria-label="Simulation Time"
                          value={simTimeLabel}
                          onChange={(e) => setSimTimeLabel(e.target.value)}
                          className="px-1.5 py-0.5 rounded bg-[#111827] border border-white/15 text-white font-semibold text-[10px] focus:outline-none"
                        >
                          {(isLandslide
                            ? ['15 min', '30 min', '60 min', '12 hr']
                            : ['30 min', '60 min', '120 min', '24 hr']
                          ).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1 pt-1 border-t border-white/10 text-[10px]">
                      <button
                        onClick={() => setToolMode('draw_disaster')}
                        className="py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-violet-200 flex items-center justify-center gap-1"
                      >
                        <PenTool className="w-3 h-3" /> Draw
                      </button>
                      <button
                        disabled={!sim}
                        onClick={handlePauseResume}
                        className="py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 disabled:opacity-40 flex items-center justify-center gap-1"
                      >
                        <Pause className="w-3 h-3" /> {sim?.status === 'Paused' ? 'Resume' : 'Pause'}
                      </button>
                      <button
                        onClick={() => handleRunSimulation(true)}
                        className="py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 flex items-center justify-center gap-1"
                      >
                        <Bookmark className="w-3 h-3" /> Save
                      </button>
                    </div>
                  </div>

                  {/* Bottom: Risk Legend + Locator Mini-Map */}
                  <div className="hidden lg:flex flex-col gap-2 pointer-events-auto">
                    <div className="bg-[#0B1120]/90 backdrop-blur-md border border-white/15 rounded-2xl p-2.5 shadow-2xl space-y-1 text-xs">
                      <div className="font-bold text-white flex items-center gap-1.5 pb-1 border-b border-white/10 text-[11px]">
                        <AlertTriangle className={`w-3.5 h-3.5 ${isLandslide ? 'text-amber-400' : 'text-sky-400'}`} />
                        <span>{isLandslide ? 'Risk Level' : 'Flood Risk Legend'}</span>
                      </div>
                      {isLandslide ? (
                        <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
                          <LegendPill color="#EF4444" label="Very High Risk" />
                          <LegendPill color="#F97316" label="High Risk" />
                          <LegendPill color="#EAB308" label="Moderate Risk" />
                          <LegendPill color="#10B981" label="Low Risk" />
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
                          <LegendPill color="#22C55E" label="Safe Area" />
                          <LegendPill color="#38BDF8" label="Low Risk" />
                          <LegendPill color="#0284C7" label="Moderate Risk" />
                          <LegendPill color="#1E3A8A" label="High Risk" />
                        </div>
                      )}
                      <div className="pt-1 mt-1 border-t border-white/10 text-[9px] text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sky-300 font-semibold">Roads:</span>
                        <span>Blue=Normal</span>
                        <span className="text-red-400">Red=Critical</span>
                        <span className="text-slate-500">·</span>
                        <span className="text-emerald-300 font-semibold">Supply:</span>
                        <span className="text-red-400">Red=Crit</span>
                        <span className="text-blue-400">Blue=Nrml</span>
                        <span className="text-emerald-400">Grn=Bulk</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setMapFocusCoords({
                          lat: workspace.state.center_lat,
                          lng: workspace.state.center_lng,
                          zoom: workspace.state.default_zoom,
                        })
                      }
                      title={`Recenter ${workspace.state.name} (${workspace.state.code})`}
                      className="w-full rounded-2xl bg-[#0B1120]/90 backdrop-blur-md border border-white/20 p-1.5 shadow-2xl hover:border-sky-400/50 transition-colors"
                    >
                      <div className="relative h-16 w-full rounded-xl bg-gradient-to-br from-[#0F2740] via-[#0B1A2D] to-[#08121E] border border-white/10 overflow-hidden">
                        <svg viewBox="0 0 120 75" className="w-full h-full">
                          <path
                            d="M28,12 L42,10 L52,22 L72,24 L94,18 L108,24 L104,36 L94,42 L86,34 L72,38 L62,56 L48,68 L38,54 L26,42 L20,30 Z"
                            fill="#2D4A3E"
                            stroke="#64748B"
                            strokeWidth="1"
                            opacity="0.92"
                          />
                          {(() => {
                            const px = Math.max(76, Math.min(108, 76 + ((workspace.state.center_lng - 88) / 9.5) * 30));
                            const py = Math.max(18, Math.min(42, 40 - ((workspace.state.center_lat - 22) / 7.5) * 20));
                            return (
                              <g>
                                <rect
                                  x={px - 8}
                                  y={py - 6}
                                  width="16"
                                  height="12"
                                  rx="2"
                                  fill="rgba(59,130,246,0.28)"
                                  stroke={isLandslide ? '#A855F7' : '#EF4444'}
                                  strokeWidth="1.5"
                                />
                                <circle
                                  cx={px}
                                  cy={py}
                                  r="3"
                                  fill={isLandslide ? '#A855F7' : '#38BDF8'}
                                  stroke="#FFFFFF"
                                  strokeWidth="1"
                                />
                              </g>
                            );
                          })()}
                        </svg>
                        <span className="absolute bottom-1 left-2 text-[9px] font-bold text-slate-300 bg-black/50 px-1.5 py-0.5 rounded">
                          {workspace.state.name} ({workspace.state.code})
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Bottom-Left Floating Simulation Results Card */}
                <div className="absolute bottom-4 left-3 z-[460] w-72 max-w-[calc(100vw-2rem)] bg-[#0B1120]/88 backdrop-blur-md border border-white/15 rounded-2xl p-4 shadow-2xl space-y-2 text-xs">
                  <div className="font-bold text-white flex items-center gap-2 pb-1.5 border-b border-white/10">
                    <BarChart3 className={`w-4 h-4 ${isLandslide ? 'text-indigo-400' : 'text-sky-400'}`} />
                    <span>Simulation Results</span>
                  </div>
                  {isLandslide ? (
                    <div className="space-y-1.5">
                      <ResultRow label="Landslide Area" value={`${landslideAreaKm2} km²`} />
                      <ResultRow label="Estimated Debris" value={`${estimatedDebrisM3} million m³`} />
                      <ResultRow label="Affected Posts / Slices" value={`${Math.max(2, affectedSlices.length)} (${blockedSegsCount} cut)`} />
                      <ResultRow
                        label="Risk Impact"
                        value={derivedParams.intensity >= 3.8 ? 'Severe' : 'High'}
                        valueClass="text-red-400 font-extrabold"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <ResultRow label="Flooded Area" value={`${floodAreaKm2} km²`} />
                      <ResultRow label="Affected Slices / Posts" value={affectedSlices.length} />
                      <ResultRow label="Critical Zone" value={`${criticalZoneKm2} km²`} />
                      <ResultRow
                        label="Estimated Depth"
                        value={`0.5 – ${(riverRiseM * 1.8).toFixed(1)} m`}
                        valueClass="text-sky-300 font-bold"
                      />
                    </div>
                  )}
                </div>

                {/* Bottom-Center Simulation Complete Banner */}
                {sim && (
                  <div className="hidden xl:flex absolute bottom-4 left-1/2 -translate-x-1/2 z-[460] items-center gap-2.5 px-4 py-2 rounded-2xl bg-[#0B1120]/90 backdrop-blur-md border border-emerald-500/45 shadow-2xl">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-emerald-300">
                        {isAnimating ? 'Running Hazard Propagation…' : sim.status === 'Paused' ? 'Simulation Paused' : 'Simulation Complete'}
                      </div>
                      <div className="text-[11px] text-slate-300">
                        {isFlood
                          ? 'Flood risk areas have been identified along river basin.'
                          : 'Landslide trigger scarp, chute & debris runout identified.'}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* ================= EARTHQUAKE FLOATING HUD (Image 1) ================= */}
            {isQuake && (
              <>
                {/* Left Floating Simulation Control Card */}
                <div className="absolute top-3 left-3 z-[460] w-72 max-w-[calc(100vw-2rem)] bg-[#0B1120]/88 backdrop-blur-md border border-cyan-500/30 rounded-2xl p-4 shadow-2xl space-y-3">
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-cyan-400" />
                    <span>Simulation Control</span>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Location</label>
                    <div className="relative">
                      <MapPin className="w-3.5 h-3.5 text-cyan-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <select
                        value={districtId}
                        onChange={(e) => setDistrictId(e.target.value)}
                        className="w-full bg-[#111827] border border-white/15 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                      >
                        {workspace.districts.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}, {workspace.state.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="text-xs space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-slate-200">
                          Magnitude : <b className="text-white">{quakeMagnitude.toFixed(1)}</b>
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#111827] border border-white/15 text-red-300 font-bold text-[11px]">
                          {quakeMagnitude.toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={4.5}
                        max={8.5}
                        step={0.1}
                        value={quakeMagnitude}
                        onChange={(e) => setQuakeMagnitude(Number(e.target.value))}
                        className="w-full tactical-slider text-red-400"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-slate-200">
                          Depth : <b className="text-white">{quakeDepthKm} km</b>
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#111827] border border-white/15 text-cyan-300 font-bold text-[11px]">
                          {quakeDepthKm} km
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={60}
                        step={1}
                        value={quakeDepthKm}
                        onChange={(e) => setQuakeDepthKm(Number(e.target.value))}
                        className="w-full tactical-slider text-cyan-400"
                      />
                    </div>
                  </div>

                  <button
                    disabled={busy}
                    onClick={() => handleRunSimulation(false)}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(220,38,38,0.55)] disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {busy || isAnimating ? 'Simulating…' : 'Start Simulation'}
                  </button>

                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    <button
                      disabled={busy}
                      onClick={handleReset}
                      className="py-1.5 rounded-lg bg-[#162033] hover:bg-[#1E2C45] border border-white/15 text-slate-200 flex items-center justify-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                    <button
                      disabled={!sim}
                      onClick={handlePauseResume}
                      className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 disabled:opacity-40 flex items-center justify-center gap-1"
                    >
                      <Pause className="w-3 h-3" /> {sim?.status === 'Paused' ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      onClick={() => setToolMode('draw_disaster')}
                      className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-violet-200 flex items-center justify-center gap-1"
                    >
                      <PenTool className="w-3 h-3" /> Draw
                    </button>
                  </div>
                </div>

                {/* Right Column Flex Stack: Zero Overlap between Waveform, Impact Overview & 3D Impact View */}
                <div className="hidden lg:flex flex-col justify-between gap-2 absolute top-2.5 bottom-3 right-3 z-[460] w-[268px] pointer-events-none">
                  {/* Top: Seismograph Waveform */}
                  <div className="pointer-events-auto bg-[#0B1120]/90 backdrop-blur-md border border-red-500/35 rounded-2xl p-2.5 shadow-2xl space-y-1.5">
                    <div className="text-[11px] font-bold text-red-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                      <span>{sim ? 'Earthquake in Progress…' : 'Seismic Monitor Ready'}</span>
                    </div>
                    <div className="h-8 w-full rounded-lg bg-[#070B14] border border-white/10 overflow-hidden flex items-center px-1">
                      <svg viewBox="0 0 240 40" className="w-[260px] h-7 seismograph-wave shrink-0">
                        <polyline
                          fill="none"
                          stroke="#EF4444"
                          strokeWidth="1.8"
                          points="0,20 14,20 20,16 24,25 30,18 36,20 52,20 58,9 63,34 68,4 74,36 79,11 85,29 90,17 98,20 118,20 124,14 130,27 136,19 152,20 160,6 165,35 170,5 176,34 182,12 188,24 196,20 220,20 240,20"
                        />
                      </svg>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <div className="text-[9px] text-slate-400">Magnitude</div>
                        <div className="text-lg font-black text-red-400 leading-tight">{quakeMagnitude.toFixed(1)}</div>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400">Depth</div>
                        <div className="text-lg font-black text-cyan-300 leading-tight">
                          {quakeDepthKm} <span className="text-[10px] font-semibold">km</span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] text-slate-400">Epicenter</div>
                        <div className="text-[10px] font-semibold text-white leading-tight">
                          {(selectedDistrict?.center_lat ?? workspace.state.center_lat).toFixed(1)}°N
                          <br />
                          {(selectedDistrict?.center_lng ?? workspace.state.center_lng).toFixed(1)}°E
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Middle: Impact Overview */}
                  <div className="pointer-events-auto bg-[#0B1120]/90 backdrop-blur-md border border-cyan-500/25 rounded-2xl p-2.5 shadow-2xl space-y-1 text-xs">
                    <div className="font-bold text-white flex items-center gap-1.5 pb-1 border-b border-white/10 text-[11px]">
                      <BarChart3 className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Impact Overview</span>
                    </div>
                    <div className="space-y-1 text-[10px]">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-slate-200">
                          <span className="w-2 h-2 rounded-full bg-red-500" /> Severe Damage
                        </span>
                        <span className="font-bold text-white">~ {quakeSeverePct}%</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-slate-200">
                          <span className="w-2 h-2 rounded-full bg-orange-400" /> Moderate Damage
                        </span>
                        <span className="font-bold text-white">~ {quakeModPct}%</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-slate-200">
                          <span className="w-2 h-2 rounded-full bg-yellow-400" /> Light Shaking
                        </span>
                        <span className="font-bold text-white">~ {quakeLightPct}%</span>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-white/10">
                        <span className="flex items-center gap-1.5 text-cyan-300">
                          <Globe2 className="w-3 h-3" /> Affected Area
                        </span>
                        <span className="font-bold text-white">~ {affectedAreaKm2.toLocaleString()} km²</span>
                      </div>
                    </div>
                  </div>

                  {/* Bottom: 3D Impact View */}
                  <div className="pointer-events-auto bg-[#0B1120]/92 backdrop-blur-md border border-cyan-500/30 rounded-2xl p-2 shadow-2xl">
                    <div className="flex items-center justify-between text-[11px] font-bold text-white mb-1">
                      <span className="flex items-center gap-1.5">
                        <Box className="w-3.5 h-3.5 text-cyan-400" /> 3D Impact View
                      </span>
                      <span className="text-[10px] text-amber-300 font-semibold">
                        MMI {Math.min(10, Math.round(quakeMagnitude + 1.2))}
                      </span>
                    </div>
                    <Seismic3DPreview magnitude={quakeMagnitude} active={!!sim} progress={simAnimProgress} />
                  </div>
                </div>

                {/* Bottom-Left Seismic Intensity Rainbow Legend */}
                <div className="absolute bottom-4 left-3 z-[460] w-64 bg-[#0B1120]/88 backdrop-blur-md border border-white/15 rounded-2xl p-3 shadow-2xl space-y-1.5">
                  <div className="text-xs font-bold text-white">Seismic Intensity</div>
                  <div className="h-3 w-full rounded-full bg-gradient-to-r from-red-500 via-orange-400 via-yellow-400 to-emerald-400" />
                  <div className="flex items-center justify-between text-[10px] text-slate-300 font-medium">
                    <span>Severe</span>
                    <span>Strong</span>
                    <span>Moderate</span>
                    <span>Light</span>
                  </div>
                </div>

                {/* Bottom-Center Simulation Progress Bar */}
                <div className="hidden xl:flex absolute bottom-4 left-1/2 -translate-x-1/2 z-[460] items-center gap-3 px-4 py-2 rounded-2xl bg-[#0B1120]/90 backdrop-blur-md border border-cyan-500/35 shadow-2xl w-80">
                  <Activity className="w-5 h-5 text-cyan-400 shrink-0" />
                  <div className="flex-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-white mb-1">
                      <span>{sim ? 'Simulation in Progress…' : 'Ready to Simulate'}</span>
                      <span className="font-mono text-cyan-300">00:00:{String(elapsedSec).padStart(2, '0')}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all duration-300"
                        style={{ width: sim ? `${Math.round(simAnimProgress * 100)}%` : '22%' }}
                      />
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {showInspector && <InspectorPanel />}
        </div>
      )}

      {activeTab === 'before_after' && (
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!sim ? (
            <div className="p-8 text-center bg-[#111827] border border-dashed border-[#263248] rounded-xl text-sm text-slate-400">
              Run a disaster simulation first to generate a calculated Before-and-After logistics comparison.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-300 border-b border-[#263248] pb-2">
                    LEFT: ORIGINAL LOGISTICS PLAN (BASELINE)
                  </div>
                  <CompRow label="Affected Slices" value={sim.before_metrics.affected_slices} />
                  <CompRow label="Blocked Transport Segments" value={sim.before_metrics.blocked_segments} />
                  <CompRow
                    label="Reachable Destinations"
                    value={`${sim.before_metrics.reachable_destinations} / ${sim.before_metrics.total_destinations}`}
                  />
                  <CompRow label="Critical Channel Fulfilment" value={`${sim.before_metrics.critical_fulfilment_pct}%`} />
                  <CompRow label="Overall Fulfilment" value={`${sim.before_metrics.overall_fulfilment_pct}%`} />
                  <CompRow label="Total Transport Distance" value={`${sim.before_metrics.total_transport_distance_km} km`} />
                  <CompRow label="Avg Estimated Delivery Time" value={`${sim.before_metrics.avg_delivery_time_min} min`} />
                  <CompRow label="Unserved Demand Shortage" value={`${sim.before_metrics.total_shortage_units} units`} />
                </div>

                <div className="bg-[#111827] border border-violet-500/40 rounded-xl p-4 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-violet-300 border-b border-[#263248] pb-2">
                    RIGHT: DISASTER-ADJUSTED LOGISTICS PLAN
                  </div>
                  <CompRow label="Affected Slices" value={sim.after_metrics.affected_slices} highlight />
                  <CompRow label="Blocked Transport Segments" value={sim.after_metrics.blocked_segments} highlight />
                  <CompRow
                    label="Reachable Destinations (Alt Routes)"
                    value={`${sim.after_metrics.reachable_destinations} / ${sim.after_metrics.total_destinations}`}
                  />
                  <CompRow label="Critical Channel Fulfilment" value={`${sim.after_metrics.critical_fulfilment_pct}%`} />
                  <CompRow label="Overall Fulfilment" value={`${sim.after_metrics.overall_fulfilment_pct}%`} />
                  <CompRow label="Total Transport Distance" value={`${sim.after_metrics.total_transport_distance_km} km`} />
                  <CompRow label="Avg Estimated Delivery Time" value={`${sim.after_metrics.avg_delivery_time_min} min`} />
                  <CompRow
                    label="Unserved Demand Shortage"
                    value={`${sim.after_metrics.total_shortage_units} units`}
                    highlight={sim.after_metrics.total_shortage_units > 0}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
                  <h3 className="text-xs font-bold text-white mb-3">Before vs After Key Indicators (Calculated)</h3>
                  <SimpleBarChart
                    primaryLabel="Original Plan"
                    secondaryLabel="Disaster-Adjusted"
                    data={[
                      {
                        label: 'Fulfilment %',
                        value: sim.before_metrics.overall_fulfilment_pct,
                        secondaryValue: sim.after_metrics.overall_fulfilment_pct,
                      },
                      {
                        label: 'Critical %',
                        value: sim.before_metrics.critical_fulfilment_pct,
                        secondaryValue: sim.after_metrics.critical_fulfilment_pct,
                      },
                      {
                        label: 'Avg Time (m)',
                        value: sim.before_metrics.avg_delivery_time_min,
                        secondaryValue: sim.after_metrics.avg_delivery_time_min,
                      },
                      {
                        label: 'Shortage (u)',
                        value: sim.before_metrics.total_shortage_units,
                        secondaryValue: sim.after_metrics.total_shortage_units,
                      },
                    ]}
                  />
                </div>

                <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-white mb-2">Simulation Impact Timeline</h3>
                  {(sim.impact_timeline || []).map((ev: any, idx: number) => (
                    <div key={idx} className="flex items-center gap-3 p-2 rounded bg-[#182235] border border-[#263248] text-xs">
                      <span className="px-2 py-0.5 rounded bg-violet-600/20 text-violet-300 font-mono text-[10px]">
                        T+{ev.t_plus_hours}h
                      </span>
                      <span className="text-slate-200 flex-1">{ev.event}</span>
                      <span className="text-[10px] text-slate-400">{ev.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'scenarios' && (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
            <h3 className="text-sm font-bold text-white mb-3">Scenario Comparison History ({workspace.state.name})</h3>
            {compareRuns.length === 0 ? (
              <p className="text-xs text-slate-400">No simulation runs recorded for this state yet.</p>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#263248] text-slate-400">
                    <th className="py-2 px-2">Run Code</th>
                    <th className="py-2 px-2">Scenario</th>
                    <th className="py-2 px-2">Disaster</th>
                    <th className="py-2 px-2">Affected Slices</th>
                    <th className="py-2 px-2">Blocked Segs</th>
                    <th className="py-2 px-2">Fulfilment (Before → After)</th>
                    <th className="py-2 px-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {compareRuns.map((r) => (
                    <tr key={r.run_code} className="border-b border-[#1E293B]">
                      <td className="py-2 px-2 font-mono text-blue-300">{r.run_code}</td>
                      <td className="py-2 px-2 text-white">{r.scenario_name}</td>
                      <td className="py-2 px-2 text-slate-300">
                        {r.disaster_type} ({r.intensity}/5)
                      </td>
                      <td className="py-2 px-2 text-orange-300">{r.affected_slices_count}</td>
                      <td className="py-2 px-2 text-red-300">{r.blocked_segments_count}</td>
                      <td className="py-2 px-2 text-slate-200">
                        {r.before_fulfilment}% → <b>{r.after_fulfilment}%</b>
                      </td>
                      <td className="py-2 px-2 text-slate-400">{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/** High-Detail 3D Aerial Structural & Seismic Rupture Canvas Preview matching Image 1 */
const Seismic3DPreview: React.FC<{ magnitude: number; active: boolean; progress: number }> = ({
  magnitude,
  active,
  progress,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const shakeRatio = active ? Math.min(1, (magnitude - 4.5) / 3.5) * progress : 0.25;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;

    const buildings = [
      { x: 18, y: 82, w: 18, d: 10, h: 42, dmg: 'ok' },
      { x: 42, y: 74, w: 20, d: 11, h: 48, dmg: 'mod' },
      { x: 68, y: 66, w: 22, d: 12, h: 52, dmg: 'severe' },
      { x: 108, y: 58, w: 26, d: 14, h: 54, dmg: 'collapse' },
      { x: 146, y: 66, w: 22, d: 12, h: 48, dmg: 'mod' },
      { x: 178, y: 74, w: 20, d: 11, h: 44, dmg: 'ok' },
      { x: 206, y: 82, w: 18, d: 10, h: 36, dmg: 'ok' },
      { x: 38, y: 102, w: 22, d: 12, h: 32, dmg: 'ok' },
      { x: 74, y: 96, w: 24, d: 13, h: 38, dmg: 'severe' },
      { x: 122, y: 104, w: 28, d: 14, h: 28, dmg: 'collapse' },
      { x: 162, y: 98, w: 22, d: 12, h: 34, dmg: 'mod' },
      { x: 196, y: 102, w: 20, d: 10, h: 28, dmg: 'ok' },
    ];

    const render = (now: number) => {
      const w = 264;
      const h = 118;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Sky + urban dusk horizon
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#64748B');
      sky.addColorStop(0.32, '#94A3B8');
      sky.addColorStop(0.45, '#1E293B');
      sky.addColorStop(1, '#0F172A');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Ground plane with seismic fault cracks
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(0, 48);
      ctx.lineTo(w, 48);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();

      // Cracked asphalt / fault lines around center collapse
      ctx.strokeStyle = '#090D16';
      ctx.lineWidth = 1.6;
      const cracks = [
        [85, 86, 118, 92, 148, 84, 178, 95],
        [102, 72, 126, 86, 134, 108],
        [68, 94, 96, 98, 120, 112],
      ];
      cracks.forEach((c) => {
        ctx.beginPath();
        ctx.moveTo(c[0], c[1]);
        for (let i = 2; i < c.length; i += 2) ctx.lineTo(c[i], c[i + 1]);
        ctx.stroke();
      });

      const jitter = active ? Math.sin(now * 0.045) * shakeRatio * 1.6 : 0;

      // Isometric shaded skyscrapers + damage tilt
      buildings.forEach((b) => {
        const isCollapse = b.dmg === 'collapse';
        const isSevere = b.dmg === 'severe';
        const effH = isCollapse ? b.h * (1 - 0.58 * shakeRatio) : b.h;
        const bx = b.x + jitter * (isCollapse || isSevere ? 1.5 : 0.4);
        const by = b.y;
        const topY = by - effH;
        const tiltX = isCollapse ? 4 * shakeRatio : isSevere ? 2 * shakeRatio : 0;

        // Front wall
        ctx.fillStyle = isCollapse ? '#7F1D1D' : isSevere ? '#7C2D12' : '#475569';
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + b.w, by);
        ctx.lineTo(bx + b.w + tiltX, topY);
        ctx.lineTo(bx + tiltX, topY);
        ctx.closePath();
        ctx.fill();

        // Right 3D side wall
        ctx.fillStyle = isCollapse ? '#450A0A' : isSevere ? '#431407' : '#1E293B';
        ctx.beginPath();
        ctx.moveTo(bx + b.w, by);
        ctx.lineTo(bx + b.w + b.d, by - 5);
        ctx.lineTo(bx + b.w + b.d + tiltX, topY - 5);
        ctx.lineTo(bx + b.w + tiltX, topY);
        ctx.closePath();
        ctx.fill();

        // Roof cap
        ctx.fillStyle = isCollapse ? '#EF4444' : isSevere ? '#F97316' : '#64748B';
        ctx.beginPath();
        ctx.moveTo(bx + tiltX, topY);
        ctx.lineTo(bx + b.w + tiltX, topY);
        ctx.lineTo(bx + b.w + b.d + tiltX, topY - 5);
        ctx.lineTo(bx + b.d + tiltX, topY - 5);
        ctx.closePath();
        ctx.fill();

        // Lit micro-windows on intact/mid buildings
        if (!isCollapse) {
          ctx.fillStyle = isSevere ? 'rgba(253,186,116,0.55)' : 'rgba(226,232,240,0.45)';
          for (let wy = topY + 5; wy < by - 4; wy += 6) {
            for (let wx = bx + tiltX + 3; wx < bx + b.w + tiltX - 3; wx += 5) {
              ctx.fillRect(wx, wy, 2.5, 3);
            }
          }
        }
      });

      // Rising dust plume / rubble cloud over central collapse zone
      const pulse = 0.85 + 0.15 * Math.sin(now * 0.004);
      const dustX = 128;
      const dustY = 66 - shakeRatio * 14;
      const dustGrad = ctx.createRadialGradient(dustX, dustY, 4, dustX, dustY, 34 * pulse);
      dustGrad.addColorStop(0, `rgba(226, 232, 240, ${0.42 + shakeRatio * 0.35})`);
      dustGrad.addColorStop(0.55, `rgba(148, 163, 184, ${0.22 + shakeRatio * 0.25})`);
      dustGrad.addColorStop(1, 'rgba(148, 163, 184, 0)');
      ctx.fillStyle = dustGrad;
      ctx.beginPath();
      ctx.arc(dustX, dustY, 36 * pulse, 0, Math.PI * 2);
      ctx.fill();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [active, magnitude, progress, shakeRatio]);

  return (
    <div className="relative h-24 w-full rounded-xl border border-white/15 overflow-hidden bg-[#090F1D]">
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div className="absolute bottom-1 left-2 right-2 flex items-center justify-between text-[9px] text-slate-200 bg-black/55 backdrop-blur-sm px-2 py-0.5 rounded">
        <span>Peak PGA: {(0.12 + shakeRatio * 0.54).toFixed(2)}g</span>
        <span className="text-red-300 font-semibold">{active ? 'Active Shaking Model' : 'Baseline City Grid'}</span>
      </div>
    </div>
  );
};

const LegendPill: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <div className="flex items-center gap-2.5">
    <span className="w-5 h-3 rounded-sm shrink-0 shadow-sm" style={{ backgroundColor: color }} />
    <span className="text-slate-200 truncate">{label}</span>
  </div>
);

const ResultRow: React.FC<{ label: string; value: string | number; valueClass?: string }> = ({
  label,
  value,
  valueClass = 'text-white font-bold',
}) => (
  <div className="flex items-center justify-between gap-2 py-0.5">
    <span className="text-slate-300">{label} :</span>
    <span className={valueClass}>{value}</span>
  </div>
);

const CompRow: React.FC<{ label: string; value: string | number; highlight?: boolean }> = ({
  label,
  value,
  highlight,
}) => (
  <div className="flex items-center justify-between text-xs py-1 border-b border-[#1E293B] last:border-0">
    <span className="text-slate-400">{label}</span>
    <span className={`font-semibold ${highlight ? 'text-red-300' : 'text-white'}`}>{value}</span>
  </div>
);
