from typing import Optional
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.cross_border_service import (
    get_cross_border_overview,
    get_hazard_intelligence,
    simulate_country_blockade,
    reset_cross_border_simulations,
    get_combined_scenario_comparison,
    add_or_update_dependency,
    delete_dependency,
    elevate_dependency_priority,
    act_on_preemptive_plan,
    import_dependencies_csv,
    export_dependency_template_csv,
)
from app.services.state_service import get_regional_overview

router = APIRouter(prefix="/api/cross-border")


class BlockadeSimulateReq(BaseModel):
    country_name: str
    scope: str = "entire"  # entire, gateway, corridor, category, product
    target_filter: str = ""
    disruption_mode: str = "Full"  # Full, Partial, Corridor, Product
    partial_reduction_pct: float = Field(default=100.0, ge=0.0, le=100.0)
    duration_days: float = Field(default=20.0, ge=1.0, le=180.0)
    replenishment_delay_days: float = Field(default=5.0, ge=0.0, le=90.0)


class BlockadeResetReq(BaseModel):
    country_name: Optional[str] = None


class DependencyReq(BaseModel):
    supplier_country: str
    receiving_state: str
    receiving_district: str = "Statewide"
    receiving_slice: Optional[str] = None
    product_name: str
    product_category: str = "Medicine"
    supply_channel: str = "REGULAR"
    supply_quantity: float = Field(default=1000.0, ge=0.0)
    supply_unit: str = "units"
    estimated_supply_share: float = Field(default=50.0, ge=0.0, le=100.0)
    replenishment_frequency_days: float = Field(default=10.0, ge=1.0)
    lead_time_days: float = Field(default=4.0, ge=0.0)
    current_stock: float = Field(default=2000.0, ge=0.0)
    reserved_stock: float = Field(default=200.0, ge=0.0)
    avg_daily_consumption: float = Field(default=100.0, gt=0.0)
    alternative_supplier: str = "Domestic Regional Buffer"
    domestic_alternative_depot: str = "AS-WH-GHY"
    import_gateway_or_corridor: str = "Configured Border Gateway"
    data_source: str = "Operator Manual Configuration"
    verification_status: str = "Verified"
    is_synthetic: bool = False


class ElevateReq(BaseModel):
    elevate: bool = True


class PreemptiveActionReq(BaseModel):
    status: str  # Approved, Modified, Rejected
    operator_note: str = ""
    modified_qty: Optional[float] = None
    modified_depot: Optional[str] = None


@router.get("/overview")
def cross_border_overview(db: Session = Depends(get_db)):
    return get_cross_border_overview(db)


@router.get("/hazards")
def cross_border_hazards(db: Session = Depends(get_db)):
    return get_hazard_intelligence(db)


@router.post("/simulate")
def simulate_blockade(req: BlockadeSimulateReq, db: Session = Depends(get_db)):
    try:
        res = simulate_country_blockade(
            db,
            country_name=req.country_name,
            scope=req.scope,
            target_filter=req.target_filter,
            disruption_mode=req.disruption_mode,
            partial_reduction_pct=req.partial_reduction_pct,
            duration_days=req.duration_days,
            replenishment_delay_days=req.replenishment_delay_days,
        )
        res["cross_border"] = get_cross_border_overview(db)
        res["overview"] = get_regional_overview(db)
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/reset")
def reset_blockade(req: BlockadeResetReq | None = None, db: Session = Depends(get_db)):
    res = reset_cross_border_simulations(db, country_name=req.country_name if req else None)
    res["cross_border"] = get_cross_border_overview(db)
    res["overview"] = get_regional_overview(db)
    return res


@router.get("/combined-comparison/{state_code}")
def combined_comparison(state_code: str, db: Session = Depends(get_db)):
    try:
        return get_combined_scenario_comparison(db, state_code)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/dependencies")
def create_dependency(req: DependencyReq, db: Session = Depends(get_db)):
    try:
        dep = add_or_update_dependency(db, req.model_dump())
        return {"dependency_id": dep.dependency_id, "status": "created"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.put("/dependencies/{dependency_id}")
def update_dependency(dependency_id: str, req: DependencyReq, db: Session = Depends(get_db)):
    try:
        dep = add_or_update_dependency(db, req.model_dump(), dependency_id=dependency_id)
        return {"dependency_id": dep.dependency_id, "status": "updated"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/dependencies/{dependency_id}")
def remove_dependency(dependency_id: str, db: Session = Depends(get_db)):
    try:
        delete_dependency(db, dependency_id)
        return {"status": "deleted", "dependency_id": dependency_id}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/dependencies/{dependency_id}/elevate")
def elevate_priority(dependency_id: str, req: ElevateReq, db: Session = Depends(get_db)):
    try:
        dep = elevate_dependency_priority(db, dependency_id, req.elevate)
        return {"dependency_id": dep.dependency_id, "elevated_to_critical": dep.elevated_to_critical}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/dependencies/upload")
async def upload_dependencies(file: UploadFile = File(...), db: Session = Depends(get_db)):
    content = await file.read()
    try:
        return import_dependencies_csv(db, content, file.filename or "dependencies.csv")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/dependencies/template")
def download_template():
    csv_text = export_dependency_template_csv()
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="logislice_cross_border_template.csv"'},
    )


@router.post("/preemptive-plans/{plan_code}")
def act_on_plan(plan_code: str, req: PreemptiveActionReq, db: Session = Depends(get_db)):
    try:
        p = act_on_preemptive_plan(
            db,
            plan_code,
            req.status,
            operator_note=req.operator_note,
            modified_qty=req.modified_qty,
            modified_depot=req.modified_depot,
        )
        return {"plan_code": p.plan_code, "status": p.status}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
