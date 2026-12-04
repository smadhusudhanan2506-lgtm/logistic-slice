from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import State
from app.services.slice_supply_service import (
    get_state_supply_slicing,
    get_slice_supply_detail,
    recalculate_slice_supply,
    allocate_goods_to_slice,
    find_alternative_depot_for_slice,
    override_slice_channel_priority,
    get_regional_supply_distribution,
)

router = APIRouter(prefix="/api/supply-slicing")


class AllocateReq(BaseModel):
    channel: str = "CRITICAL"
    depot_id: str
    quantity: float = Field(gt=0)


class AltDepotReq(BaseModel):
    channel: str = "CRITICAL"


class PriorityReq(BaseModel):
    channel: str
    priority: str  # Critical, High, Standard, Low


@router.get("/regional")
def regional_supply_distribution(db: Session = Depends(get_db)):
    return get_regional_supply_distribution(db)


@router.get("/state/{state_code}")
def state_supply_slicing(state_code: str, db: Session = Depends(get_db)):
    try:
        return get_state_supply_slicing(db, state_code)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/state/{state_code}/recalculate")
def recalc_state_supply(state_code: str, db: Session = Depends(get_db)):
    st = db.query(State).filter(State.code == state_code.upper()).first()
    if not st:
        raise HTTPException(status_code=404, detail="State not found")
    return recalculate_slice_supply(db, st.id)


@router.get("/slice/{slice_id}")
def slice_supply_detail(slice_id: str, db: Session = Depends(get_db)):
    try:
        return get_slice_supply_detail(db, slice_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/slice/{slice_id}/allocate")
def allocate_slice_goods(slice_id: str, req: AllocateReq, db: Session = Depends(get_db)):
    try:
        return allocate_goods_to_slice(db, slice_id, req.channel, req.depot_id, req.quantity)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/slice/{slice_id}/alternative-depot")
def alt_depot_slice(slice_id: str, req: AltDepotReq, db: Session = Depends(get_db)):
    try:
        return find_alternative_depot_for_slice(db, slice_id, req.channel)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/slice/{slice_id}/priority")
def set_slice_priority(slice_id: str, req: PriorityReq, db: Session = Depends(get_db)):
    try:
        return override_slice_channel_priority(db, slice_id, req.channel, req.priority)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
