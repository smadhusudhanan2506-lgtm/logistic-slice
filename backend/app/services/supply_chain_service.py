from typing import Any, Dict, List, Optional
try:
    import numpy as np
    from scipy.optimize import linprog
    _HAS_SCIPY = True
except ImportError:
    np = None
    linprog = None
    _HAS_SCIPY = False
from sqlalchemy.orm import Session
from app.models import (
    Depot,
    Destination,
    Demand,
    Inventory,
    GeographicalSlice,
    SupplyAllocation,
    Shipment,
)
from app.services.route_optimisation_service import find_optimal_route


CHANNEL_BASE_WEIGHT = {
    "CRITICAL": 100.0,
    "REGULAR": 35.0,
    "BULK": 12.0,
}


def calculate_dynamic_supply_allocation(
    db: Session,
    state_id: int,
    simulation_run_id: Optional[int] = None,
    is_revised: bool = False,
    persist: bool = True,
) -> Dict[str, Any]:
    """
    Solves a constrained linear optimization problem (scipy.optimize.linprog) to allocate
    CRITICAL, REGULAR, and BULK supplies from accessible depots to destinations.
    Weights urgency, disaster impact, stock availability, and route accessibility dynamically
    instead of using fixed percentage splits.
    """
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    destinations = db.query(Destination).filter(Destination.state_id == state_id).all()
    demands = db.query(Demand).filter(Demand.state_id == state_id).all()
    slices = {sl.slice_id: sl for sl in db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()}
    inventories = db.query(Inventory).filter(Inventory.depot_id.in_([d.id for d in depots])).all() if depots else []

    # Map depot -> channel -> available stock
    depot_channel_stock: Dict[str, Dict[str, float]] = {}
    for dep in depots:
        depot_channel_stock[dep.depot_id] = {"CRITICAL": 0.0, "REGULAR": 0.0, "BULK": 0.0}
    depot_id_to_code = {d.id: d.depot_id for d in depots}
    for inv in inventories:
        d_code = depot_id_to_code.get(inv.depot_id)
        if d_code and inv.channel in depot_channel_stock[d_code]:
            # Operational status reduces usable dispatch capacity if disrupted
            dep_obj = next((d for d in depots if d.depot_id == d_code), None)
            factor = 1.0
            if dep_obj:
                if dep_obj.operational_status == "Offline":
                    factor = 0.0
                elif dep_obj.operational_status == "Disrupted":
                    factor = 0.45
                elif dep_obj.operational_status == "Restricted":
                    factor = 0.75
            depot_channel_stock[d_code][inv.channel] += inv.available_stock * factor

    # Build feasible (demand, depot, route) allocation decision variables
    variables: List[Dict[str, Any]] = []
    for dm in demands:
        sl = slices.get(dm.slice_id)
        affected_pct = sl.affected_percentage if sl else 0.0
        # Disaster urgency boost for CRITICAL supplies & deferral penalty for heavy BULK during active disruption
        if is_revised:
            if dm.channel == "CRITICAL":
                urgency_mult = 1.45 + (affected_pct / 100.0) * 2.2
            elif dm.channel == "REGULAR":
                urgency_mult = 1.05 + (affected_pct / 100.0) * 0.85
            else:
                urgency_mult = max(0.35, 0.72 - (affected_pct / 100.0) * 0.35)
        else:
            urgency_mult = 1.0 + (affected_pct / 100.0) * (1.8 if dm.channel == "CRITICAL" else 0.9)

        for dep in depots:
            if dep.operational_status == "Offline":
                continue
            route = find_optimal_route(
                db,
                state_id,
                dep.depot_id,
                dm.destination_id,
                ignore_blocks=not is_revised,
            )
            if not route:
                continue

            # Route efficiency penalty in objective
            time_penalty = route["estimated_time_min"] * 0.04
            mode_bonus = 15.0 if ("helicopter" in route["transport_modes"] and dm.channel == "CRITICAL") else 0.0
            score = (CHANNEL_BASE_WEIGHT[dm.channel] * dm.urgency_score * urgency_mult) + mode_bonus - time_penalty

            variables.append(
                {
                    "demand": dm,
                    "depot": dep,
                    "route": route,
                    "score": max(1.0, score),
                }
            )

    allocated_by_var = [0.0] * len(variables)
    if variables:
        used_lp = False
        if _HAS_SCIPY and np is not None and linprog is not None:
            # Objective: maximize sum(score_i * x_i) => minimize -score_i * x_i
            c = np.array([-v["score"] for v in variables], dtype=float)
            A_ub = []
            b_ub = []

            demand_groups: Dict[int, List[int]] = {}
            depot_chan_groups: Dict[tuple, List[int]] = {}
            route_cap_groups: Dict[tuple, List[int]] = {}

            for idx, v in enumerate(variables):
                dm_id = v["demand"].id
                demand_groups.setdefault(dm_id, []).append(idx)
                dc_key = (v["depot"].depot_id, v["demand"].channel)
                depot_chan_groups.setdefault(dc_key, []).append(idx)
                rc_key = (v["depot"].depot_id, v["demand"].destination_id)
                route_cap_groups.setdefault(rc_key, []).append(idx)

            for dm_id, idxs in demand_groups.items():
                row = np.zeros(len(variables))
                for i in idxs:
                    row[i] = 1.0
                A_ub.append(row)
                b_ub.append(variables[idxs[0]]["demand"].required_qty)

            for (d_code, chan), idxs in depot_chan_groups.items():
                row = np.zeros(len(variables))
                for i in idxs:
                    row[i] = 1.0
                A_ub.append(row)
                b_ub.append(depot_channel_stock.get(d_code, {}).get(chan, 0.0))

            for (d_code, dst_code), idxs in route_cap_groups.items():
                modes = variables[idxs[0]]["route"]["transport_modes"]
                if set(modes).issubset({"helicopter"}):
                    row = np.zeros(len(variables))
                    for i in idxs:
                        if variables[i]["demand"].channel == "BULK":
                            row[i] = 1.0
                    if np.any(row):
                        A_ub.append(row)
                        b_ub.append(160.0)

            res = linprog(
                c=c,
                A_ub=np.array(A_ub),
                b_ub=np.array(b_ub),
                bounds=(0, None),
                method="highs",
            )
            if res.success:
                allocated_by_var = [round(float(x), 1) for x in res.x]
                used_lp = True

        if not used_lp:
            # Lightweight pure-Python constraint solver (for serverless runtimes without scipy/numpy)
            rem_demand: Dict[int, float] = {v["demand"].id: float(v["demand"].required_qty or 0.0) for v in variables}
            rem_stock: Dict[tuple, float] = {
                (d_code, chan): float(qty)
                for d_code, chans in depot_channel_stock.items()
                for chan, qty in chans.items()
            }
            rem_heli_bulk: Dict[tuple, float] = {}
            for v in variables:
                if set(v["route"]["transport_modes"]).issubset({"helicopter"}):
                    rem_heli_bulk[(v["depot"].depot_id, v["demand"].destination_id)] = 160.0

            for idx in sorted(range(len(variables)), key=lambda i: variables[i]["score"], reverse=True):
                v = variables[idx]
                dm_id = v["demand"].id
                dc_key = (v["depot"].depot_id, v["demand"].channel)
                rc_key = (v["depot"].depot_id, v["demand"].destination_id)
                avail_dm = rem_demand.get(dm_id, 0.0)
                avail_st = rem_stock.get(dc_key, 0.0)
                cap = min(avail_dm, avail_st)
                if v["demand"].channel == "BULK" and rc_key in rem_heli_bulk:
                    cap = min(cap, rem_heli_bulk[rc_key])
                if cap > 0.1:
                    qty = round(cap, 1)
                    allocated_by_var[idx] = qty
                    rem_demand[dm_id] = max(0.0, avail_dm - qty)
                    rem_stock[dc_key] = max(0.0, avail_st - qty)
                    if v["demand"].channel == "BULK" and rc_key in rem_heli_bulk:
                        rem_heli_bulk[rc_key] = max(0.0, rem_heli_bulk[rc_key] - qty)

    # Summarize per-demand and per-channel
    demand_alloc_map: Dict[int, Dict[str, Any]] = {}
    for idx, v in enumerate(variables):
        qty = allocated_by_var[idx]
        if qty <= 0.1:
            continue
        dm_id = v["demand"].id
        cur = demand_alloc_map.setdefault(dm_id, {"qty": 0.0, "depot": v["depot"].depot_id, "route": v["route"]})
        if qty > cur["qty"]:
            cur["depot"] = v["depot"].depot_id
            cur["route"] = v["route"]
        cur["qty"] += qty

    if persist:
        db.query(SupplyAllocation).filter(
            SupplyAllocation.state_id == state_id,
            SupplyAllocation.is_revised == is_revised,
        ).delete(synchronize_session=False)

    channel_summary = {
        "CRITICAL": {"channel": "CRITICAL", "required": 0.0, "available": 0.0, "allocated": 0.0, "shortage": 0.0},
        "REGULAR": {"channel": "REGULAR", "required": 0.0, "available": 0.0, "allocated": 0.0, "shortage": 0.0},
        "BULK": {"channel": "BULK", "required": 0.0, "available": 0.0, "allocated": 0.0, "shortage": 0.0},
    }

    for dep_stock in depot_channel_stock.values():
        for ch in ("CRITICAL", "REGULAR", "BULK"):
            channel_summary[ch]["available"] += dep_stock[ch]

    alloc_rows: List[Dict[str, Any]] = []
    dest_totals: Dict[str, Dict[str, float]] = {d.destination_id: {"req": 0.0, "alloc": 0.0} for d in destinations}

    for dm in demands:
        info = demand_alloc_map.get(dm.id)
        alloc_qty = round(min(dm.required_qty, info["qty"] if info else 0.0), 1)
        shortage_qty = round(max(0.0, dm.required_qty - alloc_qty), 1)
        chosen_depot = info["depot"] if info else "NONE-ACCESSIBLE"
        chosen_mode = ",".join(info["route"]["transport_modes"]) if info else "disconnected"

        channel_summary[dm.channel]["required"] += dm.required_qty
        channel_summary[dm.channel]["allocated"] += alloc_qty
        channel_summary[dm.channel]["shortage"] += shortage_qty

        if dm.destination_id in dest_totals:
            dest_totals[dm.destination_id]["req"] += dm.required_qty
            dest_totals[dm.destination_id]["alloc"] += alloc_qty

        rationale = (
            f"Allocated via {chosen_depot} ({chosen_mode})"
            if alloc_qty > 0
            else "No accessible transport route or depot stock available under current constraints."
        )
        if persist:
            db.add(
                SupplyAllocation(
                    state_id=state_id,
                    simulation_run_id=simulation_run_id,
                    destination_id=dm.destination_id,
                    slice_id=dm.slice_id,
                    depot_id=chosen_depot,
                    channel=dm.channel,
                    category=dm.category,
                    required_qty=round(dm.required_qty, 1),
                    available_qty=round(sum(s[dm.channel] for s in depot_channel_stock.values()), 1),
                    allocated_qty=alloc_qty,
                    shortage_qty=shortage_qty,
                    transport_mode=chosen_mode,
                    is_revised=is_revised,
                    rationale=rationale,
                )
            )
        alloc_rows.append(
            {
                "destination_id": dm.destination_id,
                "slice_id": dm.slice_id,
                "depot_id": chosen_depot,
                "channel": dm.channel,
                "category": dm.category,
                "required_qty": round(dm.required_qty, 1),
                "allocated_qty": alloc_qty,
                "shortage_qty": shortage_qty,
                "transport_mode": chosen_mode,
                "rationale": rationale,
            }
        )

    # Update destination fulfilment percentages if persist=True
    if persist:
        for dst in destinations:
            t = dest_totals.get(dst.destination_id, {"req": 0.0, "alloc": 0.0})
            dst.fulfilment_pct = round((t["alloc"] / t["req"]) * 100.0, 1) if t["req"] > 0 else 100.0
        db.commit()

    for ch in channel_summary.values():
        ch["required"] = round(ch["required"], 1)
        ch["available"] = round(ch["available"], 1)
        ch["allocated"] = round(ch["allocated"], 1)
        ch["shortage"] = round(ch["shortage"], 1)

    total_req = sum(c["required"] for c in channel_summary.values())
    total_alloc = sum(c["allocated"] for c in channel_summary.values())
    overall_fulfilment = round((total_alloc / total_req) * 100.0, 1) if total_req > 0 else 100.0

    return {
        "channels": list(channel_summary.values()),
        "allocations": alloc_rows,
        "total_required": round(total_req, 1),
        "total_allocated": round(total_alloc, 1),
        "total_shortage": round(max(0.0, total_req - total_alloc), 1),
        "overall_fulfilment_pct": overall_fulfilment,
    }


def get_supply_chain_stages(db: Session, state_id: int) -> Dict[str, Any]:
    """Returns structured data for PLAN -> SOURCE -> MAKE/PREPARE -> DELIVER -> RETURN."""
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    shipments = db.query(Shipment).filter(Shipment.state_id == state_id).all()
    demands = db.query(Demand).filter(Demand.state_id == state_id).all()

    plan_items = [
        {
            "slice_id": sl.slice_id,
            "risk_level": sl.risk_level,
            "critical_demand": sl.critical_demand,
            "regular_demand": sl.regular_demand,
            "bulk_demand": sl.bulk_demand,
            "stock_coverage_days": sl.stock_coverage_days,
            "delivery_status": sl.delivery_status,
        }
        for sl in slices
    ]

    source_items = [
        {
            "depot_id": d.depot_id,
            "name": d.name,
            "facility_type": d.facility_type,
            "operational_status": d.operational_status,
            "current_stock": round(d.current_stock, 1),
            "reserved_stock": round(d.reserved_stock, 1),
            "available_stock": round(d.available_stock, 1),
            "storage_capacity": d.storage_capacity,
            "goods_categories": d.goods_categories,
            "replenishment_status": d.replenishment_status,
        }
        for d in depots
    ]

    prepare_items = [
        {
            "shipment_id": s.shipment_id,
            "goods_category": s.goods_category,
            "supply_channel": s.supply_channel,
            "quantity": s.quantity,
            "packing_status": s.packing_status,
            "dispatch_readiness": s.dispatch_readiness,
            "vehicle_assignment": s.vehicle_assignment,
            "priority_level": s.priority_level,
        }
        for s in shipments
    ]

    deliver_items = [
        {
            "shipment_id": s.shipment_id,
            "origin_depot_id": s.origin_depot_id,
            "destination_id": s.destination_id,
            "transport_mode": s.transport_mode,
            "supply_channel": s.supply_channel,
            "quantity": s.quantity,
            "status": s.status,
            "estimated_delivery_hours": s.estimated_delivery_hours,
            "delay_reason": s.delay_reason,
        }
        for s in shipments
    ]

    return_items = [
        {
            "shipment_id": s.shipment_id,
            "origin_depot_id": s.origin_depot_id,
            "destination_id": s.destination_id,
            "vehicle_assignment": s.vehicle_assignment,
            "reverse_logistics_status": s.reverse_logistics_status,
        }
        for s in shipments
        if s.reverse_logistics_status != "None" or s.status == "Delivered"
    ]

    return {
        "plan": {"slices": plan_items, "total_demand_units": round(sum(d.required_qty for d in demands), 1)},
        "source": source_items,
        "prepare": prepare_items,
        "deliver": deliver_items,
        "return": return_items,
    }
