from datetime import datetime, timezone
import hashlib
import uuid
from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session

from app.models import (
    State,
    District,
    GeographicalSlice,
    Depot,
    Destination,
    Inventory,
    Goods,
    TransportSegment,
    DisasterScenario,
    CrossBorderSupplyDependency,
    SliceDemand,
    SliceInventory,
    StateSupplySummary,
    Shipment,
)
from app.services.gis_service import haversine_km
from app.services.route_optimisation_service import find_optimal_route


CHANNEL_PRODUCTS = {
    "CRITICAL": ("Emergency Medicines & Trauma Kits", 4.5, 0.03, 8.0, 0.90),
    "REGULAR": ("Daily Food Rations & Hygiene Kits", 2.0, 0.015, 24.0, 0.60),
    "BULK": ("Food Grains, Potable Water & Fuel", 45.0, 0.07, 48.0, 0.45),
}


def _slice_active_channels(sl: GeographicalSlice, has_dest: bool, idx_seed: int) -> List[str]:
    """Determines realistic multi-channel requirements per slice (always supports 1-3 channels simultaneously)."""
    if has_dest or sl.affected_percentage > 0:
        return ["CRITICAL", "REGULAR", "BULK"]
    mod = idx_seed % 6
    if mod == 0:
        return ["CRITICAL", "REGULAR", "BULK"]
    if mod == 1:
        return ["CRITICAL", "REGULAR"]
    if mod == 2:
        return ["REGULAR", "BULK"]
    if mod == 3:
        return ["CRITICAL"]
    if mod == 4:
        return ["REGULAR"]
    return ["BULK"]


def sync_slice_supply_for_state(db: Session, state_id: int) -> None:
    """Ensures every current GeographicalSlice in a state has SliceDemand & SliceInventory records."""
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()
    if not slices:
        return

    existing_slice_ids = {
        row[0]
        for row in db.query(SliceDemand.slice_id).filter(SliceDemand.state_id == state_id).distinct().all()
    }
    current_slice_ids = {s.slice_id for s in slices}

    # Remove stale slice supply records for slices that no longer exist (e.g. grid -> hex switch)
    stale_ids = existing_slice_ids - current_slice_ids
    if stale_ids:
        db.query(SliceDemand).filter(
            SliceDemand.state_id == state_id, SliceDemand.slice_id.in_(list(stale_ids))
        ).delete(synchronize_session=False)
        db.query(SliceInventory).filter(
            SliceInventory.state_id == state_id, SliceInventory.slice_id.in_(list(stale_ids))
        ).delete(synchronize_session=False)

    destinations = db.query(Destination).filter(Destination.state_id == state_id).all()
    dest_slices = {d.slice_id for d in destinations if d.slice_id}
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    depot_id_map = {d.id: d for d in depots}

    for sl in slices:
        if sl.slice_id in existing_slice_ids:
            continue

        h = int(hashlib.md5(sl.slice_id.encode("utf-8")).hexdigest()[:6], 16)
        has_dest = sl.slice_id in dest_slices
        channels = _slice_active_channels(sl, has_dest, h)

        src_dep = depot_id_map.get(sl.nearest_warehouse_id) or (depots[0] if depots else None)
        alt_dep = depot_id_map.get(sl.alternative_warehouse_id) or (depots[1] if len(depots) > 1 else src_dep)

        for ch in channels:
            prod_name, u_wt, u_vol, ddl, urg = CHANNEL_PRODUCTS[ch]
            base_qty = (
                sl.critical_demand
                if ch == "CRITICAL"
                else (sl.regular_demand if ch == "REGULAR" else sl.bulk_demand)
            )
            req_qty = max(25.0, round(base_qty, 1))
            daily_dem = max(4.0, round(req_qty / 5.0, 1))

            # Deterministic varied stock ratio so some slices show Sufficient, High Demand, or Tight coverage
            ratio = 1.25 if (h % 4 != 0) else 0.72
            if ch == "CRITICAL" and has_dest and (h % 3 == 0):
                ratio = 0.80
            avail_qty = round(req_qty * ratio, 1)
            res_qty = round(avail_qty * 0.12, 1)

            db.add(
                SliceDemand(
                    slice_id=sl.slice_id,
                    state_id=state_id,
                    district_id=sl.district_id,
                    product_name=prod_name,
                    channel=ch,
                    base_required_qty=req_qty,
                    required_qty=req_qty,
                    forecast_daily_demand=daily_dem,
                    urgency_score=urg,
                    deadline_hours=ddl,
                    weight_kg=round(req_qty * u_wt, 1),
                    volume_m3=round(req_qty * u_vol, 2),
                    priority="Critical" if ch == "CRITICAL" else ("High" if has_dest else "Standard"),
                )
            )
            db.add(
                SliceInventory(
                    slice_id=sl.slice_id,
                    state_id=state_id,
                    channel=ch,
                    base_available_qty=avail_qty,
                    available_qty=avail_qty,
                    reserved_qty=res_qty,
                    allocated_qty=0.0,
                    shortage_qty=0.0,
                    stock_coverage_days=round(max(0.5, (avail_qty - res_qty) / daily_dem), 1),
                    storage_capacity=round(max(500.0, req_qty * 2.4), 1),
                    transport_capacity=round(max(300.0, req_qty * 1.6), 1),
                    priority="Critical" if ch == "CRITICAL" else "Standard",
                    source_depot_id=src_dep.depot_id if src_dep else None,
                    alternative_depot_id=alt_dep.depot_id if alt_dep else None,
                    original_route=f"{src_dep.name if src_dep else 'Regional Hub'} → {sl.slice_id}",
                    revised_route=f"{src_dep.name if src_dep else 'Regional Hub'} → {sl.slice_id}",
                    estimated_delivery_min=round(45.0 + (h % 90), 1),
                    delivery_status="Scheduled",
                )
            )

    db.commit()


def recalculate_slice_supply(db: Session, state_id: int, is_revised: Optional[bool] = None) -> Dict[str, Any]:
    """
    Optimises slice-level CRITICAL, REGULAR, and BULK allocations respecting depot inventory caps,
    disaster surges/route blocks, and cross-border supply disruptions.
    """
    sync_slice_supply_for_state(db, state_id)
    state = db.query(State).filter(State.id == state_id).first()
    if not state:
        raise ValueError("State not found")

    active_dom = (
        db.query(DisasterScenario)
        .filter(DisasterScenario.state_id == state_id, DisasterScenario.status == "Active")
        .count()
        > 0
    )
    disrupted_cb = (
        db.query(CrossBorderSupplyDependency)
        .filter(
            CrossBorderSupplyDependency.receiving_state == state.code,
            CrossBorderSupplyDependency.disruption_mode != "None",
        )
        .all()
    )
    if is_revised is None:
        is_revised = active_dom or len(disrupted_cb) > 0

    slices = {s.slice_id: s for s in db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()}
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    depot_map = {d.depot_id: d for d in depots}
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()

    # Available depot stock by (depot_id, channel)
    inventories = db.query(Inventory).filter(Inventory.depot_id.in_([d.id for d in depots])).all() if depots else []
    depot_id_to_code = {d.id: d.depot_id for d in depots}
    depot_pool: Dict[str, Dict[str, float]] = {d.depot_id: {"CRITICAL": 0.0, "REGULAR": 0.0, "BULK": 0.0} for d in depots}
    for inv in inventories:
        dc = depot_id_to_code.get(inv.depot_id)
        if dc and inv.channel in depot_pool[dc]:
            dep = depot_map[dc]
            factor = 1.0
            if dep.operational_status == "Offline":
                factor = 0.0
            elif dep.operational_status == "Disrupted":
                factor = 0.45
            elif dep.operational_status == "Restricted":
                factor = 0.75
            depot_pool[dc][inv.channel] += inv.available_stock * factor

    # Blocked slices from transport segments
    blocked_slice_ids = set()
    risky_slice_ids = set()
    for sg in segments:
        if sg.current_status == "Blocked":
            blocked_slice_ids.update(sg.connected_slices or [])
        elif sg.current_status in ("High Risk", "Partially Accessible"):
            risky_slice_ids.update(sg.connected_slices or [])

    cb_by_slice_chan: Dict[tuple, CrossBorderSupplyDependency] = {}
    for cb in disrupted_cb:
        if cb.receiving_slice:
            ch = "CRITICAL" if cb.elevated_to_critical else cb.supply_channel
            cb_by_slice_chan[(cb.receiving_slice, ch)] = cb

    demands = db.query(SliceDemand).filter(SliceDemand.state_id == state_id).all()
    inv_rows = db.query(SliceInventory).filter(SliceInventory.state_id == state_id).all()
    inv_map = {(r.slice_id, r.channel): r for r in inv_rows}

    # Priority order: CRITICAL (or elevated priority) first, then REGULAR, then BULK, with affected slices prioritized
    prio_rank = {"Critical": 0, "High": 1, "Standard": 2, "Low": 3}
    sorted_demands = sorted(
        demands,
        key=lambda d: (
            0 if d.channel == "CRITICAL" or d.priority == "Critical" else (1 if d.channel == "REGULAR" else 2),
            prio_rank.get(d.priority, 2),
            -(slices[d.slice_id].affected_percentage if d.slice_id in slices else 0.0),
        ),
    )

    for dm in sorted_demands:
        sl = slices.get(dm.slice_id)
        if not sl:
            continue
        sinv = inv_map.get((dm.slice_id, dm.channel))
        if not sinv:
            continue

        # 1. Recalculate demand from domestic disaster + cross-border disruption
        # Disasters surge CRITICAL emergency needs and defer non-emergency BULK tonnage
        if active_dom:
            if dm.channel == "CRITICAL":
                surge = 2.4 + (sl.affected_percentage / 100.0) * 1.9
            elif dm.channel == "REGULAR":
                surge = 1.18 + (sl.affected_percentage / 100.0) * 0.45
            else:
                surge = max(0.22, 0.45 - (sl.affected_percentage / 100.0) * 0.18)
        else:
            surge = 1.0
            if sl.affected_percentage > 0:
                surge += (sl.affected_percentage / 100.0) * (0.55 if dm.channel == "CRITICAL" else 0.30)
        cb_hit = cb_by_slice_chan.get((dm.slice_id, dm.channel))
        if cb_hit:
            surge += 0.35 if dm.channel != "BULK" else -0.10

        dm.required_qty = round(dm.base_required_qty * surge, 1)
        prod_name, u_wt, u_vol, _, _ = CHANNEL_PRODUCTS[dm.channel]
        dm.weight_kg = round(dm.required_qty * u_wt, 1)
        dm.volume_m3 = round(dm.required_qty * u_vol, 2)

        # 2. Usable local slice stock
        usable_local = max(0.0, sinv.base_available_qty - sinv.reserved_qty)
        if cb_hit:
            # Cross-border stoppage reduces local replenishment buffer
            usable_local = round(usable_local * 0.65, 1)
        sinv.available_qty = round(usable_local, 1)

        net_needed = max(0.0, dm.required_qty - usable_local)

        # 3. Choose accessible source depot (shift to alternative if primary disrupted or cut off)
        chosen_dep_id = sinv.source_depot_id
        chosen_dep = depot_map.get(chosen_dep_id) if chosen_dep_id else None
        route_disrupted = dm.slice_id in blocked_slice_ids or (chosen_dep and chosen_dep.operational_status != "Operational")

        if route_disrupted or not chosen_dep or depot_pool.get(chosen_dep.depot_id, {}).get(dm.channel, 0.0) < net_needed * 0.4:
            # Look for best operational depot with remaining stock
            candidates = sorted(
                [d for d in depots if d.operational_status != "Offline"],
                key=lambda d: (
                    0 if d.operational_status == "Operational" else 1,
                    -min(net_needed, depot_pool.get(d.depot_id, {}).get(dm.channel, 0.0)),
                    haversine_km(sl.centroid_lat, sl.centroid_lng, d.lat, d.lng),
                ),
            )
            if candidates:
                best = candidates[0]
                if chosen_dep and best.depot_id != chosen_dep.depot_id:
                    sinv.alternative_depot_id = best.depot_id
                    sinv.revised_route = f"{best.name} → Alternative Corridor → {dm.slice_id}"
                    sinv.estimated_delivery_min = round(max(40.0, haversine_km(sl.centroid_lat, sl.centroid_lng, best.lat, best.lng) * 2.1), 1)
                chosen_dep = best

        # 4. Allocate from depot pool without ever exceeding depot available inventory!
        alloc = 0.0
        if chosen_dep and net_needed > 0:
            pool_avail = depot_pool.get(chosen_dep.depot_id, {}).get(dm.channel, 0.0)
            cap_limit = sinv.transport_capacity
            alloc = round(min(net_needed, pool_avail, cap_limit), 1)
            depot_pool[chosen_dep.depot_id][dm.channel] = round(max(0.0, pool_avail - alloc), 1)

        total_covered = usable_local + alloc
        shortage = round(max(0.0, dm.required_qty - total_covered), 1)
        sinv.allocated_qty = alloc
        sinv.shortage_qty = shortage
        sinv.stock_coverage_days = round(total_covered / max(1.0, dm.forecast_daily_demand), 1)

        if shortage > 0.5:
            sinv.delivery_status = "Shortage"
            sinv.recommended_action = (
                f"Dispatch {shortage} {dm.channel} units from {sinv.alternative_depot_id or 'Regional Buffer'}; "
                f"{'corridor blocked, use multi-modal bypass' if route_disrupted else 'expedite replenishment'}."
            )
            sinv.rationale = (
                f"Demand {dm.required_qty} exceeds usable stock ({usable_local}) + depot alloc ({alloc})."
            )
        elif surge > 1.15 or dm.slice_id in risky_slice_ids or dm.priority == "Critical":
            sinv.delivery_status = "High Demand"
            sinv.recommended_action = f"Monitor {dm.channel} delivery via {chosen_dep.name if chosen_dep else 'Hub'}."
            sinv.rationale = f"Elevated demand ({dm.required_qty}) covered by {alloc} allocated units."
        else:
            sinv.delivery_status = "Sufficient"
            sinv.recommended_action = "Normal replenishment schedule sufficient."
            sinv.rationale = f"Local stock ({usable_local}) + depot supply ({alloc}) fully meets demand."

    # Update StateSupplySummary per channel
    db.query(StateSupplySummary).filter(StateSupplySummary.state_id == state_id).delete(synchronize_session=False)
    active_shps = (
        db.query(Shipment)
        .filter(Shipment.state_id == state_id, Shipment.status.notin_(["Delivered", "Cancelled"]))
        .count()
    )

    summary_out = {}
    for ch in ("CRITICAL", "REGULAR", "BULK"):
        ch_dems = [d for d in demands if d.channel == ch]
        ch_invs = [inv_map[(d.slice_id, ch)] for d in ch_dems if (d.slice_id, ch) in inv_map]
        req_slices = len(ch_dems)
        short_slices = sum(1 for r in ch_invs if r.delivery_status == "Shortage")
        suff_slices = sum(1 for r in ch_invs if r.delivery_status == "Sufficient")
        tot_dem = round(sum(d.required_qty for d in ch_dems), 1)
        tot_avail = round(sum(r.available_qty for r in ch_invs) + sum(p[ch] for p in depot_pool.values()), 1)
        tot_alloc = round(sum(r.allocated_qty for r in ch_invs), 1)
        tot_short = round(sum(r.shortage_qty for r in ch_invs), 1)
        st_status = "Shortage" if short_slices > 0 else ("Watch" if any(r.delivery_status == "High Demand" for r in ch_invs) else "Normal")

        db.add(
            StateSupplySummary(
                state_id=state_id,
                channel=ch,
                required_slices=req_slices,
                shortage_slices=short_slices,
                sufficient_slices=suff_slices,
                total_demand=tot_dem,
                total_available=tot_avail,
                total_allocated=tot_alloc,
                total_shortage=tot_short,
                active_deliveries=active_shps,
                status=st_status,
            )
        )
        summary_out[ch] = {
            "channel": ch,
            "required_slices": req_slices,
            "shortage_slices": short_slices,
            "sufficient_slices": suff_slices,
            "total_demand": tot_dem,
            "total_available": tot_avail,
            "total_allocated": tot_alloc,
            "total_shortage": tot_short,
            "active_deliveries": active_shps,
            "status": st_status,
        }

    db.commit()
    return summary_out


def get_state_supply_slicing(db: Session, state_code: str) -> Dict[str, Any]:
    state = db.query(State).filter(State.code == state_code.upper()).first()
    if not state:
        raise ValueError("State not found")

    if db.query(StateSupplySummary).filter(StateSupplySummary.state_id == state.id).count() == 0:
        recalculate_slice_supply(db, state.id)

    summaries = db.query(StateSupplySummary).filter(StateSupplySummary.state_id == state.id).all()
    summary_by_ch = {
        s.channel: {
            "channel": s.channel,
            "required_slices": s.required_slices,
            "shortage_slices": s.shortage_slices,
            "sufficient_slices": s.sufficient_slices,
            "total_demand": s.total_demand,
            "total_available": s.total_available,
            "total_allocated": s.total_allocated,
            "total_shortage": s.total_shortage,
            "active_deliveries": s.active_deliveries,
            "status": s.status,
        }
        for s in summaries
    }

    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state.id).all()
    demands = db.query(SliceDemand).filter(SliceDemand.state_id == state.id).all()
    invs = db.query(SliceInventory).filter(SliceInventory.state_id == state.id).all()

    dem_map = {(d.slice_id, d.channel): d for d in demands}
    inv_map = {(i.slice_id, i.channel): i for i in invs}

    slice_matrix = []
    for sl in slices:
        ch_details = {}
        req_channels = []
        for ch in ("CRITICAL", "REGULAR", "BULK"):
            dm = dem_map.get((sl.slice_id, ch))
            iv = inv_map.get((sl.slice_id, ch))
            if dm and iv:
                req_channels.append(ch)
                ch_details[ch] = {
                    "required_qty": dm.required_qty,
                    "available_qty": iv.available_qty,
                    "reserved_qty": iv.reserved_qty,
                    "allocated_qty": iv.allocated_qty,
                    "shortage_qty": iv.shortage_qty,
                    "stock_coverage_days": iv.stock_coverage_days,
                    "priority": dm.priority,
                    "source_depot_id": iv.source_depot_id,
                    "alternative_depot_id": iv.alternative_depot_id,
                    "delivery_status": iv.delivery_status,
                    "weight_kg": dm.weight_kg,
                    "volume_m3": dm.volume_m3,
                    "storage_capacity": iv.storage_capacity,
                    "transport_capacity": iv.transport_capacity,
                    "original_route": iv.original_route,
                    "revised_route": iv.revised_route,
                    "estimated_delivery_min": iv.estimated_delivery_min,
                    "recommended_action": iv.recommended_action,
                    "rationale": iv.rationale,
                }
        slice_matrix.append(
            {
                "slice_id": sl.slice_id,
                "channels_required": req_channels,
                "channels": ch_details,
                "affected_percentage": sl.affected_percentage,
                "risk_level": sl.risk_level,
            }
        )

    return {
        "state_code": state.code,
        "state_name": state.name,
        "affected_slices": sum(1 for s in slices if s.affected_percentage > 0),
        "channels": summary_by_ch,
        "slices": slice_matrix,
    }


def get_slice_supply_detail(db: Session, slice_id: str) -> Dict[str, Any]:
    sl = db.query(GeographicalSlice).filter(GeographicalSlice.slice_id == slice_id).first()
    if not sl:
        raise ValueError("Slice not found")
    state = db.query(State).filter(State.id == sl.state_id).first()
    dist = db.query(District).filter(District.id == sl.district_id).first() if sl.district_id else None
    sync_slice_supply_for_state(db, sl.state_id)
    if db.query(SliceInventory).filter(SliceInventory.slice_id == slice_id, SliceInventory.allocated_qty == 0).count() > 0:
        recalculate_slice_supply(db, sl.state_id)

    demands = db.query(SliceDemand).filter(SliceDemand.slice_id == slice_id).all()
    invs = db.query(SliceInventory).filter(SliceInventory.slice_id == slice_id).all()
    dem_map = {d.channel: d for d in demands}
    inv_map = {i.channel: i for i in invs}
    dests = db.query(Destination).filter(Destination.slice_id == slice_id).all()
    shipments = db.query(Shipment).filter(Shipment.assigned_slice_id == slice_id).all()
    cb_deps = db.query(CrossBorderSupplyDependency).filter(CrossBorderSupplyDependency.receiving_slice == slice_id).all()

    channels_out = {}
    for ch in ("CRITICAL", "REGULAR", "BULK"):
        dm = dem_map.get(ch)
        iv = inv_map.get(ch)
        if dm and iv:
            channels_out[ch] = {
                "product_name": dm.product_name,
                "required_qty": dm.required_qty,
                "available_qty": iv.available_qty,
                "reserved_qty": iv.reserved_qty,
                "allocated_qty": iv.allocated_qty,
                "shortage_qty": iv.shortage_qty,
                "stock_coverage_days": iv.stock_coverage_days,
                "forecast_daily_demand": dm.forecast_daily_demand,
                "deadline_hours": dm.deadline_hours,
                "priority": dm.priority,
                "weight_kg": dm.weight_kg,
                "volume_m3": dm.volume_m3,
                "storage_capacity": iv.storage_capacity,
                "transport_capacity": iv.transport_capacity,
                "source_depot_id": iv.source_depot_id,
                "alternative_depot_id": iv.alternative_depot_id,
                "original_route": iv.original_route,
                "revised_route": iv.revised_route,
                "estimated_delivery_min": iv.estimated_delivery_min,
                "delivery_status": iv.delivery_status,
                "recommended_action": iv.recommended_action,
                "rationale": iv.rationale,
            }

    return {
        "slice_id": sl.slice_id,
        "state_code": state.code if state else "",
        "state_name": state.name if state else "",
        "district_name": dist.name if dist else "General",
        "area_sq_km": sl.area_sq_km,
        "population_demand": sl.population_demand,
        "supported_destinations": [d.name for d in dests],
        "risk_level": sl.risk_level,
        "impact_status": sl.impact_status,
        "affected_percentage": sl.affected_percentage,
        "transport_connectivity": sl.transport_connectivity,
        "channels": channels_out,
        "cross_border_impacts": [
            {
                "dependency_id": cb.dependency_id,
                "supplier_country": cb.supplier_country,
                "product_name": cb.product_name,
                "status": cb.current_corridor_status,
            }
            for cb in cb_deps
        ],
        "shipments": [
            {
                "shipment_id": s.shipment_id,
                "supply_channel": s.supply_channel,
                "goods_category": s.goods_category,
                "quantity": s.quantity,
                "status": s.status,
                "transport_mode": s.transport_mode,
            }
            for s in shipments
        ],
    }


def allocate_goods_to_slice(
    db: Session,
    slice_id: str,
    channel: str,
    depot_id: str,
    quantity: float,
) -> Dict[str, Any]:
    sl = db.query(GeographicalSlice).filter(GeographicalSlice.slice_id == slice_id).first()
    if not sl:
        raise ValueError("Slice not found")
    dep = db.query(Depot).filter(Depot.depot_id == depot_id).first()
    if not dep:
        raise ValueError("Depot not found")
    if dep.operational_status == "Offline":
        raise ValueError(f"Depot {depot_id} is Offline")

    sinv = (
        db.query(SliceInventory)
        .filter(SliceInventory.slice_id == slice_id, SliceInventory.channel == channel)
        .first()
    )
    if not sinv:
        raise ValueError(f"Slice {slice_id} has no {channel} requirement configured.")

    if quantity <= 0 or quantity > dep.available_stock:
        raise ValueError(f"Quantity must be between 1 and available depot stock ({dep.available_stock}).")

    sinv.allocated_qty = round(sinv.allocated_qty + quantity, 1)
    sinv.shortage_qty = round(max(0.0, sinv.shortage_qty - quantity), 1)
    sinv.source_depot_id = dep.depot_id
    sinv.delivery_status = "Allocated" if sinv.shortage_qty <= 0 else "High Demand"
    sinv.rationale = f"Operator allocated {quantity} {channel} units from {dep.name}."

    # Create a planned shipment connecting depot -> slice destination
    dest = db.query(Destination).filter(Destination.slice_id == slice_id).first()
    if not dest:
        dest = db.query(Destination).filter(Destination.state_id == sl.state_id).first()
    if dest:
        route = find_optimal_route(db, sl.state_id, dep.depot_id, dest.destination_id, ignore_blocks=False)
        route_geom = (
            route["geometry_geojson"]
            if route
            else {"type": "LineString", "coordinates": [[dep.lng, dep.lat], [sl.centroid_lng, sl.centroid_lat]]}
        )
        db.add(
            Shipment(
                shipment_id=f"SHP-{uuid.uuid4().hex[:6].upper()}",
                state_id=sl.state_id,
                origin_depot_id=dep.depot_id,
                destination_id=dest.destination_id,
                assigned_slice_id=slice_id,
                goods_category="Medicine" if channel == "CRITICAL" else ("Food" if channel == "REGULAR" else "Water"),
                supply_channel=channel,
                quantity=quantity,
                transport_mode="+".join(route["transport_modes"]) if route else "road",
                assigned_route_code=f"RT-{uuid.uuid4().hex[:5].upper()}",
                original_route_geojson=route_geom,
                active_route_geojson=route_geom,
                status="Planned",
                packing_status="Packed",
                dispatch_readiness="Ready for Dispatch",
                estimated_delivery_hours=round(route["estimated_time_min"] / 60.0, 1) if route else 6.0,
                current_lat=dep.lat,
                current_lng=dep.lng,
                is_simulated_movement=True,
            )
        )

    db.commit()
    recalculate_slice_supply(db, sl.state_id)
    return {"status": "allocated", "slice_id": slice_id, "channel": channel, "quantity": quantity}


def find_alternative_depot_for_slice(db: Session, slice_id: str, channel: str) -> Dict[str, Any]:
    sl = db.query(GeographicalSlice).filter(GeographicalSlice.slice_id == slice_id).first()
    if not sl:
        raise ValueError("Slice not found")
    sinv = (
        db.query(SliceInventory)
        .filter(SliceInventory.slice_id == slice_id, SliceInventory.channel == channel)
        .first()
    )
    if not sinv:
        raise ValueError(f"Channel {channel} not found on slice {slice_id}")

    depots = db.query(Depot).filter(Depot.state_id == sl.state_id, Depot.operational_status == "Operational").all()
    dest = db.query(Destination).filter(Destination.slice_id == slice_id).first()

    candidates = []
    for d in depots:
        if d.depot_id == sinv.source_depot_id and len(depots) > 1:
            continue
        dist_km = round(haversine_km(sl.centroid_lat, sl.centroid_lng, d.lat, d.lng), 1)
        route = find_optimal_route(db, sl.state_id, d.depot_id, dest.destination_id, ignore_blocks=False) if dest else None
        candidates.append(
            {
                "depot_id": d.depot_id,
                "depot_name": d.name,
                "available_stock": round(d.available_stock, 1),
                "distance_km": route["total_distance_km"] if route else dist_km,
                "estimated_time_min": route["estimated_time_min"] if route else round(dist_km * 1.8, 1),
                "route_seq": " → ".join(route["node_sequence"]) if route else f"{d.name} → {slice_id}",
                "modes": route["transport_modes"] if route else ["road"],
            }
        )

    candidates.sort(key=lambda x: x["estimated_time_min"])
    if candidates:
        best = candidates[0]
        sinv.alternative_depot_id = best["depot_id"]
        sinv.revised_route = best["route_seq"]
        sinv.estimated_delivery_min = best["estimated_time_min"]
        sinv.recommended_action = f"Alternative depot identified: {best['depot_name']} ({best['distance_km']} km, ~{best['estimated_time_min']} min)."
        db.commit()

    return {"slice_id": slice_id, "channel": channel, "alternatives": candidates[:4]}


def override_slice_channel_priority(db: Session, slice_id: str, channel: str, priority: str) -> Dict[str, Any]:
    dm = db.query(SliceDemand).filter(SliceDemand.slice_id == slice_id, SliceDemand.channel == channel).first()
    sinv = db.query(SliceInventory).filter(SliceInventory.slice_id == slice_id, SliceInventory.channel == channel).first()
    if not dm or not sinv:
        raise ValueError("Slice channel record not found")
    dm.priority = priority
    sinv.priority = priority
    db.commit()
    recalculate_slice_supply(db, dm.state_id)
    return {"slice_id": slice_id, "channel": channel, "priority": priority}


def get_regional_supply_distribution(db: Session) -> Dict[str, Any]:
    states = db.query(State).order_by(State.name).all()
    rows = []
    for st in states:
        if db.query(StateSupplySummary).filter(StateSupplySummary.state_id == st.id).count() == 0:
            recalculate_slice_supply(db, st.id)
        sums = {
            s.channel: s
            for s in db.query(StateSupplySummary).filter(StateSupplySummary.state_id == st.id).all()
        }
        slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == st.id).all()
        affected_slices = sum(1 for s in slices if s.affected_percentage > 0)
        total_alerts = sum((sums[ch].shortage_slices if ch in sums else 0) for ch in ("CRITICAL", "REGULAR", "BULK"))
        rows.append(
            {
                "state_code": st.code,
                "state_name": st.name,
                "center_lat": st.center_lat,
                "center_lng": st.center_lng,
                "boundary_geojson": st.boundary_geojson,
                "affected_slices": affected_slices,
                "total_slices": len(slices),
                "shortage_alerts": total_alerts,
                "critical": {
                    "status": sums["CRITICAL"].status if "CRITICAL" in sums else "Normal",
                    "demand": sums["CRITICAL"].total_demand if "CRITICAL" in sums else 0.0,
                    "allocated": sums["CRITICAL"].total_allocated if "CRITICAL" in sums else 0.0,
                    "shortage": sums["CRITICAL"].total_shortage if "CRITICAL" in sums else 0.0,
                    "shortage_slices": sums["CRITICAL"].shortage_slices if "CRITICAL" in sums else 0,
                },
                "regular": {
                    "status": sums["REGULAR"].status if "REGULAR" in sums else "Normal",
                    "demand": sums["REGULAR"].total_demand if "REGULAR" in sums else 0.0,
                    "allocated": sums["REGULAR"].total_allocated if "REGULAR" in sums else 0.0,
                    "shortage": sums["REGULAR"].total_shortage if "REGULAR" in sums else 0.0,
                    "shortage_slices": sums["REGULAR"].shortage_slices if "REGULAR" in sums else 0,
                },
                "bulk": {
                    "status": sums["BULK"].status if "BULK" in sums else "Normal",
                    "demand": sums["BULK"].total_demand if "BULK" in sums else 0.0,
                    "allocated": sums["BULK"].total_allocated if "BULK" in sums else 0.0,
                    "shortage": sums["BULK"].total_shortage if "BULK" in sums else 0.0,
                    "shortage_slices": sums["BULK"].shortage_slices if "BULK" in sums else 0,
                },
            }
        )
    return {"states": rows}
