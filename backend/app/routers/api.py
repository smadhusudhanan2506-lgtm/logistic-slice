import json
import uuid
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import (
    State,
    District,
    GeographicalSlice,
    Depot,
    Destination,
    Disaster,
    DataSource,
    DisasterScenario,
    SimulationRun,
)
from app.services.state_service import get_regional_overview, get_state_workspace
from app.services.geographical_slicing_service import generate_slices_for_state, create_custom_slice
from app.services.transport_slicing_service import (
    get_segment_detail,
    split_segment_into_granular_subsegments,
    override_segment_status,
)
from app.services.disaster_simulation_service import (
    run_disaster_simulation,
    reset_state_simulation,
    set_simulation_pause_state,
)
from app.services.supply_chain_service import (
    calculate_dynamic_supply_allocation,
    get_supply_chain_stages,
)
from app.services.route_optimisation_service import compare_multimodal_options
from app.services.ai_decision_service import (
    generate_recommendations_for_state,
    update_recommendation_status,
)
from app.services.inventory_service import list_depot_inventory, adjust_depot_inventory
from app.services.shipment_service import (
    list_shipments,
    create_shipment,
    update_shipment_status,
    advance_all_simulated_movements,
)
from app.services.reporting_service import (
    get_analytics_payload,
    export_state_report_csv,
    export_state_report_pdf,
)
from app.services.gis_service import parse_uploaded_file, polygon_overlap_percentage
from app.services.intelligence_service import build_shipment_11_stages

router = APIRouter(prefix="/api")


def _get_state(db: Session, state_code: str) -> State:
    st = db.query(State).filter(State.code == state_code.upper()).first()
    if not st:
        raise HTTPException(status_code=404, detail=f"State '{state_code}' not found")
    return st


# --- Schemas ---
class SliceGenerateReq(BaseModel):
    method: str = "grid"  # grid, hexagonal, district
    resolution: float = 35.0


class CustomSliceReq(BaseModel):
    name: str = "Custom Zone"
    geometry_geojson: Dict[str, Any]


class SegmentStatusReq(BaseModel):
    status: str
    reason: str = "Operator manual status override"


class SegmentSplitReq(BaseModel):
    parts: int = Field(default=3, ge=2, le=6)


class SimulateReq(BaseModel):
    disaster_type: str = "Flood"
    intensity: float = Field(default=3.5, ge=1.0, le=5.0)
    duration_hours: float = Field(default=24.0, ge=1.0, le=720.0)
    scenario_name: Optional[str] = None
    district_id: Optional[int] = None
    center_lat: Optional[float] = None
    center_lng: Optional[float] = None
    radius_km: float = Field(default=28.0, ge=5.0, le=120.0)
    polygon_geojson: Optional[Dict[str, Any]] = None
    save_only: bool = False


class InventoryAdjustReq(BaseModel):
    depot_id: str
    category: str
    channel: str
    delta_qty: float
    action: str = "replenish"  # replenish or dispatch


class CreateShipmentReq(BaseModel):
    origin_depot_id: str
    destination_id: str
    goods_category: str = "Medicine"
    supply_channel: str = "CRITICAL"
    quantity: float = Field(gt=0)
    transport_mode: str = "road"
    vehicle_assignment: str = "4x4 Supply Truck"


class UpdateShipmentStatusReq(BaseModel):
    status: str
    advance_progress_pct: Optional[float] = None


class RecActionReq(BaseModel):
    status: str  # Approved, Rejected, Modified
    operator_note: str = ""
    modified_depot: Optional[str] = None
    modified_mode: Optional[str] = None


# --- Endpoints ---
@router.get("/health")
def health_check():
    return {"status": "ok", "service": "LogiSlice Backend", "simulation_mode": True}


@router.get("/overview")
def regional_overview(db: Session = Depends(get_db)):
    return get_regional_overview(db)


@router.get("/disasters/catalog")
def disaster_catalog(db: Session = Depends(get_db)):
    return [
        {
            "code": d.code,
            "name": d.name,
            "applicable_states": d.applicable_states,
            "default_radius_km": d.default_radius_km,
            "overlay_color": d.overlay_color,
            "description": d.description,
        }
        for d in db.query(Disaster).all()
    ]


@router.get("/states")
def list_states(db: Session = Depends(get_db)):
    return [
        {
            "id": s.id,
            "code": s.code,
            "name": s.name,
            "capital": s.capital,
            "center_lat": s.center_lat,
            "center_lng": s.center_lng,
            "default_zoom": s.default_zoom,
            "primary_hazards": s.primary_hazards,
            "default_scenario_type": s.default_scenario_type,
            "operational_status": s.operational_status,
        }
        for s in db.query(State).order_by(State.id).all()
    ]


@router.get("/states/{state_code}/workspace")
def state_workspace(state_code: str, db: Session = Depends(get_db)):
    try:
        return get_state_workspace(db, state_code)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/states/{state_code}/search")
def search_state_entities(state_code: str, q: str = "", db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    term = q.strip().lower()
    if not term:
        return {"results": []}

    results = []
    for sl in db.query(GeographicalSlice).filter(GeographicalSlice.state_id == st.id).all():
        if term in sl.slice_id.lower() or term in sl.operational_zone.lower():
            results.append({"type": "slice", "id": sl.slice_id, "label": f"{sl.slice_id} ({sl.impact_status})", "lat": sl.centroid_lat, "lng": sl.centroid_lng})
    for dep in db.query(Depot).filter(Depot.state_id == st.id).all():
        if term in dep.depot_id.lower() or term in dep.name.lower():
            results.append({"type": "depot", "id": dep.depot_id, "label": f"{dep.name} ({dep.facility_type})", "lat": dep.lat, "lng": dep.lng})
    for dst in db.query(Destination).filter(Destination.state_id == st.id).all():
        if term in dst.destination_id.lower() or term in dst.name.lower():
            results.append({"type": "destination", "id": dst.destination_id, "label": f"{dst.name} ({dst.connectivity_status})", "lat": dst.lat, "lng": dst.lng})
    for dist in db.query(District).filter(District.state_id == st.id).all():
        if term in dist.name.lower():
            results.append({"type": "district", "id": dist.code, "label": f"District: {dist.name}", "lat": dist.center_lat, "lng": dist.center_lng})
    return {"results": results[:15]}


# --- Slicing Endpoints ---
@router.post("/states/{state_code}/slices/generate")
def generate_slices(state_code: str, req: SliceGenerateReq, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    slices = generate_slices_for_state(db, st.id, method=req.method, resolution=req.resolution)
    # Re-apply active scenario overlap if one is active
    active_sc = (
        db.query(DisasterScenario)
        .filter(DisasterScenario.state_id == st.id, DisasterScenario.status == "Active")
        .order_by(DisasterScenario.id.desc())
        .first()
    )
    if active_sc:
        for sl in slices:
            ov = polygon_overlap_percentage(sl.geometry_geojson, active_sc.polygon_geojson)
            if ov > 0:
                sl.affected_percentage = ov
                sl.impact_status = "Fully Affected" if ov >= 65 else "Partially Affected"
                sl.risk_level = "Critical" if ov >= 65 else "High"
                sl.risk_score = round(min(1.0, ov / 100.0 + 0.25), 2)
                sl.impact_reason = f"Intersects active simulated {active_sc.disaster_type} ({ov}%)."
        db.commit()
    return {"count": len(slices), "method": req.method, "resolution": req.resolution}


@router.get("/states/{state_code}/slices/compare-resolutions")
def compare_hex_resolutions(state_code: str, db: Session = Depends(get_db)):
    """Compares hexagonal slice counts and affected slice counts across H3 resolutions 5, 6, and 7."""
    st = _get_state(db, state_code)
    active_sc = (
        db.query(DisasterScenario)
        .filter(DisasterScenario.state_id == st.id, DisasterScenario.status == "Active")
        .order_by(DisasterScenario.id.desc())
        .first()
    )
    # Snapshot current method/resolution to restore cleanly or compute non-destructively
    # Compute counts from current slices vs theoretical resolution scaling
    current_slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == st.id).all()
    current_method = current_slices[0].slicing_method if current_slices else "grid"
    current_res = current_slices[0].resolution if current_slices else 35.0

    comparison = []
    for res in (5, 6, 7):
        temp_slices = generate_slices_for_state(db, st.id, method="hexagonal", resolution=float(res))
        affected = 0
        if active_sc:
            for sl in temp_slices:
                if polygon_overlap_percentage(sl.geometry_geojson, active_sc.polygon_geojson) > 0:
                    affected += 1
        comparison.append(
            {
                "resolution": f"H3-Res {res}",
                "total_slices": len(temp_slices),
                "affected_slices": affected,
                "avg_area_km2": round(sum(s.area_sq_km for s in temp_slices) / max(1, len(temp_slices)), 1),
            }
        )

    # Restore previous slicing configuration
    restored = generate_slices_for_state(db, st.id, method=current_method, resolution=current_res)
    if active_sc:
        for sl in restored:
            ov = polygon_overlap_percentage(sl.geometry_geojson, active_sc.polygon_geojson)
            if ov > 0:
                sl.affected_percentage = ov
                sl.impact_status = "Fully Affected" if ov >= 65 else "Partially Affected"
                sl.risk_level = "Critical" if ov >= 65 else "High"
                sl.risk_score = round(min(1.0, ov / 100.0 + 0.25), 2)
                sl.impact_reason = f"Intersects active simulated {active_sc.disaster_type} ({ov}%)."
        db.commit()

    return {"comparison": comparison}


@router.post("/states/{state_code}/slices/custom")
def add_custom_slice(state_code: str, req: CustomSliceReq, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    try:
        sl = create_custom_slice(db, st.id, req.name, req.geometry_geojson)
        return {"slice_id": sl.slice_id, "area_sq_km": sl.area_sq_km}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


# --- Transport Segment Endpoints ---
@router.get("/segments/{segment_id}")
def segment_detail(segment_id: str, db: Session = Depends(get_db)):
    detail = get_segment_detail(db, segment_id)
    if not detail:
        raise HTTPException(status_code=404, detail="Segment not found")
    return detail


@router.post("/segments/{segment_id}/split")
def split_segment(segment_id: str, req: SegmentSplitReq, db: Session = Depends(get_db)):
    try:
        seg = split_segment_into_granular_subsegments(db, segment_id, parts=req.parts)
        return {"segment_id": seg.segment_id, "sub_segments": seg.sub_segments}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/segments/{segment_id}/status")
def set_segment_status(segment_id: str, req: SegmentStatusReq, db: Session = Depends(get_db)):
    try:
        seg = override_segment_status(db, segment_id, req.status, req.reason)
        return {"segment_id": seg.segment_id, "current_status": seg.current_status, "reason": seg.status_reason}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


# --- Disaster Simulation Endpoints ---
@router.post("/states/{state_code}/simulate")
def simulate_disaster(state_code: str, req: SimulateReq, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    try:
        res = run_disaster_simulation(
            db,
            st.id,
            disaster_type=req.disaster_type,
            intensity=req.intensity,
            duration_hours=req.duration_hours,
            scenario_name=req.scenario_name,
            district_id=req.district_id,
            center_lat=req.center_lat,
            center_lng=req.center_lng,
            radius_km=req.radius_km,
            polygon_geojson=req.polygon_geojson,
            save_only=req.save_only,
        )
        if not req.save_only:
            res["workspace"] = get_state_workspace(db, st.code)
            res["overview"] = get_regional_overview(db)
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/states/{state_code}/simulate/pause")
def pause_simulation(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    res = set_simulation_pause_state(db, st.id, paused=True)
    res["workspace"] = get_state_workspace(db, st.code)
    return res


@router.post("/states/{state_code}/simulate/resume")
def resume_simulation(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    res = set_simulation_pause_state(db, st.id, paused=False)
    res["workspace"] = get_state_workspace(db, st.code)
    return res


@router.post("/states/{state_code}/simulate/reset")
def reset_simulation(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    res = reset_state_simulation(db, st.id)
    res["workspace"] = get_state_workspace(db, st.code)
    res["overview"] = get_regional_overview(db)
    return res


@router.get("/states/{state_code}/scenarios/compare")
def compare_saved_scenarios(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    runs = (
        db.query(SimulationRun)
        .filter(SimulationRun.state_id == st.id)
        .order_by(SimulationRun.id.desc())
        .limit(6)
        .all()
    )
    return {
        "runs": [
            {
                "run_code": r.run_code,
                "scenario_name": r.scenario_name,
                "disaster_type": r.disaster_type,
                "intensity": r.intensity,
                "status": r.status,
                "affected_slices_count": r.affected_slices_count,
                "blocked_segments_count": r.blocked_segments_count,
                "affected_destinations_count": r.affected_destinations_count,
                "before_fulfilment": (r.before_metrics or {}).get("overall_fulfilment_pct", 100.0),
                "after_fulfilment": (r.after_metrics or {}).get("overall_fulfilment_pct", 100.0),
                "created_at": r.created_at.isoformat() if r.created_at else "",
            }
            for r in runs
        ]
    }


# --- Supply Chain & Route Optimisation ---
@router.post("/states/{state_code}/supply-chain/recalculate")
def recalculate_supply_chain(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    has_active = db.query(DisasterScenario).filter(DisasterScenario.state_id == st.id, DisasterScenario.status == "Active").count() > 0
    return calculate_dynamic_supply_allocation(db, st.id, is_revised=has_active, persist=True)


@router.get("/states/{state_code}/supply-chain/stages")
def supply_chain_stages(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    return get_supply_chain_stages(db, st.id)


@router.get("/states/{state_code}/routes/multimodal")
def multimodal_routes(state_code: str, destination_id: str, urgency: str = "High", db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    try:
        return compare_multimodal_options(db, st.id, destination_id, urgency=urgency)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


# --- Inventory ---
@router.get("/inventory")
def get_inventory(state_code: Optional[str] = None, db: Session = Depends(get_db)):
    sid = _get_state(db, state_code).id if state_code else None
    return {"depots": list_depot_inventory(db, sid)}


@router.post("/inventory/adjust")
def adjust_inventory(req: InventoryAdjustReq, db: Session = Depends(get_db)):
    try:
        return adjust_depot_inventory(db, req.depot_id, req.category, req.channel, req.delta_qty, action=req.action)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


# --- Shipments ---
@router.get("/shipments")
def get_shipments(state_code: Optional[str] = None, db: Session = Depends(get_db)):
    sid = _get_state(db, state_code).id if state_code else None
    shps = list_shipments(db, sid)
    return {
        "shipments": [
            {
                "shipment_id": s.shipment_id,
                "state_id": s.state_id,
                "origin_depot_id": s.origin_depot_id,
                "destination_id": s.destination_id,
                "assigned_slice_id": s.assigned_slice_id,
                "goods_category": s.goods_category,
                "supply_channel": s.supply_channel,
                "quantity": s.quantity,
                "transport_mode": s.transport_mode,
                "status": s.status,
                "packing_status": s.packing_status,
                "dispatch_readiness": s.dispatch_readiness,
                "vehicle_assignment": s.vehicle_assignment,
                "estimated_delivery_hours": s.estimated_delivery_hours,
                "delay_reason": s.delay_reason,
                "simulated_progress_pct": s.simulated_progress_pct,
                "current_lat": s.current_lat,
                "current_lng": s.current_lng,
                "reverse_logistics_status": s.reverse_logistics_status,
                "active_route_geojson": s.active_route_geojson,
                "is_simulated_movement": s.is_simulated_movement,
                "stages_11": build_shipment_11_stages(s),
            }
            for s in shps
        ]
    }


@router.post("/states/{state_code}/shipments/create")
def create_state_shipment(state_code: str, req: CreateShipmentReq, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    try:
        s = create_shipment(
            db,
            st.id,
            req.origin_depot_id,
            req.destination_id,
            req.goods_category,
            req.supply_channel,
            req.quantity,
            req.transport_mode,
            req.vehicle_assignment,
        )
        return {"shipment_id": s.shipment_id, "status": s.status}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/shipments/{shipment_id}/status")
def change_shipment_status(shipment_id: str, req: UpdateShipmentStatusReq, db: Session = Depends(get_db)):
    try:
        s = update_shipment_status(db, shipment_id, req.status, req.advance_progress_pct)
        return {"shipment_id": s.shipment_id, "status": s.status, "simulated_progress_pct": s.simulated_progress_pct}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/states/{state_code}/shipments/advance")
def advance_shipments(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    shps = advance_all_simulated_movements(db, st.id)
    return {"advanced_count": len(shps)}


# --- AI Decision Centre ---
@router.post("/states/{state_code}/ai/recalculate")
def recalculate_ai(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    recs = generate_recommendations_for_state(db, st.id)
    return {"count": len(recs)}


@router.post("/ai/recommendations/{rec_code}")
def act_on_recommendation(rec_code: str, req: RecActionReq, db: Session = Depends(get_db)):
    try:
        r = update_recommendation_status(
            db,
            rec_code,
            req.status,
            operator_note=req.operator_note,
            modified_depot=req.modified_depot,
            modified_mode=req.modified_mode,
        )
        return {"rec_code": r.rec_code, "status": r.status}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


# --- Analytics & Reports ---
@router.get("/analytics")
def analytics(state_code: Optional[str] = None, db: Session = Depends(get_db)):
    sid = _get_state(db, state_code).id if state_code else None
    return get_analytics_payload(db, sid)


@router.get("/states/{state_code}/reports/csv")
def download_csv_report(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    csv_text = export_state_report_csv(db, st.id)
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="logislice_{st.code}_report.csv"'},
    )


@router.get("/states/{state_code}/reports/pdf")
def download_pdf_report(state_code: str, db: Session = Depends(get_db)):
    st = _get_state(db, state_code)
    pdf_bytes = export_state_report_pdf(db, st.id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="logislice_{st.code}_report.pdf"'},
    )


# --- Data Upload & Sources ---
@router.get("/data-sources")
def list_data_sources(db: Session = Depends(get_db)):
    return {
        "sources": [
            {
                "code": ds.code,
                "name": ds.name,
                "data_type": ds.data_type,
                "classification": ds.classification,
                "is_real": ds.is_real,
                "confidence": ds.confidence,
                "description": ds.description,
                "license_info": ds.license_info,
                "last_updated": ds.last_updated.isoformat() if ds.last_updated else "",
            }
            for ds in db.query(DataSource).all()
        ]
    }


@router.post("/states/{state_code}/upload")
async def upload_operational_dataset(
    state_code: str,
    dataset_kind: str = Form(...),  # slice_polygon, disaster_polygon, depot, destination
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    st = _get_state(db, state_code)
    content = await file.read()
    try:
        parsed = parse_uploaded_file(file.filename or "upload.geojson", content)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Upload validation failed: {str(e)}")

    imported_count = 0
    if parsed["format"] in ("geojson", "kml"):
        features = parsed["features"]
        for idx, feat in enumerate(features):
            geom = feat.get("geometry", {})
            props = feat.get("properties", {}) or {}
            name = str(props.get("name") or f"Imported {dataset_kind} {idx + 1}")
            gtype = geom.get("type")

            if dataset_kind == "disaster_polygon" and gtype in ("Polygon", "MultiPolygon"):
                run_disaster_simulation(
                    db,
                    st.id,
                    disaster_type=str(props.get("disaster_type") or "Custom Disaster Zone"),
                    intensity=float(props.get("intensity") or 3.5),
                    scenario_name=f"Imported: {name}",
                    polygon_geojson=geom,
                )
                imported_count += 1
            elif dataset_kind == "slice_polygon" and gtype in ("Polygon", "MultiPolygon"):
                create_custom_slice(db, st.id, name=name, geometry_geojson=geom)
                imported_count += 1
            elif dataset_kind == "depot" and gtype == "Point":
                lng, lat = geom["coordinates"][:2]
                dep = Depot(
                    depot_id=f"{st.code}-IMP-{uuid.uuid4().hex[:4].upper()}",
                    state_id=st.id,
                    name=name,
                    facility_type=str(props.get("facility_type") or "Local Depot"),
                    lat=float(lat),
                    lng=float(lng),
                    storage_capacity=float(props.get("capacity") or 4000),
                    current_stock=float(props.get("stock") or 2000),
                    reserved_stock=200.0,
                    available_stock=float(props.get("stock") or 2000) - 200.0,
                    goods_categories=["Food", "Water", "Medicine"],
                    operational_status="Operational",
                    base_status="Operational",
                    data_classification="imported",
                )
                db.add(dep)
                imported_count += 1
            elif dataset_kind == "destination" and gtype == "Point":
                lng, lat = geom["coordinates"][:2]
                dst = Destination(
                    destination_id=f"{st.code}-DST-IMP-{uuid.uuid4().hex[:4].upper()}",
                    state_id=st.id,
                    name=name,
                    destination_type=str(props.get("type") or "Remote Post"),
                    lat=float(lat),
                    lng=float(lng),
                    population_served=int(props.get("population") or 1500),
                    priority_tier=str(props.get("priority") or "High"),
                    data_classification="imported",
                )
                db.add(dst)
                imported_count += 1
    else:
        # CSV rows
        rows = parsed["rows"]
        required_cols = {"name", "lat", "lng"}
        if not required_cols.issubset({c.lower() for c in parsed["headers"]}):
            raise HTTPException(status_code=400, detail="CSV must include columns: name, lat, lng")
        for row in rows:
            norm = {k.lower(): v for k, v in row.items()}
            try:
                lat = float(norm["lat"])
                lng = float(norm["lng"])
            except (TypeError, ValueError):
                continue
            name = str(norm.get("name") or "Imported Facility")
            if dataset_kind == "depot":
                stock = float(norm.get("stock") or 2500)
                db.add(
                    Depot(
                        depot_id=f"{st.code}-IMP-{uuid.uuid4().hex[:4].upper()}",
                        state_id=st.id,
                        name=name,
                        facility_type=norm.get("facility_type") or "Local Depot",
                        lat=lat,
                        lng=lng,
                        storage_capacity=float(norm.get("capacity") or 5000),
                        current_stock=stock,
                        reserved_stock=200.0,
                        available_stock=max(0.0, stock - 200.0),
                        goods_categories=["Food", "Water", "Medicine"],
                        operational_status="Operational",
                        base_status="Operational",
                        data_classification="imported",
                    )
                )
                imported_count += 1
            else:
                db.add(
                    Destination(
                        destination_id=f"{st.code}-DST-IMP-{uuid.uuid4().hex[:4].upper()}",
                        state_id=st.id,
                        name=name,
                        destination_type=norm.get("type") or "Remote Post",
                        lat=lat,
                        lng=lng,
                        population_served=int(float(norm.get("population") or 1500)),
                        priority_tier=norm.get("priority") or "High",
                        data_classification="imported",
                    )
                )
                imported_count += 1

    if imported_count == 0:
        raise HTTPException(status_code=400, detail=f"No matching geometries/rows found for dataset_kind '{dataset_kind}'.")

    # Register/update imported DataSource transparency record
    src_code = f"USER-IMP-{st.code}"
    existing_src = db.query(DataSource).filter(DataSource.code == src_code).first()
    if not existing_src:
        db.add(
            DataSource(
                code=src_code,
                name=f"Operator Uploaded ({file.filename})",
                data_type=dataset_kind,
                classification="imported",
                is_real=True,
                confidence=0.95,
                description=f"User-imported {dataset_kind} dataset in {st.name}.",
                license_info="Operator Provided",
            )
        )
    db.commit()
    return {"status": "imported", "imported_count": imported_count, "classification": "imported", "filename": file.filename}
