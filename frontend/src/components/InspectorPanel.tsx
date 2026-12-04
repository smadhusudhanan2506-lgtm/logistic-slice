import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Layers,
  MapPin,
  Navigation,
  Route as RouteIcon,
  Scissors,
  Truck,
  X,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';

export const InspectorPanel: React.FC = () => {
  const {
    workspace,
    inspected,
    setInspected,
    selectedStateCode,
    refreshWorkspace,
    notify,
    setRouteSegmentationMode,
    setSelectedSegmentForSplit,
    setActivePage,
    setHighlightedShipmentId,
  } = useLogiSliceStore();

  const [multimodal, setMultimodal] = useState<any>(null);
  const [loadingMm, setLoadingMm] = useState(false);
  const [overrideStatus, setOverrideStatus] = useState('Blocked');
  const [sliceSupplyDetail, setSliceSupplyDetail] = useState<any>(null);
  const [showAllocate, setShowAllocate] = useState(false);
  const [allocChannel, setAllocChannel] = useState('CRITICAL');
  const [allocDepot, setAllocDepot] = useState('');
  const [allocQty, setAllocQty] = useState(50);

  useEffect(() => {
    setMultimodal(null);
    setSliceSupplyDetail(null);
    setShowAllocate(false);
    if (inspected?.kind === 'destination') {
      setLoadingMm(true);
      api
        .getMultimodalRoutes(selectedStateCode, inspected.id, 'Critical')
        .then((res) => setMultimodal(res))
        .catch(() => setMultimodal(null))
        .finally(() => setLoadingMm(false));
    } else if (inspected?.kind === 'slice') {
      api.supplySlicing
        .getSlice(inspected.id)
        .then((res) => {
          setSliceSupplyDetail(res);
          const keys = Object.keys(res.channels || {});
          if (keys.length) setAllocChannel(keys[0]);
        })
        .catch(() => setSliceSupplyDetail(null));
    }
  }, [inspected, selectedStateCode]);

  if (!inspected || !workspace) return null;

  const closePanel = () => setInspected(null);

  // 1. SLICE SUPPLY INSPECTOR
  if (inspected.kind === 'slice') {
    const sl = workspace.slices.find((s) => s.slice_id === inspected.id);
    if (!sl) return null;
    const connectedSegs = workspace.segments.filter((sg) =>
      (sg.connected_slices || []).includes(sl.slice_id)
    );
    const channels = sliceSupplyDetail?.channels || {};
    const channelKeys = ['CRITICAL', 'REGULAR', 'BULK'].filter((k) => Boolean(channels[k]));

    const handleAllocate = async (e: React.FormEvent) => {
      e.preventDefault();
      const dep = allocDepot || workspace.depots[0]?.depot_id;
      if (!dep) return;
      try {
        await api.supplySlicing.allocate(sl.slice_id, {
          channel: allocChannel,
          depot_id: dep,
          quantity: allocQty,
        });
        const updated = await api.supplySlicing.getSlice(sl.slice_id);
        setSliceSupplyDetail(updated);
        setShowAllocate(false);
        await refreshWorkspace();
        notify(`Allocated ${allocQty} ${allocChannel} units from ${dep} to ${sl.slice_id}.`);
      } catch (err: any) {
        notify(err.message);
      }
    };

    const handleFindAlt = async () => {
      const targetCh = channelKeys[0] || 'CRITICAL';
      try {
        const res = await api.supplySlicing.findAltDepot(sl.slice_id, targetCh);
        const updated = await api.supplySlicing.getSlice(sl.slice_id);
        setSliceSupplyDetail(updated);
        await refreshWorkspace();
        const best = res.alternatives?.[0];
        notify(
          best
            ? `Alternative depot found: ${best.depot_name} (${best.distance_km} km, ~${best.estimated_time_min} min).`
            : 'Evaluated alternative depots.'
        );
      } catch (err: any) {
        notify(err.message);
      }
    };

    const handleRecalcSlice = async () => {
      try {
        await api.supplySlicing.recalculate(selectedStateCode);
        const updated = await api.supplySlicing.getSlice(sl.slice_id);
        setSliceSupplyDetail(updated);
        await refreshWorkspace();
        notify(`Recalculated Critical, Regular & Bulk allocations for ${workspace.state.name}.`);
      } catch (err: any) {
        notify(err.message);
      }
    };

    const handleElevatePriority = async (ch: string, currentPrio: string) => {
      const nextPrio = currentPrio === 'Critical' ? 'Standard' : 'Critical';
      try {
        await api.supplySlicing.setPriority(sl.slice_id, ch, nextPrio);
        const updated = await api.supplySlicing.getSlice(sl.slice_id);
        setSliceSupplyDetail(updated);
        await refreshWorkspace();
        notify(`${sl.slice_id} ${ch} priority updated to ${nextPrio}.`);
      } catch (err: any) {
        notify(err.message);
      }
    };

    return (
      <div className="w-88 lg:w-[26rem] bg-[#111827] border-l border-[#263248] flex flex-col h-full overflow-hidden shrink-0">
        <div className="p-3.5 border-b border-[#263248] flex items-center justify-between bg-[#0E1629]">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-violet-400" />
            <div>
              <div className="text-sm font-bold text-white">Slice Supply Inspector</div>
              <div className="text-xs text-violet-300 font-mono">{sl.slice_id}</div>
            </div>
          </div>
          <button onClick={closePanel} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 overflow-y-auto space-y-3.5 text-xs">
          {/* Status Banner */}
          <div
            className={`p-3 rounded-lg border ${
              sl.impact_status === 'Fully Affected'
                ? 'bg-red-500/10 border-red-500/40 text-red-200'
                : sl.impact_status === 'Partially Affected'
                ? 'bg-orange-500/10 border-orange-500/40 text-orange-200'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
            }`}
          >
            <div className="flex items-center justify-between font-bold text-sm">
              <span>{sl.impact_status}</span>
              <span>{sl.affected_percentage}% overlap</span>
            </div>
            {sl.impact_reason && <div className="text-xs mt-1 opacity-90">{sl.impact_reason}</div>}
          </div>

          {/* Geo Details */}
          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
            <div className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-1">
              Geographical Details
            </div>
            <Row label="State / District" value={`${workspace.state.name} · ${sl.district_name}`} />
            <Row label="Area / Pop. Demand" value={`${sl.area_sq_km} km² · ${sl.population_demand.toLocaleString()}`} />
            <Row label="Supported Destinations" value={(sliceSupplyDetail?.supported_destinations || []).join(', ') || 'Area Coverage'} />
            <Row label="Risk / Accessibility" value={`${sl.risk_level} · ${sl.transport_connectivity}`} />
            <Row label="Active Channels" value={channelKeys.join(' + ') || 'Loading...'} />
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setShowAllocate((v) => !v)}
              className="py-2 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              Allocate Goods
            </button>
            <button
              onClick={handleFindAlt}
              className="py-2 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
            >
              Find Alt Depot
            </button>
            <button
              onClick={handleRecalcSlice}
              className="py-2 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold"
            >
              Recalculate Supply
            </button>
            <button
              onClick={() => {
                const shp = sliceSupplyDetail?.shipments?.[0];
                if (shp) setHighlightedShipmentId(shp.shipment_id);
                setActivePage('shipments');
              }}
              className="py-2 px-2.5 rounded-lg bg-[#182235] hover:bg-[#22304A] border border-[#263248] text-slate-100 font-semibold"
            >
              View Shipment
            </button>
          </div>

          {/* Inline Allocate Goods Form */}
          {showAllocate && (
            <form onSubmit={handleAllocate} className="bg-[#0E1629] border border-emerald-500/40 rounded-lg p-3 space-y-2">
              <div className="font-bold text-emerald-300">Confirm Goods Allocation to {sl.slice_id}</div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={allocChannel}
                  onChange={(e) => setAllocChannel(e.target.value)}
                  className="bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
                >
                  {channelKeys.map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={allocQty}
                  onChange={(e) => setAllocQty(Number(e.target.value))}
                  className="bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
                />
              </div>
              <select
                value={allocDepot || workspace.depots[0]?.depot_id}
                onChange={(e) => setAllocDepot(e.target.value)}
                className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
              >
                {workspace.depots.map((d) => (
                  <option key={d.depot_id} value={d.depot_id}>
                    {d.name} (Avail: {d.available_stock})
                  </option>
                ))}
              </select>
              <button type="submit" className="w-full py-1.5 rounded bg-emerald-600 text-white font-bold">
                Confirm & Create Shipment
              </button>
            </form>
          )}

          {/* Demand & Inventory Summary */}
          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
            <div className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-1">
              Demand &amp; Inventory (Synthetic)
            </div>
            <Row label="Critical Demand" value={`${sl.critical_demand} units`} />
            <Row label="Regular Demand" value={`${sl.regular_demand} units`} />
            <Row label="Bulk Demand" value={`${sl.bulk_demand} units`} />
            <Row label="Available Stock" value={`${sl.available_stock} units`} />
            <Row label="Stock Coverage" value={`${sl.stock_coverage_days} days`} />
            <Row label="Primary Depot" value={sl.primary_depot_name || sl.primary_depot_id || 'N/A'} />
            <Row label="Alternative Depot" value={sl.alternative_depot_name || sl.alternative_depot_id || 'N/A'} />
          </div>

          {/* Connected Segments */}
          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3">
            <div className="text-xs font-semibold text-slate-200 uppercase tracking-wider mb-2">
              Connected Transport Segments ({connectedSegs.length})
            </div>
            {connectedSegs.length === 0 ? (
              <div className="text-xs text-slate-400">No direct corridor segments intersect this slice.</div>
            ) : (
              <div className="space-y-1.5">
                {connectedSegs.map((sg) => (
                  <button
                    key={sg.segment_id}
                    onClick={() => setInspected({ kind: 'segment', id: sg.segment_id })}
                    className="w-full text-left p-2 rounded bg-[#0E1629] hover:bg-slate-800 border border-[#263248] flex items-center justify-between"
                  >
                    <span className="truncate text-slate-200">{sg.name}</span>
                    <span
                      className={`text-xs px-1.5 py-0.5 rounded font-semibold ${
                        sg.current_status === 'Blocked'
                          ? 'bg-red-500/20 text-red-300'
                          : sg.current_status === 'Open'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-orange-500/20 text-orange-300'
                      }`}
                    >
                      {sg.current_status}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 2. TRANSPORT SEGMENT INSPECTOR
  if (inspected.kind === 'segment') {
    const seg = workspace.segments.find((s) => s.segment_id === inspected.id);
    if (!seg) return null;

    const handleSplit = async () => {
      try {
        await api.splitSegment(seg.segment_id, 4);
        setRouteSegmentationMode(true);
        setSelectedSegmentForSplit(seg.segment_id);
        await refreshWorkspace();
        notify(`Segmented ${seg.segment_id} into 4 inspectable sub-segments.`);
      } catch (e: any) {
        notify(e.message);
      }
    };

    const handleOverride = async () => {
      try {
        await api.overrideSegmentStatus(
          seg.segment_id,
          overrideStatus,
          `Operator set ${seg.segment_id} to ${overrideStatus}`
        );
        await api.recalculateSupplyChain(selectedStateCode);
        await refreshWorkspace();
        notify(`Segment ${seg.segment_id} updated to ${overrideStatus}; supply plan recalculated.`);
      } catch (e: any) {
        notify(e.message);
      }
    };

    return (
      <div className="w-80 lg:w-96 bg-[#111827] border-l border-[#263248] flex flex-col h-full overflow-hidden shrink-0">
        <div className="p-3.5 border-b border-[#263248] flex items-center justify-between bg-[#0E1629]">
          <div className="flex items-center gap-2">
            <RouteIcon className="w-4 h-4 text-blue-400" />
            <div>
              <div className="text-xs font-bold text-white">Transport Segment Inspector</div>
              <div className="text-[11px] text-blue-300 font-mono">{seg.segment_id}</div>
            </div>
          </div>
          <button onClick={closePanel} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 overflow-y-auto space-y-3.5 text-xs">
          <div
            className={`p-2.5 rounded-lg border ${
              seg.current_status === 'Blocked'
                ? 'bg-red-500/10 border-red-500/40 text-red-200'
                : seg.current_status === 'Open'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : 'bg-orange-500/10 border-orange-500/40 text-orange-200'
            }`}
          >
            <div className="font-semibold">
              Status: {seg.current_status} ({seg.disaster_intersection_status})
            </div>
            <div className="text-[11px] mt-1">{seg.status_reason}</div>
          </div>

          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
            <Row label="Corridor" value={seg.name} />
            <Row label="From" value={seg.start_location} />
            <Row label="To" value={seg.end_location} />
            <Row label="Type / Mode" value={`${seg.road_type} (${seg.transport_mode})`} />
            <Row label="Length" value={`${seg.length_km} km`} />
            <Row label="Travel Time" value={`${seg.estimated_travel_time_min} min (base ${seg.base_travel_time_min})`} />
            <Row label="Max Payload" value={`${seg.max_payload_tons} tons`} />
            <Row label="Risk Level" value={seg.risk_level} />
            <Row label="Connected Slices" value={(seg.connected_slices || []).join(', ') || 'None'} />
          </div>

          {/* Sub-segment breakdown */}
          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-300 uppercase">
                Route Segmentation ({seg.sub_segments?.length || 0} parts)
              </span>
              <button
                onClick={handleSplit}
                className="flex items-center gap-1 px-2 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-[11px]"
              >
                <Scissors className="w-3 h-3" /> Split 4x
              </button>
            </div>
            <div className="space-y-1.5">
              {(seg.sub_segments || []).map((sub) => (
                <div
                  key={sub.sub_id}
                  className="p-2 rounded bg-[#0E1629] border border-[#263248] flex items-center justify-between"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-[11px] font-mono text-blue-300">{sub.sub_id}</div>
                    <div className="text-[10px] text-slate-400 truncate">{sub.label}</div>
                  </div>
                  <span className="text-[10px] text-slate-300 shrink-0">
                    {sub.length_km} km · {sub.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Operator Override */}
          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-2">
            <div className="text-[11px] font-semibold text-slate-300 uppercase">
              Simulate Segment Failure / Status
            </div>
            <div className="flex gap-2">
              <select
                value={overrideStatus}
                onChange={(e) => setOverrideStatus(e.target.value)}
                className="flex-1 bg-[#0E1629] border border-[#263248] rounded px-2 py-1.5 text-xs text-white"
              >
                <option value="Open">Open</option>
                <option value="Partially Accessible">Partially Accessible</option>
                <option value="High Risk">High Risk</option>
                <option value="Blocked">Blocked</option>
                <option value="Unknown">Unknown</option>
              </select>
              <button
                onClick={handleOverride}
                className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. DEPOT INSPECTOR
  if (inspected.kind === 'depot') {
    const dep = workspace.depots.find((d) => d.depot_id === inspected.id);
    if (!dep) return null;
    const serviceable = workspace.slices.filter(
      (s) => s.primary_depot_id === dep.depot_id || s.alternative_depot_id === dep.depot_id
    );

    return (
      <div className="w-80 lg:w-96 bg-[#111827] border-l border-[#263248] flex flex-col h-full overflow-hidden shrink-0">
        <div className="p-3.5 border-b border-[#263248] flex items-center justify-between bg-[#0E1629]">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-xs font-bold text-white">Depot / Hub Inspector</div>
              <div className="text-[11px] text-emerald-300 font-mono">{dep.depot_id}</div>
            </div>
          </div>
          <button onClick={closePanel} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 overflow-y-auto space-y-3.5 text-xs">
          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
            <Row label="Facility Name" value={dep.name} />
            <Row label="Facility Type" value={dep.facility_type} />
            <Row label="Operational Status" value={dep.operational_status} />
            <Row label="Available Stock" value={`${dep.available_stock} / ${dep.storage_capacity}`} />
            <Row label="Reserved Stock" value={`${dep.reserved_stock} units`} />
            <Row label="Replenishment" value={dep.replenishment_status} />
            <Row label="Goods Categories" value={dep.goods_categories.join(', ')} />
          </div>

          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3">
            <div className="text-[11px] font-semibold text-slate-300 uppercase mb-2">
              Serviceable Slices ({serviceable.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {serviceable.slice(0, 18).map((sl) => (
                <button
                  key={sl.slice_id}
                  onClick={() => setInspected({ kind: 'slice', id: sl.slice_id })}
                  className="px-2 py-1 rounded bg-[#0E1629] border border-[#263248] hover:border-blue-500 text-[11px] text-slate-200"
                >
                  {sl.slice_id}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 4. DESTINATION INSPECTOR (WITH MULTI-MODAL OPTIONS)
  if (inspected.kind === 'destination') {
    const dst = workspace.destinations.find((d) => d.destination_id === inspected.id);
    if (!dst) return null;

    return (
      <div className="w-80 lg:w-96 bg-[#111827] border-l border-[#263248] flex flex-col h-full overflow-hidden shrink-0">
        <div className="p-3.5 border-b border-[#263248] flex items-center justify-between bg-[#0E1629]">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-amber-400" />
            <div>
              <div className="text-xs font-bold text-white">Destination Inspector</div>
              <div className="text-[11px] text-amber-300 font-mono">{dst.destination_id}</div>
            </div>
          </div>
          <button onClick={closePanel} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 overflow-y-auto space-y-3.5 text-xs">
          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
            <Row label="Destination" value={dst.name} />
            <Row label="Type / Tier" value={`${dst.destination_type} (${dst.priority_tier})`} />
            <Row label="Assigned Slice" value={dst.slice_id || 'N/A'} />
            <Row label="Connectivity" value={dst.connectivity_status} highlight={dst.connectivity_status !== 'Connected'} />
            <Row label="Fulfilment" value={`${dst.fulfilment_pct}%`} />
            <Row label="Pop. Served" value={dst.population_served.toLocaleString()} />
            <Row label="Primary Depot" value={dst.primary_depot_id || 'N/A'} />
            <Row label="Helipad / Water" value={`${dst.helipad_available ? 'Helipad Yes' : 'No Helipad'} · ${dst.waterway_access ? 'Waterway Yes' : 'No Water'}`} />
          </div>

          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-2">
            <div className="text-[11px] font-semibold text-slate-300 uppercase">
              Multi-Modal Route Comparison (NetworkX)
            </div>
            {loadingMm ? (
              <div className="text-slate-400 py-2">Evaluating feasible corridors...</div>
            ) : multimodal?.options?.length ? (
              <div className="space-y-2">
                {multimodal.options.map((opt: any, idx: number) => (
                  <div
                    key={idx}
                    className={`p-2 rounded border ${
                      idx === 0
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : 'bg-[#0E1629] border-[#263248]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-100">
                      <span>{opt.option_label}</span>
                      {idx === 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          Recommended
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-1">
                      From <span className="text-blue-300">{opt.depot_name}</span> ·{' '}
                      {opt.distance_km} km · ~{opt.estimated_time_min} min
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Path: {opt.node_sequence.join(' → ')}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-red-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>No verified surface or air corridor currently open.</span>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 5. SHIPMENT INSPECTOR
  if (inspected.kind === 'shipment') {
    const shp = workspace.shipments.find((s) => s.shipment_id === inspected.id);
    if (!shp) return null;

    return (
      <div className="w-80 lg:w-96 bg-[#111827] border-l border-[#263248] flex flex-col h-full overflow-hidden shrink-0">
        <div className="p-3.5 border-b border-[#263248] flex items-center justify-between bg-[#0E1629]">
          <div className="flex items-center gap-2">
            <Truck className="w-4 h-4 text-cyan-400" />
            <div>
              <div className="text-xs font-bold text-white">Shipment Inspector</div>
              <div className="text-[11px] text-cyan-300 font-mono">{shp.shipment_id}</div>
            </div>
          </div>
          <button onClick={closePanel} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-3.5 overflow-y-auto space-y-3 text-xs">
          <div className="p-2 rounded bg-blue-500/10 border border-blue-500/30 text-blue-200 text-[11px]">
            Simulated Movement Position ({shp.simulated_progress_pct}% complete) — Not live GPS.
          </div>
          <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
            <Row label="Status" value={shp.status} />
            <Row label="Channel" value={shp.supply_channel} />
            <Row label="Goods / Qty" value={`${shp.goods_category} (${shp.quantity} units)`} />
            <Row label="Origin Depot" value={shp.origin_depot_id} />
            <Row label="Destination" value={shp.destination_id} />
            <Row label="Assigned Slice" value={shp.assigned_slice_id} />
            <Row label="Transport Mode" value={shp.transport_mode} />
            <Row label="Vehicle" value={shp.vehicle_assignment} />
            <Row label="ETA" value={`${shp.estimated_delivery_hours} hrs`} />
            {shp.delay_reason && <Row label="Reroute/Delay Note" value={shp.delay_reason} highlight />}
          </div>
        </div>
      </div>
    );
  }

  return null;
};

const Row: React.FC<{ label: string; value: string; highlight?: boolean }> = ({
  label,
  value,
  highlight,
}) => (
  <div className="flex items-start justify-between gap-3">
    <span className="text-slate-400 shrink-0">{label}</span>
    <span
      className={`text-right font-medium break-words ${
        highlight ? 'text-red-300' : 'text-slate-100'
      }`}
    >
      {value}
    </span>
  </div>
);
