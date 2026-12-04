import uuid
from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session
from app.models import Depot, Destination, Shipment
from app.services.inventory_service import adjust_depot_inventory
from app.services.route_optimisation_service import find_optimal_route


VALID_STATUSES = {
    "Planned",
    "Prepared",
    "Dispatched",
    "In transit",
    "Delayed",
    "Rerouted",
    "Delivered",
    "Cancelled",
}


def list_shipments(db: Session, state_id: Optional[int] = None) -> List[Shipment]:
    q = db.query(Shipment)
    if state_id is not None:
        q = q.filter(Shipment.state_id == state_id)
    return q.order_by(Shipment.id.desc()).all()


def create_shipment(
    db: Session,
    state_id: int,
    origin_depot_id: str,
    destination_id: str,
    goods_category: str,
    supply_channel: str,
    quantity: float,
    transport_mode: str = "road",
    vehicle_assignment: str = "4x4 Supply Truck",
) -> Shipment:
    dep = db.query(Depot).filter(Depot.state_id == state_id, Depot.depot_id == origin_depot_id).first()
    dst = db.query(Destination).filter(Destination.state_id == state_id, Destination.destination_id == destination_id).first()
    if not dep or not dst:
        raise ValueError("Origin depot or destination not found in selected state")

    route = find_optimal_route(db, state_id, origin_depot_id, destination_id, ignore_blocks=False)
    route_geom = (
        route["geometry_geojson"]
        if route
        else {"type": "LineString", "coordinates": [[dep.lng, dep.lat], [dst.lng, dst.lat]]}
    )
    est_hours = round(route["estimated_time_min"] / 60.0, 1) if route else 8.0
    modes = "+".join(route["transport_modes"]) if route else transport_mode

    shp = Shipment(
        shipment_id=f"SHP-{uuid.uuid4().hex[:6].upper()}",
        state_id=state_id,
        origin_depot_id=dep.depot_id,
        destination_id=dst.destination_id,
        assigned_slice_id=dst.slice_id or "UNASSIGNED",
        goods_category=goods_category,
        supply_channel=supply_channel,
        quantity=quantity,
        transport_mode=modes,
        assigned_route_code=f"RT-{uuid.uuid4().hex[:5].upper()}",
        original_route_geojson=route_geom,
        active_route_geojson=route_geom,
        status="Planned",
        packing_status="Pending",
        dispatch_readiness="Awaiting Prep",
        vehicle_assignment=vehicle_assignment,
        priority_level="Critical" if supply_channel == "CRITICAL" else "High",
        estimated_delivery_hours=est_hours,
        simulated_progress_pct=0.0,
        current_lat=dep.lat,
        current_lng=dep.lng,
        is_simulated_movement=True,
    )
    db.add(shp)
    db.commit()
    db.refresh(shp)
    return shp


def _interpolate_position(coords: List[List[float]], progress_pct: float) -> tuple:
    if not coords:
        return (None, None)
    if len(coords) == 1 or progress_pct <= 0:
        return (coords[0][1], coords[0][0])
    if progress_pct >= 100:
        return (coords[-1][1], coords[-1][0])

    total_segs = len(coords) - 1
    scaled = (progress_pct / 100.0) * total_segs
    idx = min(total_segs - 1, int(scaled))
    local_t = scaled - idx
    p0 = coords[idx]
    p1 = coords[idx + 1]
    lng = p0[0] + (p1[0] - p0[0]) * local_t
    lat = p0[1] + (p1[1] - p0[1]) * local_t
    return (round(lat, 5), round(lng, 5))


def update_shipment_status(
    db: Session,
    shipment_id: str,
    new_status: str,
    advance_progress_pct: Optional[float] = None,
) -> Shipment:
    if new_status not in VALID_STATUSES:
        raise ValueError(f"Invalid shipment status '{new_status}'")

    shp = db.query(Shipment).filter(Shipment.shipment_id == shipment_id).first()
    if not shp:
        raise ValueError("Shipment not found")

    prev_status = shp.status
    shp.status = new_status

    if new_status == "Prepared":
        shp.packing_status = "Packed"
        shp.dispatch_readiness = "Ready for Dispatch"
    elif new_status == "Dispatched":
        shp.packing_status = "Ready for Dispatch"
        shp.dispatch_readiness = "Dispatched"
        if prev_status in ("Planned", "Prepared"):
            # Confirmed dispatch deducts inventory safely
            try:
                adjust_depot_inventory(
                    db,
                    shp.origin_depot_id,
                    shp.goods_category,
                    shp.supply_channel,
                    shp.quantity,
                    action="dispatch",
                )
            except ValueError:
                pass
        shp.simulated_progress_pct = max(shp.simulated_progress_pct, 15.0)
    elif new_status in ("In transit", "Rerouted"):
        shp.simulated_progress_pct = (
            advance_progress_pct
            if advance_progress_pct is not None
            else min(90.0, shp.simulated_progress_pct + 25.0)
        )
    elif new_status == "Delivered":
        shp.simulated_progress_pct = 100.0
        shp.reverse_logistics_status = "Empty Fleet Returning"
    elif new_status == "Cancelled":
        shp.dispatch_readiness = "Cancelled"

    coords = (shp.active_route_geojson or {}).get("coordinates", [])
    lat, lng = _interpolate_position(coords, shp.simulated_progress_pct)
    if lat is not None and lng is not None:
        shp.current_lat = lat
        shp.current_lng = lng

    db.commit()
    db.refresh(shp)
    return shp


def advance_all_simulated_movements(db: Session, state_id: int) -> List[Shipment]:
    shipments = (
        db.query(Shipment)
        .filter(Shipment.state_id == state_id, Shipment.status.in_(["Dispatched", "In transit", "Rerouted"]))
        .all()
    )
    for shp in shipments:
        next_pct = min(100.0, shp.simulated_progress_pct + 20.0)
        shp.simulated_progress_pct = next_pct
        if next_pct >= 100.0:
            shp.status = "Delivered"
            shp.reverse_logistics_status = "Empty Fleet Returning"
        elif shp.status == "Dispatched":
            shp.status = "In transit"
        coords = (shp.active_route_geojson or {}).get("coordinates", [])
        lat, lng = _interpolate_position(coords, next_pct)
        if lat is not None and lng is not None:
            shp.current_lat = lat
            shp.current_lng = lng
    db.commit()
    return shipments
