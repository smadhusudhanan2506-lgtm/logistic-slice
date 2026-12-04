from typing import List, Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.capacity_slicing_service import (
    load_capacity_profiles,
    load_geography_hazards,
    save_stock_reports,
    list_stock_reports,
)

router = APIRouter(prefix="/api/capacity-slicing")


class StockReportItem(BaseModel):
    report_id: str
    state_code: str
    post_id: str
    post_name: str
    category: str = "critical"
    reported_stock: float
    daily_consumption: float = 35.0
    reported_at: Optional[str] = None


class SyncReportsReq(BaseModel):
    reports: List[StockReportItem]


@router.get("/profiles")
def get_profiles():
    return load_capacity_profiles()


@router.get("/geography")
def get_geography():
    return load_geography_hazards()


@router.get("/stock-reports/{state_code}")
def get_state_reports(state_code: str, db: Session = Depends(get_db)):
    return {"reports": list_stock_reports(db, state_code)}


@router.post("/stock-reports/sync")
def sync_state_reports(req: SyncReportsReq, db: Session = Depends(get_db)):
    return save_stock_reports(db, [r.model_dump() for r in req.reports])
