from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session
from app.models import Depot, Inventory, State


def list_depot_inventory(db: Session, state_id: Optional[int] = None) -> List[Dict[str, Any]]:
    q = db.query(Depot)
    if state_id is not None:
        q = q.filter(Depot.state_id == state_id)
    depots = q.order_by(Depot.depot_id).all()
    states = {s.id: s for s in db.query(State).all()}

    results = []
    for dep in depots:
        items = db.query(Inventory).filter(Inventory.depot_id == dep.id).all()
        low_stock_alerts = [
            f"{it.category} ({it.channel}): {round(it.available_stock, 1)} <= threshold {it.reorder_threshold}"
            for it in items
            if it.available_stock <= it.reorder_threshold
        ]
        st = states.get(dep.state_id)
        results.append(
            {
                "id": dep.id,
                "depot_id": dep.depot_id,
                "state_id": dep.state_id,
                "state_code": st.code if st else "",
                "state_name": st.name if st else "",
                "name": dep.name,
                "facility_type": dep.facility_type,
                "lat": dep.lat,
                "lng": dep.lng,
                "storage_capacity": dep.storage_capacity,
                "current_stock": round(dep.current_stock, 1),
                "reserved_stock": round(dep.reserved_stock, 1),
                "available_stock": round(dep.available_stock, 1),
                "operational_status": dep.operational_status,
                "replenishment_status": "Low Stock Alert" if low_stock_alerts else dep.replenishment_status,
                "low_stock_alerts": low_stock_alerts,
                "items": [
                    {
                        "id": it.id,
                        "category": it.category,
                        "channel": it.channel,
                        "current_stock": round(it.current_stock, 1),
                        "reserved_stock": round(it.reserved_stock, 1),
                        "available_stock": round(it.available_stock, 1),
                        "incoming_qty": round(it.incoming_qty, 1),
                        "outgoing_qty": round(it.outgoing_qty, 1),
                        "reorder_threshold": it.reorder_threshold,
                        "replenishment_status": "Low Stock" if it.available_stock <= it.reorder_threshold else "Adequate",
                    }
                    for it in items
                ],
            }
        )
    return results


def adjust_depot_inventory(
    db: Session,
    depot_id: str,
    category: str,
    channel: str,
    delta_qty: float,
    action: str = "replenish",
) -> Dict[str, Any]:
    """
    Explicit confirmed inventory transaction (replenish or confirmed dispatch deduction).
    """
    dep = db.query(Depot).filter(Depot.depot_id == depot_id).first()
    if not dep:
        raise ValueError("Depot not found")

    inv = (
        db.query(Inventory)
        .filter(Inventory.depot_id == dep.id, Inventory.category == category, Inventory.channel == channel)
        .first()
    )
    if not inv:
        inv = Inventory(
            depot_id=dep.id,
            category=category,
            channel=channel,
            current_stock=0.0,
            reserved_stock=0.0,
            available_stock=0.0,
            reorder_threshold=100.0,
        )
        db.add(inv)
        db.flush()

    if action == "dispatch":
        qty = abs(delta_qty)
        if inv.available_stock < qty:
            raise ValueError(f"Insufficient available stock in {depot_id} for {category} ({channel}).")
        inv.current_stock = round(max(0.0, inv.current_stock - qty), 1)
        inv.outgoing_qty = round(inv.outgoing_qty + qty, 1)
    else:
        inv.current_stock = round(max(0.0, inv.current_stock + delta_qty), 1)

    inv.available_stock = round(max(0.0, inv.current_stock - inv.reserved_stock), 1)
    inv.replenishment_status = "Low Stock" if inv.available_stock <= inv.reorder_threshold else "Adequate"
    inv.last_updated = datetime.now(timezone.utc)

    # Recompute depot totals
    all_items = db.query(Inventory).filter(Inventory.depot_id == dep.id).all()
    dep.current_stock = round(sum(i.current_stock for i in all_items), 1)
    dep.reserved_stock = round(sum(i.reserved_stock for i in all_items), 1)
    dep.available_stock = round(sum(i.available_stock for i in all_items), 1)
    db.commit()
    return {"depot_id": dep.depot_id, "category": category, "available_stock": inv.available_stock}
