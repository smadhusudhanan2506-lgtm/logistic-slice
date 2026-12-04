import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Globe2,
  Layers,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Truck,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { GoodsIconBadge } from './GoodsIconBadge';

export const StateIntelligencePanel: React.FC<{ stateCode: string }> = ({ stateCode }) => {
  const { refreshWorkspace, notify, workspace } = useLogiSliceStore();
  const [intel, setIntel] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);

  // Interactive operator damage simulation overrides
  const [popInput, setPopInput] = useState<number>(15000);
  const [roadDmgInput, setRoadDmgInput] = useState<number>(25);
  const [hospDisruptInput, setHospDisruptInput] = useState<number>(20);
  const [waterDisruptInput, setWaterDisruptInput] = useState<number>(30);
  const [elecDisruptInput, setElecDisruptInput] = useState<number>(25);
  const [durationInput, setDurationInput] = useState<number>(48);

  // Prep plan modal state
  const [prepPlan, setPrepPlan] = useState<any>(null);
  const [prepNote, setPrepNote] = useState('');
  const [prepBusy, setPrepBusy] = useState(false);

  const loadIntel = async () => {
    setLoading(true);
    try {
      const res = await api.intelligence.getState(stateCode);
      setIntel(res);
      const ind = res.damage_assessment?.indicators;
      if (ind) {
        setPopInput(ind.affected_population || 15000);
        setRoadDmgInput(ind.road_damage_pct || 25);
        setHospDisruptInput(ind.hospital_disruption_pct || 20);
        setWaterDisruptInput(ind.water_disruption_pct || 30);
        setElecDisruptInput(ind.electricity_disruption_pct || 25);
        setDurationInput(ind.duration_hours || 48);
      }
    } catch (e: any) {
      notify(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIntel();
  }, [stateCode, workspace?.latest_simulation?.run_code, workspace?.channels?.length]);

  const handleRecalcDamage = async () => {
    setUpdating(true);
    try {
      const res = await api.intelligence.updateDamage(stateCode, {
        affected_population: popInput,
        road_damage_pct: roadDmgInput,
        hospital_disruption_pct: hospDisruptInput,
        water_disruption_pct: waterDisruptInput,
        electricity_disruption_pct: elecDisruptInput,
        duration_hours: durationInput,
      });
      setIntel(res);
      await refreshWorkspace();
      notify('Damage assessment & dynamic Critical/Regular/Bulk allocation recalculated.');
    } catch (e: any) {
      notify(e.message);
    } finally {
      setUpdating(false);
    }
  };

  const handleClassify = async (productName: string, channel: string, urgency: string) => {
    try {
      await api.intelligence.classifyProduct({
        state_code: stateCode,
        product_name: productName,
        channel,
        urgency,
      });
      await loadIntel();
      notify(`Updated ${productName} -> Category: ${channel}, Urgency: ${urgency}`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleGeneratePrepPlan = async () => {
    setPrepBusy(true);
    try {
      const plan = await api.intelligence.generatePrepPlan(stateCode);
      setPrepPlan(plan);
      setPrepNote('');
      notify(`Advance Preparation Plan ${plan.plan_code} generated.`);
    } catch (e: any) {
      notify(e.message);
    } finally {
      setPrepBusy(false);
    }
  };

  const handleSavePrepAction = async (status: 'Approved' | 'Modified') => {
    if (!prepPlan) return;
    setPrepBusy(true);
    try {
      await api.intelligence.actOnPrepPlan(prepPlan.plan_code, {
        status,
        operator_note: prepNote || `Marked ${status} by Ops Lead`,
        updated_products: prepPlan.products,
      });
      setPrepPlan({ ...prepPlan, status });
      notify(`Preparation Plan ${prepPlan.plan_code} marked ${status}.`);
    } catch (e: any) {
      notify(e.message);
    } finally {
      setPrepBusy(false);
    }
  };

  if (loading && !intel) {
    return <div className="p-4 text-xs text-slate-400">Loading predictive damage & allocation intelligence...</div>;
  }
  if (!intel) return null;

  const dmg = intel.damage_assessment;
  const ind = dmg.indicators;
  const alloc = intel.dynamic_allocation;
  const cur = alloc.current_allocation;
  const prev = alloc.previous_allocation;
  const trade = intel.state_trade_profile;

  return (
    <div className="space-y-5">
      {/* 1. Damage Assessment + Dynamic Allocation Recalculation Card */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-orange-400" />
              Disaster Damage &amp; Dynamic Supply Allocation Engine ({dmg.state_name})
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Mode: <b className="text-amber-300">{dmg.data_mode}</b> · Impact Tier:{' '}
              <span
                className={`font-bold ${
                  dmg.overall_impact_tier === 'Extreme' || dmg.overall_impact_tier === 'Severe'
                    ? 'text-red-400'
                    : dmg.overall_impact_tier === 'High'
                    ? 'text-orange-300'
                    : 'text-emerald-300'
                }`}
              >
                {dmg.overall_impact_tier} (Score {dmg.weighted_score})
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={updating}
              onClick={handleRecalcDamage}
              className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${updating ? 'animate-spin' : ''}`} />
              Recalculate With Updated Damage
            </button>
            <button
              disabled={prepBusy}
              onClick={handleGeneratePrepPlan}
              className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold flex items-center gap-1.5 shadow"
            >
              <FileText className="w-3.5 h-3.5" />
              GENERATE ADVANCE PREPARATION PLAN
            </button>
          </div>
        </div>

        {/* 15 Damage & Loss Indicators */}
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-5 gap-2.5 text-xs">
          <IndBox label="Affected Area" value={`${ind.total_area_sq_km} km²`} />
          <IndBox label="Infra Damage" value={`${ind.infrastructure_damage_pct}%`} highlight={ind.infrastructure_damage_pct > 30} />
          <IndBox label="Damaged Buildings" value={ind.damaged_buildings.toLocaleString()} />
          <IndBox label="Bridge Damage" value={`${ind.bridge_damage_count} bridges`} highlight={ind.bridge_damage_count > 0} />
          <IndBox label="Healthcare Damage" value={`${ind.healthcare_damage_pct}%`} />
          <IndBox label="Agriculture Loss" value={`${ind.agriculture_loss_pct}%`} />
          <IndBox label="Food Disruption" value={`${ind.food_disruption_pct}%`} />
          <IndBox label="Accessibility" value={`${ind.transport_accessibility_pct}%`} />
          <IndBox label="Affected Posts" value={ind.affected_remote_posts} />
          <IndBox label="Disaster Profile" value={dmg.disaster_type} />
        </div>

        {/* Editable Simulation Damage Inputs */}
        <div className="bg-[#0E1629] border border-[#263248] rounded-xl p-3 space-y-2">
          <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-sky-400" />
            Update Field / Simulation Damage Inputs (Triggers Dynamic Critical, Regular &amp; Bulk Recalculation)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-[11px]">
            <NumInput label="Affected Pop." value={popInput} onChange={setPopInput} step={1000} />
            <NumInput label="Road Damage %" value={roadDmgInput} onChange={setRoadDmgInput} max={100} />
            <NumInput label="Hospital Disrupt %" value={hospDisruptInput} onChange={setHospDisruptInput} max={100} />
            <NumInput label="Water Disrupt %" value={waterDisruptInput} onChange={setWaterDisruptInput} max={100} />
            <NumInput label="Power Disrupt %" value={elecDisruptInput} onChange={setElecDisruptInput} max={100} />
            <NumInput label="Duration (hrs)" value={durationInput} onChange={setDurationInput} max={360} />
          </div>
        </div>

        {/* Dynamic Allocation Output: Previous vs Current + Basis + WHY explanation */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
          <div className="lg:col-span-2 bg-[#182235] border border-[#263248] rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-white flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-violet-400" />
                Dynamic Dispatch Split (Previous vs Current)
              </span>
              <span className="text-[10px] text-slate-400">{cur.basis}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <AllocDeltaBox
                label="CRITICAL"
                color="text-red-300"
                pct={cur.critical_pct}
                prevPct={prev?.critical_pct}
                qty={cur.critical_required_qty}
              />
              <AllocDeltaBox
                label="REGULAR"
                color="text-sky-300"
                pct={cur.regular_pct}
                prevPct={prev?.regular_pct}
                qty={cur.regular_required_qty}
              />
              <AllocDeltaBox
                label="BULK"
                color="text-emerald-300"
                pct={cur.bulk_pct}
                prevPct={prev?.bulk_pct}
                qty={cur.bulk_required_qty}
              />
            </div>
            <div className="text-[11px] text-slate-200 bg-[#0E1629] p-2.5 rounded-lg border border-white/10">
              <b className="text-violet-300">Why allocation changed:</b> {alloc.reason}
            </div>
          </div>

          <div className="bg-[#182235] border border-[#263248] rounded-xl p-3 space-y-2">
            <div className="font-bold text-white flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-emerald-400" />
              Dispatch Capacity &amp; Gaps
            </div>
            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between"><span className="text-slate-400">Demand Load:</span><b>{cur.total_dispatch_demand_slots} slots</b></div>
              <div className="flex justify-between"><span className="text-slate-400">Available Fleet:</span><b className="text-emerald-300">{cur.available_dispatch_capacity_slots} slots</b></div>
              <div className="flex justify-between"><span className="text-slate-400">Unmet Demand:</span><b className={cur.unmet_capacity_slots > 0 ? 'text-red-400' : 'text-emerald-400'}>{cur.unmet_capacity_slots} slots</b></div>
              {cur.additional_vehicles_needed > 0 && (
                <div className="text-[10px] text-amber-300 font-semibold pt-1">
                  Recommend +{cur.additional_vehicles_needed} additional heavy/4x4 vehicles or helicopter sorties.
                </div>
              )}
            </div>
            {dmg.missing_fields?.length > 0 && (
              <div className="text-[10px] text-amber-200/80 bg-amber-500/10 border border-amber-500/20 p-2 rounded">
                <b>Data Gaps:</b> {dmg.missing_fields[0]}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Product-Level Requirements + Independent Category vs Urgency Override */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Product-Level Quantities ({dmg.disaster_type} Profile) · Category vs Emergency Urgency
            </h3>
            <p className="text-[11px] text-slate-400">
              Classification (Critical / Regular / Bulk) and Operational Urgency are independent (e.g., Fuel can be BULK + EMERGENCY).
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#263248] text-slate-400">
                <th className="py-2 px-2">Product</th>
                <th className="py-2 px-2">Category (Admin Override)</th>
                <th className="py-2 px-2">Urgency (Separate)</th>
                <th className="py-2 px-2">Required</th>
                <th className="py-2 px-2">Avail Stock</th>
                <th className="py-2 px-2">Incoming</th>
                <th className="py-2 px-2">Shortage</th>
                <th className="py-2 px-2">Weight / Vol / Fleet</th>
              </tr>
            </thead>
            <tbody>
              {alloc.products.map((p: any) => (
                <tr key={p.product} className="border-b border-[#1E293B]">
                  <td className="py-2 px-2 font-semibold text-white flex items-center gap-2">
                    <GoodsIconBadge icon={p.icon} />
                    <span>{p.product}</span>
                  </td>
                  <td className="py-2 px-2">
                    <select
                      aria-label={`Category for ${p.product}`}
                      value={p.channel}
                      onChange={(e) => handleClassify(p.product, e.target.value, p.urgency)}
                      className="bg-[#182235] border border-[#263248] rounded px-1.5 py-0.5 text-[11px] text-white"
                    >
                      <option value="CRITICAL">CRITICAL</option>
                      <option value="REGULAR">REGULAR</option>
                      <option value="BULK">BULK</option>
                    </select>
                  </td>
                  <td className="py-2 px-2">
                    <select
                      aria-label={`Urgency for ${p.product}`}
                      value={p.urgency}
                      onChange={(e) => handleClassify(p.product, p.channel, e.target.value)}
                      className={`bg-[#182235] border border-[#263248] rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                        p.urgency === 'EMERGENCY' ? 'text-red-300' : 'text-amber-300'
                      }`}
                    >
                      <option value="EMERGENCY">EMERGENCY</option>
                      <option value="HIGH">HIGH</option>
                      <option value="STANDARD">STANDARD</option>
                      <option value="LOW">LOW</option>
                    </select>
                  </td>
                  <td className="py-2 px-2 font-semibold text-white">{p.required_qty.toLocaleString()} {p.unit}</td>
                  <td className="py-2 px-2 text-slate-200">{p.available_stock.toLocaleString()}</td>
                  <td className="py-2 px-2 text-sky-300">+{p.incoming_qty}</td>
                  <td className="py-2 px-2 font-bold text-red-300">{p.shortage_qty.toLocaleString()}</td>
                  <td className="py-2 px-2 text-[10px] text-slate-300">
                    {p.weight_kg.toLocaleString()} kg · {p.volume_m3} m³ · <b>{p.vehicles_needed} veh</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Cross-Border Emergency Assistance Comparison + State-Wise Trade Info + Risk Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-sky-400" />
            Emergency Assistance: Domestic vs Neighbouring Countries
          </h3>
          <div className="space-y-2 text-xs max-h-64 overflow-y-auto pr-1">
            {intel.emergency_sourcing.map((src: any) => (
              <div key={src.country_code} className="p-2.5 rounded-lg bg-[#182235] border border-[#263248] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">
                    {src.flag} {src.country_name} ({src.gateway})
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      src.feasibility.startsWith('Feasible')
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-red-500/20 text-red-300'
                    }`}
                  >
                    {src.feasibility}
                  </span>
                </div>
                <div className="text-[11px] text-slate-300">
                  Border: {src.border_status} · Customs: {src.customs_status} · Permissions: {src.emergency_permissions}
                </div>
                <div className="text-[10px] text-sky-300">
                  Domestic Alternative: <b>{src.domestic_alternative}</b>
                  {src.estimated_delivery_hours ? ` · Foreign ETA: ${src.estimated_delivery_hours}h (${src.distance_km} km)` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* State-Wise Trade Breakdown + Risk Alerts */}
        <div className="space-y-4">
          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-2 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              State Trade &amp; Import Dependency Profile ({stateCode})
            </h3>
            {!trade.configured ? (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200">
                {trade.note}
              </div>
            ) : (
              <div className="space-y-1.5 text-[11px]">
                <div><b className="text-emerald-300">Produced:</b> <span className="text-slate-200">{trade.produced.join(', ')}</span></div>
                <div><b className="text-sky-300">Exported (Not Shortage Risk):</b> <span className="text-slate-200">{trade.exported.join(', ')}</span></div>
                <div><b className="text-orange-300">Imported / Verified Dependency:</b> <span className="text-white">{trade.verified_import_dependency.join(', ')}</span></div>
                <div><b className="text-violet-300">Transit Goods:</b> <span className="text-slate-300">{trade.transit_goods.join(', ')}</span></div>
              </div>
            )}
          </div>

          <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-2 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-red-400" />
              Risk-Based Alerts (RED / ORANGE / YELLOW / GREEN)
            </h3>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {intel.risk_alerts.map((al: any, i: number) => (
                <div
                  key={i}
                  className={`p-2 rounded-lg border text-[11px] flex items-start gap-2 ${
                    al.tier === 'RED'
                      ? 'bg-red-950/50 border-red-500/40 text-red-200'
                      : al.tier === 'ORANGE'
                      ? 'bg-orange-950/50 border-orange-500/40 text-orange-200'
                      : al.tier === 'YELLOW'
                      ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                      : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                  }`}
                >
                  <GoodsIconBadge icon={al.icon} className="w-4 h-4 mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="font-bold">[{al.label}] {al.product} — ETA Shortage: {al.estimated_shortage_date}</div>
                    <div className="text-[10px] opacity-90">{al.reason} {al.recommended_action}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Interactive Advance Preparation Plan Modal */}
      {prepPlan && (
        <div className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0F172A] border border-emerald-500/40 rounded-2xl max-w-4xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-white flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Advance Preparation Plan — {prepPlan.state_name} ({prepPlan.plan_code})
                </div>
                <div className="text-[11px] text-slate-400">
                  {prepPlan.scenario_summary} · Status: <b className="text-emerald-300">{prepPlan.status}</b>
                </div>
              </div>
              <button onClick={() => setPrepPlan(null)} className="text-slate-400 hover:text-white p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <IndBox label="Affected Districts" value={(prepPlan.affected_districts || []).slice(0, 2).join(', ') || 'All'} />
                <IndBox label="Affected Posts" value={(prepPlan.affected_remote_posts || []).length} />
                <IndBox label="Critical / Reg / Bulk" value={`${prepPlan.dynamic_allocation?.critical_pct}% / ${prepPlan.dynamic_allocation?.regular_pct}% / ${prepPlan.dynamic_allocation?.bulk_pct}%`} />
                <IndBox label="Blocked Segments" value={(prepPlan.blocked_segments || []).length} />
              </div>

              <div className="p-3 rounded-xl bg-[#1E293B] border border-white/10 text-[11px] text-slate-200">
                <b>Allocation Rationale:</b> {prepPlan.allocation_reason}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="py-1.5 px-2">Product</th>
                      <th className="py-1.5 px-2">Category</th>
                      <th className="py-1.5 px-2">Req Qty (Editable)</th>
                      <th className="py-1.5 px-2">Shortage</th>
                      <th className="py-1.5 px-2">Vehicles</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prepPlan.products.map((item: any, idx: number) => (
                      <tr key={item.product} className="border-b border-white/5">
                        <td className="py-1.5 px-2 font-semibold text-white">{item.product}</td>
                        <td className="py-1.5 px-2">{item.channel} ({item.urgency})</td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            value={item.required_qty}
                            onChange={(e) => {
                              const next = [...prepPlan.products];
                              next[idx] = { ...item, required_qty: Number(e.target.value) };
                              setPrepPlan({ ...prepPlan, products: next });
                            }}
                            className="w-24 bg-[#0B1120] border border-white/15 rounded px-2 py-0.5 text-white"
                          />{' '}
                          {item.unit}
                        </td>
                        <td className="py-1.5 px-2 text-red-300 font-semibold">{item.shortage_qty}</td>
                        <td className="py-1.5 px-2 text-slate-300">{item.vehicles_needed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Operator Approval / Modification Note</label>
                <input
                  type="text"
                  value={prepNote}
                  onChange={(e) => setPrepNote(e.target.value)}
                  placeholder="Enter pre-positioning approval or vehicle dispatch instructions..."
                  className="w-full bg-[#0B1120] border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white"
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-white/10 bg-[#0B1120] flex flex-wrap items-center justify-between gap-2">
              <a
                href={api.intelligence.prepPlanPdfUrl(prepPlan.plan_code)}
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export Plan PDF
              </a>
              <div className="flex items-center gap-2">
                <button
                  disabled={prepBusy}
                  onClick={() => handleSavePrepAction('Modified')}
                  className="px-3.5 py-2 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-200 text-xs font-semibold"
                >
                  Save Modified Quantities
                </button>
                <button
                  disabled={prepBusy}
                  onClick={() => handleSavePrepAction('Approved')}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  Approve Preparation Plan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const IndBox: React.FC<{ label: string; value: string | number; highlight?: boolean }> = ({
  label,
  value,
  highlight,
}) => (
  <div className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2">
    <div className="text-[10px] text-slate-400 truncate">{label}</div>
    <div className={`text-xs font-bold mt-0.5 truncate ${highlight ? 'text-red-300' : 'text-white'}`}>{value}</div>
  </div>
);

const NumInput: React.FC<{
  label: string;
  value: number;
  onChange: (v: number) => void;
  max?: number;
  step?: number;
}> = ({ label, value, onChange, max, step = 1 }) => (
  <label className="block">
    <span className="text-[10px] text-slate-400 block mb-0.5">{label}</span>
    <input
      type="number"
      min={0}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1 text-xs text-white"
    />
  </label>
);

const AllocDeltaBox: React.FC<{
  label: string;
  color: string;
  pct: number;
  prevPct?: number;
  qty: number;
}> = ({ label, color, pct, prevPct, qty }) => {
  const delta = prevPct !== undefined ? Number((pct - prevPct).toFixed(1)) : null;
  return (
    <div className="bg-[#0E1629] border border-[#263248] rounded-lg p-2.5">
      <div className={`text-[10px] font-bold ${color}`}>{label}</div>
      <div className="text-base font-black text-white">
        {pct}%{' '}
        {delta !== null && delta !== 0 && (
          <span className={`text-[10px] font-semibold ${delta > 0 ? 'text-amber-300' : 'text-slate-400'}`}>
            ({delta > 0 ? `+${delta}%` : `${delta}%`})
          </span>
        )}
      </div>
      <div className="text-[10px] text-slate-400">{qty.toLocaleString()} units req</div>
    </div>
  );
};
