import csv
import io
from typing import Any, Dict, List
from fpdf import FPDF
from sqlalchemy.orm import Session
from app.models import (
    State,
    District,
    GeographicalSlice,
    TransportSegment,
    Depot,
    Destination,
    Shipment,
    SimulationRun,
    SupplyAllocation,
    Demand,
    Inventory,
    DisasterScenario,
    SupplierCountry,
)
from app.services.state_service import _apply_border_shortages_to_channels


def _delivery_stage_for_shipment(shp: Shipment) -> str:
    if shp.status == "Delivered":
        return "Returns & Closed" if shp.reverse_logistics_status not in (None, "", "None") else "Parcel Delivered"
    if shp.status == "Planned":
        return "Warehousing"
    if shp.status == "Prepared":
        return "Fulfilment & Pack"
    if shp.status == "Dispatched":
        return "Freight Dispatch"
    pct = float(shp.simulated_progress_pct or 0.0)
    if pct >= 80.0:
        return "Last-Mile Parcel"
    return "Distribution"


def _build_when_and_eta(shp: Shipment) -> tuple[str, str, str]:
    sent_str = shp.created_at.strftime("%d %b, %H:%M UTC") if shp.created_at else "Scheduled Window"
    est_h = round(float(shp.estimated_delivery_hours or 5.0), 1)
    pct = float(shp.simulated_progress_pct or 0.0)
    if shp.status == "Delivered":
        return sent_str, f"Delivered (100%) · Sent {sent_str}", f"Completed (~{est_h}h run)"
    if shp.status in ("In transit", "Rerouted"):
        rem = round(max(0.4, est_h * (1.0 - pct / 100.0)), 1)
        prefix = "Rerouted (Safe Bypass)" if shp.status == "Rerouted" else "In Transit"
        return sent_str, f"{prefix} · Sent {sent_str} ({pct:.0f}%)", f"ETA ~{rem}h remaining"
    if shp.status == "Dispatched":
        return sent_str, f"Dispatched {sent_str}", f"ETA ~{est_h}h"
    if shp.status == "Delayed":
        return sent_str, f"Delayed since {sent_str}", "Pending clearance / bypass"
    if shp.status == "Cancelled":
        return sent_str, f"Cancelled ({sent_str})", "Cancelled"
    return sent_str, f"Queued / Scheduled ({sent_str})", f"Est. transit ~{est_h}h"


def get_analytics_payload(db: Session, state_id: int | None = None) -> Dict[str, Any]:
    states = db.query(State).order_by(State.id).all()
    state_filter = [state_id] if state_id else [s.id for s in states]

    all_slices = db.query(GeographicalSlice).all()
    all_segments = db.query(TransportSegment).all()
    all_depots = db.query(Depot).all()
    all_dests = db.query(Destination).all()
    all_shipments = db.query(Shipment).order_by(Shipment.id.desc()).all()
    all_allocs = db.query(SupplyAllocation).all()
    all_dems = db.query(Demand).all()
    all_invs = db.query(Inventory).all()
    all_districts = db.query(District).all()
    active_scenarios = db.query(DisasterScenario).filter(DisasterScenario.status == "Active").all()
    active_runs = db.query(SimulationRun).filter(SimulationRun.status != "Reset").all()
    blocked_country_names = [
        c.name
        for c in db.query(SupplierCountry)
        .filter(SupplierCountry.configured_status == "Simulated Interruption")
        .all()
    ]

    slices = [s for s in all_slices if s.state_id in state_filter]
    segments = [sg for sg in all_segments if sg.state_id in state_filter]
    depots = [d for d in all_depots if d.state_id in state_filter]
    shipments = [sp for sp in all_shipments if sp.state_id in state_filter]
    allocs = [a for a in all_allocs if a.state_id in state_filter]
    districts = [d for d in all_districts if d.state_id in state_filter]

    depot_state_lookup = {d.id: d.state_id for d in all_depots}
    active_sim_state_ids = {sc.state_id for sc in active_scenarios} | {r.state_id for r in active_runs}

    # Build separate full analytics for ALL 8 NE states
    states_detailed: List[Dict[str, Any]] = []
    for st in states:
        st_slices = [s for s in all_slices if s.state_id == st.id]
        st_segs = [sg for sg in all_segments if sg.state_id == st.id]
        st_depots = [d for d in all_depots if d.state_id == st.id]
        st_dests = [d for d in all_dests if d.state_id == st.id]
        st_shps = [sp for sp in all_shipments if sp.state_id == st.id]
        st_invs = [inv for inv in all_invs if depot_state_lookup.get(inv.depot_id) == st.id]
        st_dems = [dm for dm in all_dems if dm.state_id == st.id]

        has_sim = st.id in active_sim_state_ids
        st_allocs = [a for a in all_allocs if a.state_id == st.id and a.is_revised == has_sim]
        if not st_allocs:
            st_allocs = [a for a in all_allocs if a.state_id == st.id]

        depot_name_by_code = {d.depot_id: d.name for d in st_depots}
        dest_name_by_code = {d.destination_id: d.name for d in st_dests}

        st_chan: Dict[str, Dict[str, Any]] = {
            ch: {
                "channel": ch,
                "required": 0.0,
                "available": 0.0,
                "allocated": 0.0,
                "shortage": 0.0,
                "share_pct": 0.0,
                "fulfilment_pct": 100.0,
                "shipments_count": 0,
                "sent_qty": 0.0,
                "delivered_qty": 0.0,
            }
            for ch in ("CRITICAL", "REGULAR", "BULK")
        }
        for inv in st_invs:
            if inv.channel in st_chan:
                st_chan[inv.channel]["available"] += float(inv.available_stock or 0.0)
        for dm in st_dems:
            if dm.channel in st_chan:
                st_chan[dm.channel]["required"] += float(dm.required_qty or 0.0)
        for a in st_allocs:
            if a.channel in st_chan:
                st_chan[a.channel]["allocated"] += float(a.allocated_qty or 0.0)
                st_chan[a.channel]["shortage"] += float(a.shortage_qty or 0.0)
        for ch in ("CRITICAL", "REGULAR", "BULK"):
            if st_chan[ch]["required"] <= 0:
                st_chan[ch]["required"] = sum(float(a.required_qty or 0.0) for a in st_allocs if a.channel == ch)
            if st_chan[ch]["shortage"] <= 0 and st_chan[ch]["required"] > st_chan[ch]["allocated"]:
                st_chan[ch]["shortage"] = max(0.0, st_chan[ch]["required"] - st_chan[ch]["allocated"])

        _apply_border_shortages_to_channels(blocked_country_names, st.code, st_chan)

        deliveries = []
        goods_agg: Dict[tuple, Dict[str, Any]] = {}
        total_sent_qty = 0.0
        total_delivered_qty = 0.0
        total_in_transit_qty = 0.0

        for sp in st_shps:
            qty = float(sp.quantity or 0.0)
            ch = sp.supply_channel or "REGULAR"
            cat = sp.goods_category or "General Supplies"
            if ch in st_chan:
                st_chan[ch]["shipments_count"] += 1
                st_chan[ch]["sent_qty"] += qty
                if sp.status == "Delivered":
                    st_chan[ch]["delivered_qty"] += qty

            if sp.status != "Cancelled":
                total_sent_qty += qty
            if sp.status == "Delivered":
                total_delivered_qty += qty
            elif sp.status in ("Dispatched", "In transit", "Rerouted"):
                total_in_transit_qty += qty

            gkey = (cat, ch)
            if gkey not in goods_agg:
                goods_agg[gkey] = {
                    "goods_category": cat,
                    "channel": ch,
                    "total_sent_qty": 0.0,
                    "delivered_qty": 0.0,
                    "in_transit_qty": 0.0,
                    "planned_qty": 0.0,
                    "shipments_count": 0,
                }
            goods_agg[gkey]["total_sent_qty"] += qty
            goods_agg[gkey]["shipments_count"] += 1
            if sp.status == "Delivered":
                goods_agg[gkey]["delivered_qty"] += qty
            elif sp.status in ("Dispatched", "In transit", "Rerouted"):
                goods_agg[gkey]["in_transit_qty"] += qty
            elif sp.status in ("Planned", "Prepared"):
                goods_agg[gkey]["planned_qty"] += qty

            sent_str, when_label, eta_label = _build_when_and_eta(sp)
            deliveries.append(
                {
                    "shipment_id": sp.shipment_id,
                    "goods_category": cat,
                    "supply_channel": ch,
                    "quantity": round(qty, 1),
                    "origin_depot_id": sp.origin_depot_id,
                    "origin_name": depot_name_by_code.get(sp.origin_depot_id, sp.origin_depot_id),
                    "destination_id": sp.destination_id,
                    "destination_name": dest_name_by_code.get(sp.destination_id, sp.destination_id),
                    "assigned_slice_id": sp.assigned_slice_id,
                    "transport_mode": sp.transport_mode,
                    "vehicle_assignment": sp.vehicle_assignment,
                    "status": sp.status,
                    "stage_label": _delivery_stage_for_shipment(sp),
                    "simulated_progress_pct": round(float(sp.simulated_progress_pct or 0.0), 1),
                    "sent_at": sent_str,
                    "when_label": when_label,
                    "eta_label": eta_label,
                    "delay_reason": sp.delay_reason or "",
                    "reverse_logistics_status": sp.reverse_logistics_status or "None",
                    "created_at": sp.created_at.isoformat() if sp.created_at else "",
                }
            )

        st_total_req = sum(st_chan[ch]["required"] for ch in ("CRITICAL", "REGULAR", "BULK")) or 1.0
        for ch in ("CRITICAL", "REGULAR", "BULK"):
            st_chan[ch]["required"] = round(st_chan[ch]["required"], 1)
            st_chan[ch]["available"] = round(st_chan[ch]["available"], 1)
            st_chan[ch]["allocated"] = round(st_chan[ch]["allocated"], 1)
            st_chan[ch]["shortage"] = round(st_chan[ch]["shortage"], 1)
            st_chan[ch]["sent_qty"] = round(st_chan[ch]["sent_qty"], 1)
            st_chan[ch]["delivered_qty"] = round(st_chan[ch]["delivered_qty"], 1)
            st_chan[ch]["share_pct"] = round((st_chan[ch]["required"] / st_total_req) * 100.0, 1)
            st_chan[ch]["fulfilment_pct"] = round(
                min(100.0, (st_chan[ch]["allocated"] / max(1.0, st_chan[ch]["required"])) * 100.0), 1
            )

        avg_fulfil = round(sum(d.fulfilment_pct for d in st_dests) / max(1, len(st_dests)), 1)
        avg_risk = round((sum(s.risk_score for s in st_slices) / max(1, len(st_slices))) * 100.0, 1)
        states_detailed.append(
            {
                "state_code": st.code,
                "state_name": st.name,
                "capital": st.capital,
                "operational_status": st.operational_status,
                "overall_fulfilment_pct": avg_fulfil,
                "avg_risk_pct": avg_risk,
                "total_shipments": len(st_shps),
                "delivered_shipments": sum(1 for sp in st_shps if sp.status == "Delivered"),
                "active_shipments": sum(1 for sp in st_shps if sp.status not in ("Delivered", "Cancelled")),
                "total_units_sent": round(total_sent_qty, 1),
                "total_units_delivered": round(total_delivered_qty, 1),
                "total_units_in_transit": round(total_in_transit_qty, 1),
                "channels": st_chan,
                "goods_summary": sorted(
                    [
                        {
                            **v,
                            "total_sent_qty": round(v["total_sent_qty"], 1),
                            "delivered_qty": round(v["delivered_qty"], 1),
                            "in_transit_qty": round(v["in_transit_qty"], 1),
                            "planned_qty": round(v["planned_qty"], 1),
                        }
                        for v in goods_agg.values()
                    ],
                    key=lambda x: (-x["total_sent_qty"], x["channel"]),
                ),
                "deliveries": deliveries,
                "slice_metrics": {
                    "total": len(st_slices),
                    "unaffected": sum(1 for s in st_slices if s.impact_status == "Unaffected"),
                    "partially_affected": sum(1 for s in st_slices if s.impact_status == "Partially Affected"),
                    "fully_affected": sum(1 for s in st_slices if s.impact_status == "Fully Affected"),
                },
                "segment_metrics": {
                    "total": len(st_segs),
                    "open": sum(1 for sg in st_segs if sg.current_status == "Open"),
                    "blocked": sum(1 for sg in st_segs if sg.current_status == "Blocked"),
                    "high_risk": sum(1 for sg in st_segs if sg.current_status in ("High Risk", "Partially Accessible")),
                },
            }
        )

    state_risk = []
    for st in states:
        if state_id and st.id != state_id:
            continue
        st_slices = [s for s in slices if s.state_id == st.id]
        st_segs = [sg for sg in segments if sg.state_id == st.id]
        avg_risk = round(sum(s.risk_score for s in st_slices) / max(1, len(st_slices)), 2)
        state_risk.append(
            {
                "state_code": st.code,
                "state_name": st.name,
                "avg_risk_score": avg_risk,
                "affected_slices": sum(1 for s in st_slices if s.affected_percentage > 0),
                "blocked_segments": sum(1 for sg in st_segs if sg.current_status == "Blocked"),
            }
        )

    dist_demand = []
    for d in districts:
        d_slices = [s for s in slices if s.district_id == d.id]
        dist_demand.append(
            {
                "district": d.name,
                "critical": round(sum(s.critical_demand for s in d_slices), 1),
                "regular": round(sum(s.regular_demand for s in d_slices), 1),
                "bulk": round(sum(s.bulk_demand for s in d_slices), 1),
            }
        )

    slice_status_counts = {
        "Unaffected": sum(1 for s in slices if s.impact_status == "Unaffected"),
        "Partially Affected": sum(1 for s in slices if s.impact_status == "Partially Affected"),
        "Fully Affected": sum(1 for s in slices if s.impact_status == "Fully Affected"),
    }

    transport_status_counts = {
        "Open": sum(1 for sg in segments if sg.current_status == "Open"),
        "Partially Accessible": sum(1 for sg in segments if sg.current_status == "Partially Accessible"),
        "High Risk": sum(1 for sg in segments if sg.current_status == "High Risk"),
        "Blocked": sum(1 for sg in segments if sg.current_status == "Blocked"),
    }

    depot_utilisation = [
        {
            "depot_id": dep.depot_id,
            "name": dep.name,
            "utilisation_pct": round((dep.current_stock / max(1.0, dep.storage_capacity)) * 100.0, 1),
            "available_stock": round(dep.available_stock, 1),
            "reserved_stock": round(dep.reserved_stock, 1),
        }
        for dep in depots
    ]

    channel_totals = {}
    for ch in ("CRITICAL", "REGULAR", "BULK"):
        ch_rows = [a for a in allocs if a.channel == ch]
        channel_totals[ch] = {
            "channel": ch,
            "required": round(sum(a.required_qty for a in ch_rows), 1),
            "allocated": round(sum(a.allocated_qty for a in ch_rows), 1),
            "shortage": round(sum(a.shortage_qty for a in ch_rows), 1),
        }

    shipment_perf = {}
    for shp in shipments:
        shipment_perf[shp.status] = shipment_perf.get(shp.status, 0) + 1

    return {
        "state_risk": state_risk,
        "district_demand": dist_demand[:12],
        "slice_status": [{"name": k, "value": v} for k, v in slice_status_counts.items()],
        "transport_status": [{"name": k, "value": v} for k, v in transport_status_counts.items()],
        "depot_utilisation": depot_utilisation[:12],
        "channel_allocation": list(channel_totals.values()),
        "shipment_performance": [{"status": k, "count": v} for k, v in shipment_perf.items()],
        "states_detailed": states_detailed,
    }


def export_state_report_csv(db: Session, state_id: int) -> str:
    state = db.query(State).filter(State.id == state_id).first()
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["LOGISLICE SIMULATION REPORT - SYNTHETIC OPERATIONAL DATA (NOT LIVE)"])
    writer.writerow(["State", state.name if state else state_id, "Operational Status", state.operational_status if state else ""])
    writer.writerow([])
    writer.writerow(["GEOGRAPHICAL SLICES"])
    writer.writerow(["Slice ID", "Method", "Area sq km", "Impact Status", "Affected %", "Risk Level", "Connectivity", "Critical Demand", "Regular Demand", "Bulk Demand", "Available Stock"])
    for sl in slices:
        writer.writerow([
            sl.slice_id, sl.slicing_method, sl.area_sq_km, sl.impact_status, sl.affected_percentage,
            sl.risk_level, sl.transport_connectivity, sl.critical_demand, sl.regular_demand, sl.bulk_demand, sl.available_stock,
        ])
    writer.writerow([])
    writer.writerow(["TRANSPORT SEGMENTS"])
    writer.writerow(["Segment ID", "Name", "Mode", "Length km", "Status", "Risk Level", "Reason"])
    for sg in segments:
        writer.writerow([sg.segment_id, sg.name, sg.transport_mode, sg.length_km, sg.current_status, sg.risk_level, sg.status_reason])
    return buf.getvalue()


def export_state_report_pdf(db: Session, state_id: int) -> bytes:
    state = db.query(State).filter(State.id == state_id).first()
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()
    latest_run = (
        db.query(SimulationRun)
        .filter(SimulationRun.state_id == state_id, SimulationRun.status != "Reset")
        .order_by(SimulationRun.id.desc())
        .first()
    )

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 10, f"LogiSlice Operational Report: {state.name if state else state_id}", ln=True)
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_text_color(200, 40, 40)
    pdf.cell(0, 7, "SIMULATION MODE - NOT A LIVE DISASTER OBSERVATION (SYNTHETIC SAMPLE DATA)", ln=True)
    pdf.set_text_color(30, 30, 30)
    pdf.set_font("Helvetica", "", 10)
    pdf.ln(3)
    pdf.cell(0, 6, f"Operational Status: {state.operational_status if state else 'Normal'}", ln=True)
    pdf.cell(0, 6, f"Total Slices: {len(slices)} | Affected Slices: {sum(1 for s in slices if s.affected_percentage > 0)}", ln=True)
    pdf.cell(0, 6, f"Transport Segments: {len(segments)} | Blocked: {sum(1 for sg in segments if sg.current_status == 'Blocked')}", ln=True)

    if latest_run:
        pdf.ln(3)
        pdf.set_font("Helvetica", "B", 12)
        pdf.cell(0, 8, f"Latest Simulation Run: {latest_run.scenario_name} ({latest_run.disaster_type})", ln=True)
        pdf.set_font("Helvetica", "", 10)
        bm = latest_run.before_metrics or {}
        am = latest_run.after_metrics or {}
        pdf.cell(0, 6, f"Before Fulfilment: {bm.get('overall_fulfilment_pct', 100)}% -> Revised Fulfilment: {am.get('overall_fulfilment_pct', 100)}%", ln=True)
        pdf.cell(0, 6, f"Critical Fulfilment (Revised): {am.get('critical_fulfilment_pct', 100)}%", ln=True)

    pdf.ln(4)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Top Affected / Monitored Slices", ln=True)
    pdf.set_font("Helvetica", "", 9)
    for sl in sorted(slices, key=lambda x: x.affected_percentage, reverse=True)[:15]:
        pdf.cell(
            0,
            5,
            f"{sl.slice_id} | {sl.impact_status} ({sl.affected_percentage}%) | Conn: {sl.transport_connectivity} | Crit/Reg/Bulk: {sl.critical_demand}/{sl.regular_demand}/{sl.bulk_demand}",
            ln=True,
        )

    pdf.ln(4)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Impacted Transport Segments", ln=True)
    pdf.set_font("Helvetica", "", 9)
    for sg in segments:
        if sg.current_status != "Open":
            pdf.cell(0, 5, f"{sg.segment_id} ({sg.name}) - {sg.current_status}: {sg.status_reason[:70]}", ln=True)

    return bytes(pdf.output())
