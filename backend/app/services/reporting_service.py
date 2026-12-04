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
)


def get_analytics_payload(db: Session, state_id: int | None = None) -> Dict[str, Any]:
    states = db.query(State).order_by(State.name).all()
    state_filter = [state_id] if state_id else [s.id for s in states]

    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id.in_(state_filter)).all()
    segments = db.query(TransportSegment).filter(TransportSegment.state_id.in_(state_filter)).all()
    depots = db.query(Depot).filter(Depot.state_id.in_(state_filter)).all()
    shipments = db.query(Shipment).filter(Shipment.state_id.in_(state_filter)).all()
    allocs = db.query(SupplyAllocation).filter(SupplyAllocation.state_id.in_(state_filter)).all()
    districts = db.query(District).filter(District.state_id.in_(state_filter)).all()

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
