import React, { useEffect, useState } from 'react';
import { Flame, RotateCcw, ShieldAlert, ShieldBan } from 'lucide-react';
import { useLogiSliceStore } from '../../store/useLogiSliceStore';
import { InternationalGisMap } from '../../components/InternationalGisMap';
import { api } from '../../api/client';

export const BlockadeSimulatorPage: React.FC = () => {
  const { crossBorderData, loadCrossBorder, refreshWorkspace, notify } = useLogiSliceStore();

  const [selectedCountries, setSelectedCountries] = useState<string[]>(['Bangladesh']);
  const [scope, setScope] = useState<'entire' | 'gateway' | 'corridor' | 'category' | 'product'>('entire');
  const [targetFilter, setTargetFilter] = useState('');
  const [disruptionMode, setDisruptionMode] = useState<'Full' | 'Partial' | 'Corridor' | 'Product'>('Full');
  const [partialPct, setPartialPct] = useState(50);
  const [durationDays, setDurationDays] = useState(20);
  const [delayDays, setDelayDays] = useState(5);
  const [combineDisasterState, setCombineDisasterState] = useState('');
  const [combineDisasterType, setCombineDisasterType] = useState('Flood');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!crossBorderData) loadCrossBorder();
  }, [crossBorderData, loadCrossBorder]);

  const toggleCountry = (name: string) => {
    setSelectedCountries((prev) =>
      prev.includes(name) ? (prev.length > 1 ? prev.filter((x) => x !== name) : prev) : [...prev, name]
    );
  };

  const handleSimulate = async () => {
    setBusy(true);
    try {
      let totalDeps = 0;
      const statesSet = new Set<string>();
      for (const countryName of selectedCountries) {
        const res = await api.crossBorder.simulateBlockade({
          country_name: countryName,
          scope,
          target_filter: targetFilter,
          disruption_mode: disruptionMode,
          partial_reduction_pct: partialPct,
          duration_days: durationDays,
          replenishment_delay_days: delayDays,
        });
        totalDeps += res.matched_dependencies;
        (res.affected_states || []).forEach((s: string) => statesSet.add(s));
      }

      if (combineDisasterState) {
        await api.simulateDisaster(combineDisasterState, {
          disaster_type: combineDisasterType,
          intensity: 4.0,
          radius_km: 32,
          scenario_name: `Combined ${combineDisasterType} + Cross-Border Blockade`,
        });
      }

      await refreshWorkspace();
      notify(
        `Simulated interruption for ${selectedCountries.join(', ')}: ${totalDeps} configured dependencies affected across ${Array.from(statesSet).join(', ') || '0 states'}.`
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
      await api.crossBorder.resetBlockade();
      if (combineDisasterState) {
        await api.resetSimulation(combineDisasterState);
      }
      await refreshWorkspace();
      notify('Restored NORMAL CROSS-BORDER SUPPLY SCENARIO and original country map appearance.');
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  const matchingCorridors = Array.from(
    new Set(
      (crossBorderData?.gateways || [])
        .filter((g: any) => selectedCountries.includes(g.country_name))
        .map((g: any) => g.corridor_name)
    )
  ) as string[];

  const matchingProducts = Array.from(
    new Set(
      (crossBorderData?.dependencies || [])
        .filter((d: any) => selectedCountries.includes(d.supplier_country))
        .map((d: any) => d.product_name)
    )
  ) as string[];

  return (
    <div className="flex flex-col lg:flex-row h-full overflow-hidden">
      {/* Left Control Panel */}
      <div className="w-full lg:w-88 xl:w-96 bg-[#111827] border-b lg:border-b-0 lg:border-r border-[#263248] p-4 overflow-y-auto space-y-4 shrink-0">
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/40 text-amber-200 text-[11px] font-semibold flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            PLANNING SIMULATION ONLY — Monochrome country styling indicates a simulated logistics interruption, not a real border closure.
          </span>
        </div>

        <div>
          <h1 className="text-sm font-bold text-white flex items-center gap-2">
            <ShieldBan className="w-4 h-4 text-red-400" />
            Cross-Border Supply Disruption Simulator
          </h1>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Current Mode:{' '}
            <b className={crossBorderData?.is_normal_mode ? 'text-emerald-300' : 'text-red-300'}>
              {crossBorderData?.scenario_mode || 'NORMAL'}
            </b>
          </div>
        </div>

        {/* Multi-Country Checkboxes */}
        <div className="space-y-1.5 text-xs">
          <label className="text-slate-300 font-semibold block">
            Select Supplier Country / Countries (Simultaneous Supported)
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {['Bangladesh', 'Bhutan', 'China', 'Myanmar', 'Nepal'].map((name) => {
              const checked = selectedCountries.includes(name);
              const isBlockedNow = crossBorderData?.countries?.find((c: any) => c.name === name)?.is_blocked;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggleCountry(name)}
                  className={`px-2.5 py-2 rounded-lg border text-left text-xs flex items-center justify-between ${
                    checked
                      ? 'bg-red-600/20 border-red-500/50 text-white font-semibold'
                      : 'bg-[#182235] border-[#263248] text-slate-300'
                  }`}
                >
                  <span>{name}</span>
                  {isBlockedNow && <span className="w-2 h-2 rounded-full bg-red-500" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Disruption Scope</label>
            <select
              value={scope}
              onChange={(e) => {
                setScope(e.target.value as any);
                setTargetFilter('');
              }}
              className="w-full bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2 text-white"
            >
              <option value="entire">Entire Configured Country Supply</option>
              <option value="corridor">Specific Trade Corridor</option>
              <option value="gateway">Specific Border Crossing</option>
              <option value="category">Specific Product Category</option>
              <option value="product">Specific Product</option>
            </select>
          </div>

          {scope !== 'entire' && (
            <div>
              <label className="block text-slate-400 mb-1">Target {scope}</label>
              {scope === 'corridor' || scope === 'gateway' ? (
                <select
                  value={targetFilter}
                  onChange={(e) => setTargetFilter(e.target.value)}
                  className="w-full bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2 text-white"
                >
                  <option value="">-- Select Corridor --</option>
                  {matchingCorridors.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              ) : scope === 'product' ? (
                <select
                  value={targetFilter}
                  onChange={(e) => setTargetFilter(e.target.value)}
                  className="w-full bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2 text-white"
                >
                  <option value="">-- Select Product --</option>
                  {matchingProducts.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              ) : (
                <input
                  value={targetFilter}
                  onChange={(e) => setTargetFilter(e.target.value)}
                  placeholder="e.g. Medicine, Food, Fuel..."
                  className="w-full bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
                />
              )}
            </div>
          )}

          <div>
            <label className="block text-slate-400 mb-1">Interruption Mode</label>
            <select
              value={disruptionMode}
              onChange={(e) => setDisruptionMode(e.target.value as any)}
              className="w-full bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2 text-white"
            >
              <option value="Full">Full Interruption (100% Stop)</option>
              <option value="Partial">Partial Supply Reduction</option>
              <option value="Corridor">Corridor-Specific Closure</option>
              <option value="Product">Product-Specific Interruption</option>
            </select>
          </div>

          {disruptionMode === 'Partial' && (
            <div>
              <div className="flex justify-between text-slate-400 mb-1">
                <span>Supply Reduction</span>
                <span className="text-white font-semibold">{partialPct}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={90}
                step={5}
                value={partialPct}
                onChange={(e) => setPartialPct(Number(e.target.value))}
                className="w-full accent-orange-500"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-400 mb-1">Duration (days)</label>
              <input
                type="number"
                min={1}
                max={180}
                value={durationDays}
                onChange={(e) => setDurationDays(Number(e.target.value))}
                className="w-full bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Replenish Delay (d)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={delayDays}
                onChange={(e) => setDelayDays(Number(e.target.value))}
                className="w-full bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
              />
            </div>
          </div>

          {/* Combined Domestic Hazard Option */}
          <div className="p-2.5 rounded-lg bg-[#182235] border border-[#263248] space-y-2">
            <div className="text-[11px] font-semibold text-orange-300 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5" />
              Optional: Combine with Domestic Hazard
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={combineDisasterState}
                onChange={(e) => setCombineDisasterState(e.target.value)}
                className="bg-[#0E1629] border border-[#263248] rounded px-2 py-1 text-white"
              >
                <option value="">No Domestic Hazard</option>
                {['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].map((c) => (
                  <option key={c} value={c}>Combine in {c}</option>
                ))}
              </select>
              <select
                value={combineDisasterType}
                onChange={(e) => setCombineDisasterType(e.target.value)}
                disabled={!combineDisasterState}
                className="bg-[#0E1629] border border-[#263248] rounded px-2 py-1 text-white disabled:opacity-40"
              >
                <option value="Flood">Flood</option>
                <option value="Landslide">Landslide</option>
                <option value="Earthquake">Earthquake</option>
                <option value="Heavy Rainfall">Heavy Rainfall</option>
              </select>
            </div>
          </div>

          <button
            disabled={busy}
            onClick={handleSimulate}
            className="w-full py-2.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold tracking-wide flex items-center justify-center gap-2 shadow-lg"
          >
            <ShieldBan className="w-4 h-4" />
            {busy ? 'SIMULATING...' : 'SIMULATE SUPPLY INTERRUPTION'}
          </button>

          <button
            disabled={busy}
            onClick={handleReset}
            className="w-full py-2 rounded-lg bg-[#182235] hover:bg-[#22304A] border border-[#263248] text-slate-200 font-medium flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Normal Cross-Border Supply
          </button>
        </div>

        {(crossBorderData?.active_blockades || []).length > 0 && (
          <div className="bg-[#182235] border border-red-500/30 rounded-lg p-3 space-y-1.5 text-xs">
            <div className="font-bold text-red-300">Active Simulated Interruptions</div>
            {crossBorderData.active_blockades.map((b: any) => (
              <div key={b.scenario_code} className="text-[11px] text-slate-300 flex justify-between">
                <span>{b.country_name} ({b.disruption_mode})</span>
                <span className="text-slate-400">{b.duration_days}d + {b.replenishment_delay_days}d</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Live International GIS Map */}
      <div className="flex-1 min-w-0 h-full">
        <InternationalGisMap />
      </div>
    </div>
  );
};
