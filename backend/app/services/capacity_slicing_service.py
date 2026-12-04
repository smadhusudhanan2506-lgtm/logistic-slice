import json
import os
from datetime import datetime, timezone
from typing import Any, Dict, List
from sqlalchemy.orm import Session

from app.models import PostStockReport, State, Destination, TransportSegment, Depot

DATA_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data"))


def load_capacity_profiles() -> Dict[str, Any]:
    with open(os.path.join(DATA_DIR, "capacity_profiles.json"), encoding="utf-8") as f:
        return json.load(f)


def load_geography_hazards() -> Dict[str, Any]:
    with open(os.path.join(DATA_DIR, "geography_hazards.json"), encoding="utf-8") as f:
        return json.load(f)


def save_stock_reports(db: Session, reports: List[Dict[str, Any]]) -> Dict[str, Any]:
    saved = 0
    for r in reports:
        rid = r["report_id"]
        existing = db.query(PostStockReport).filter(PostStockReport.report_id == rid).first()
        if existing:
            existing.reported_stock = float(r["reported_stock"])
            existing.daily_consumption = float(r.get("daily_consumption", 35.0))
            existing.synced = True
        else:
            db.add(
                PostStockReport(
                    report_id=rid,
                    state_code=r["state_code"].upper(),
                    post_id=r["post_id"],
                    post_name=r.get("post_name", r["post_id"]),
                    category=r.get("category", "critical"),
                    reported_stock=float(r["reported_stock"]),
                    daily_consumption=float(r.get("daily_consumption", 35.0)),
                    reported_at=datetime.fromisoformat(r["reported_at"].replace("Z", "+00:00"))
                    if r.get("reported_at")
                    else datetime.now(timezone.utc),
                    synced=True,
                )
            )
        saved += 1
    db.commit()
    return {"synced_count": saved}


def list_stock_reports(db: Session, state_code: str) -> List[Dict[str, Any]]:
    rows = (
        db.query(PostStockReport)
        .filter(PostStockReport.state_code == state_code.upper())
        .order_by(PostStockReport.reported_at.desc())
        .all()
    )
    return [
        {
            "report_id": r.report_id,
            "state_code": r.state_code,
            "post_id": r.post_id,
            "post_name": r.post_name,
            "category": r.category,
            "reported_stock": r.reported_stock,
            "daily_consumption": r.daily_consumption,
            "reported_at": r.reported_at.isoformat() if r.reported_at else "",
            "synced": r.synced,
        }
        for r in rows
    ]
