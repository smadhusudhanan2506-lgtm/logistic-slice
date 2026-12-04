from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import AdvancePreparationPlan, ProductClassificationOverride, State
from app.services.intelligence_service import (
    COUNTRY_TRADE_PROFILES,
    STATE_TRADE_PROFILES,
    export_prep_plan_pdf,
    generate_advance_preparation_plan,
    get_state_intelligence_bundle,
    run_assam_unified_demo,
)
from app.services.supply_chain_service import calculate_dynamic_supply_allocation
from app.services.ai_decision_service import generate_recommendations_for_state


router = APIRouter(prefix="/api/intelligence", tags=["intelligence"])


class DamageUpdateReq(BaseModel):
    disaster_type: Optional[str] = None
    intensity: Optional[float] = None
    total_area_sq_km: Optional[float] = None
    infrastructure_damage_pct: Optional[float] = None
    affected_population: Optional[int] = None
    damaged_buildings: Optional[int] = None
    road_damage_pct: Optional[float] = None
    bridge_damage_count: Optional[int] = None
    hospital_disruption_pct: Optional[float] = None
    healthcare_damage_pct: Optional[float] = None
    electricity_disruption_pct: Optional[float] = None
    water_disruption_pct: Optional[float] = None
    agriculture_loss_pct: Optional[float] = None
    food_disruption_pct: Optional[float] = None
    transport_accessibility_pct: Optional[float] = None
    affected_remote_posts: Optional[int] = None
    duration_hours: Optional[float] = None


class ClassifyProductReq(BaseModel):
    state_code: str
    product_name: str
    channel: str  # CRITICAL, REGULAR, BULK
    urgency: str  # EMERGENCY, HIGH, STANDARD, LOW
    reason: str = "Operator classification update"


class PrepPlanActionReq(BaseModel):
    status: str  # Approved, Modified, Draft
    operator_note: str = ""
    updated_products: Optional[Any] = None


@router.get("/states/{state_code}")
def get_state_intelligence(state_code: str, db: Session = Depends(get_db)):
    try:
        return get_state_intelligence_bundle(db, state_code, persist_assessment=False)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/states/{state_code}/damage-update")
def update_damage_and_recalculate(state_code: str, req: DamageUpdateReq, db: Session = Depends(get_db)):
    st = db.query(State).filter(State.code == state_code.upper()).first()
    if not st:
        raise HTTPException(status_code=404, detail="State not found")

    overrides = {k: v for k, v in req.model_dump().items() if v is not None}
    calculate_dynamic_supply_allocation(db, st.id, is_revised=True, persist=True)
    generate_recommendations_for_state(db, st.id)
    return get_state_intelligence_bundle(db, st.code, damage_overrides=overrides, persist_assessment=True)


@router.post("/products/classify")
def override_product_classification(req: ClassifyProductReq, db: Session = Depends(get_db)):
    st = db.query(State).filter(State.code == req.state_code.upper()).first()
    if not st:
        raise HTTPException(status_code=404, detail="State not found")
    existing = (
        db.query(ProductClassificationOverride)
        .filter(
            ProductClassificationOverride.state_code == st.code,
            ProductClassificationOverride.product_name == req.product_name,
        )
        .first()
    )
    if existing:
        existing.channel = req.channel.upper()
        existing.urgency = req.urgency.upper()
        existing.reason = req.reason
    else:
        db.add(
            ProductClassificationOverride(
                state_code=st.code,
                product_name=req.product_name,
                channel=req.channel.upper(),
                urgency=req.urgency.upper(),
                reason=req.reason,
            )
        )
    db.commit()
    return {"status": "updated", "product_name": req.product_name, "channel": req.channel.upper(), "urgency": req.urgency.upper()}


@router.get("/trade-profiles")
def get_trade_profiles():
    return {
        "countries": COUNTRY_TRADE_PROFILES,
        "states": STATE_TRADE_PROFILES,
    }


@router.post("/states/{state_code}/prep-plan")
def create_prep_plan(state_code: str, db: Session = Depends(get_db)):
    try:
        return generate_advance_preparation_plan(db, state_code)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/states/{state_code}/prep-plans")
def list_prep_plans(state_code: str, db: Session = Depends(get_db)):
    plans = (
        db.query(AdvancePreparationPlan)
        .filter(AdvancePreparationPlan.state_code == state_code.upper())
        .order_by(AdvancePreparationPlan.id.desc())
        .limit(8)
        .all()
    )
    return {"plans": [{**(p.payload_json or {}), "status": p.status, "operator_note": p.operator_note} for p in plans]}


@router.post("/prep-plan/{plan_code}/action")
def act_on_prep_plan(plan_code: str, req: PrepPlanActionReq, db: Session = Depends(get_db)):
    rec = db.query(AdvancePreparationPlan).filter(AdvancePreparationPlan.plan_code == plan_code).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Preparation plan not found")
    rec.status = req.status
    rec.operator_note = req.operator_note
    if req.updated_products is not None:
        payload = dict(rec.payload_json or {})
        payload["products"] = req.updated_products
        payload["status"] = req.status
        rec.payload_json = payload
    else:
        payload = dict(rec.payload_json or {})
        payload["status"] = req.status
        rec.payload_json = payload
    db.commit()
    return {"plan_code": rec.plan_code, "status": rec.status}


@router.get("/prep-plan/{plan_code}/pdf")
def download_prep_plan_pdf(plan_code: str, db: Session = Depends(get_db)):
    try:
        pdf_bytes = export_prep_plan_pdf(db, plan_code)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="logislice_{plan_code}.pdf"'},
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/demo/assam-unified")
def trigger_assam_unified_demo(db: Session = Depends(get_db)):
    try:
        return run_assam_unified_demo(db)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
