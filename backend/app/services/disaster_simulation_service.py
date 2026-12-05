from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import uuid
from sqlalchemy.orm import Session
from app.models import (
    State,
    District,
    GeographicalSlice,
    TransportSegment,
    Depot,
    Destination,
    Demand,
    DisasterScenario,
    SimulationRun,
    DisasterImpact,
    Shipment,
    ShipmentRoute,
)
from app.services.gis_service import (
    create_disaster_polygon,
    linestring_intersects_polygon,
    point_in_geojson,
    polygon_overlap_percentage,
)
from app.services.route_optimisation_service import find_optimal_route
from app.services.supply_chain_service import calculate_dynamic_supply_allocation


def _compute_snapshot_metrics(db: Session, state_id: int, is_revised: bool) -> Dict[str, Any]:
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()
    destinations = db.query(Destination).filter(Destination.state_id == state_id).all()
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()

    alloc_summary = calculate_dynamic_supply_allocation(db, state_id, is_revised=is_revised, persist=True)

    # Calculate route distances and estimated delivery times
    total_dist = 0.0
    total_time = 0.0
    reachable_dests = 0
    for dst in destinations:
        best_route = None
        for dep in depots:
            if is_revised and dep.operational_status == "Offline":
                continue
            r = find_optimal_route(
                db,
                state_id,
                dep.depot_id,
                dst.destination_id,
                ignore_blocks=not is_revised,
            )
            if r and (best_route is None or r["estimated_time_min"] < best_route["estimated_time_min"]):
                best_route = r
        if best_route:
            reachable_dests += 1
            total_dist += best_route["total_distance_km"]
            total_time += best_route["estimated_time_min"]

    crit_ch = next((c for c in alloc_summary["channels"] if c["channel"] == "CRITICAL"), None)
    crit_fulfilment = (
        round((crit_ch["allocated"] / crit_ch["required"]) * 100.0, 1)
        if crit_ch and crit_ch["required"] > 0
        else 100.0
    )

    affected_slices = sum(1 for s in slices if s.affected_percentage > 0)
    blocked_segs = sum(1 for sg in segments if (sg.current_status if is_revised else sg.base_status) == "Blocked")
    risky_segs = sum(1 for sg in segments if (sg.current_status if is_revised else sg.base_status) in ("High Risk", "Partially Accessible"))

    return {
        "affected_slices": affected_slices,
        "blocked_segments": blocked_segs,
        "risky_segments": risky_segs,
        "reachable_destinations": reachable_dests,
        "total_destinations": len(destinations),
        "critical_fulfilment_pct": crit_fulfilment,
        "overall_fulfilment_pct": alloc_summary["overall_fulfilment_pct"],
        "total_shortage_units": alloc_summary["total_shortage"],
        "total_transport_distance_km": round(total_dist, 1),
        "avg_delivery_time_min": round(total_time / max(1, reachable_dests), 1),
        "channels": alloc_summary["channels"],
    }


def reset_state_simulation(db: Session, state_id: int) -> Dict[str, Any]:
    """Restores all slices, segments, depots, destinations, demands, and shipments in a state to base state."""
    state = db.query(State).filter(State.id == state_id).first()
    if not state:
        raise ValueError("State not found")

    state.operational_status = "Normal"

    for sl in db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all():
        sl.risk_score = sl.base_risk_score
        sl.risk_level = "Low"
        sl.affected_percentage = 0.0
        sl.impact_status = "Unaffected"
        sl.transport_connectivity = sl.base_connectivity
        sl.delivery_status = "Scheduled"
        sl.accessibility_status = "Accessible"
        sl.impact_reason = ""

    for seg in db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all():
        seg.current_status = seg.base_status
        seg.accessibility = seg.base_accessibility
        seg.risk_level = seg.base_risk_level
        seg.disaster_intersection_status = "Clear"
        seg.estimated_travel_time_min = seg.base_travel_time_min
        seg.status_reason = "Normal operational corridor"
        if seg.sub_segments:
            seg.sub_segments = [{**s, "status": seg.base_status} for s in seg.sub_segments]

    for dep in db.query(Depot).filter(Depot.state_id == state_id).all():
        dep.operational_status = dep.base_status

    for dst in db.query(Destination).filter(Destination.state_id == state_id).all():
        dst.connectivity_status = "Connected"
        dst.fulfilment_pct = 100.0

    for dm in db.query(Demand).filter(Demand.state_id == state_id).all():
        dm.required_qty = dm.base_required_qty

    for shp in db.query(Shipment).filter(Shipment.state_id == state_id).all():
        shp.active_route_geojson = shp.original_route_geojson
        if shp.status in ("Delayed", "Rerouted"):
            shp.status = "In transit"
            shp.delay_reason = ""

    # Mark active scenarios/runs for this state as Reset
    for sc in db.query(DisasterScenario).filter(DisasterScenario.state_id == state_id, DisasterScenario.status.in_(["Active", "Paused"])).all():
        sc.status = "Reset"

    for run in db.query(SimulationRun).filter(SimulationRun.state_id == state_id, SimulationRun.status.in_(["Running", "Paused", "Completed"])).all():
        run.status = "Reset"

    db.query(ShipmentRoute).filter(ShipmentRoute.state_id == state_id).delete(synchronize_session=False)
    db.commit()

    # Recompute baseline allocations cleanly
    calculate_dynamic_supply_allocation(db, state_id, is_revised=False, persist=True)
    from app.services.slice_supply_service import recalculate_slice_supply
    recalculate_slice_supply(db, state_id, is_revised=False)
    return {"status": "reset", "state_code": state.code}


def run_disaster_simulation(
    db: Session,
    state_id: int,
    disaster_type: str,
    intensity: float = 3.5,
    duration_hours: float = 24.0,
    scenario_name: Optional[str] = None,
    district_id: Optional[int] = None,
    center_lat: Optional[float] = None,
    center_lng: Optional[float] = None,
    radius_km: float = 28.0,
    polygon_geojson: Optional[Dict[str, Any]] = None,
    save_only: bool = False,
) -> Dict[str, Any]:
    """
    Runs a self-contained disaster simulation for a single state without affecting other states.
    Computes polygon intersections with geographical slices and transport segments,
    recalculates NetworkX alternative routes, solves dynamic supply allocation,
    and produces before-and-after impact metrics.
    """
    state = db.query(State).filter(State.id == state_id).first()
    if not state:
        raise ValueError("State not found")

    # Ensure clean baseline before applying new simulation so before_metrics are true baseline
    reset_state_simulation(db, state_id)
    before_metrics = _compute_snapshot_metrics(db, state_id, is_revised=False)

    # Determine disaster polygon
    if polygon_geojson and polygon_geojson.get("coordinates"):
        poly = polygon_geojson
        ring = poly["coordinates"][0]
        c_lat = sum(p[1] for p in ring) / len(ring)
        c_lng = sum(p[0] for p in ring) / len(ring)
    else:
        if center_lat is None or center_lng is None:
            if district_id:
                dist = db.query(District).filter(District.id == district_id).first()
                if dist:
                    center_lat, center_lng = dist.center_lat, dist.center_lng
            if center_lat is None or center_lng is None:
                center_lat, center_lng = state.center_lat, state.center_lng
        c_lat, c_lng = float(center_lat), float(center_lng)
        poly = create_disaster_polygon(c_lat, c_lng, radius_km, disaster_type)

    scen_name = scenario_name or f"{state.name} Simulated {disaster_type}"
    scen_code = f"SCN-{state.code}-{uuid.uuid4().hex[:6].upper()}"
    scenario = DisasterScenario(
        scenario_code=scen_code,
        state_id=state.id,
        district_id=district_id,
        name=scen_name,
        disaster_type=disaster_type,
        intensity=float(intensity),
        duration_hours=float(duration_hours),
        center_lat=round(c_lat, 5),
        center_lng=round(c_lng, 5),
        radius_km=float(radius_km),
        polygon_geojson=poly,
        status="Saved" if save_only else "Active",
        is_synthetic=True,
    )
    db.add(scenario)
    db.flush()

    if save_only:
        db.commit()
        return {"scenario_code": scen_code, "status": "Saved"}

    # 1. Analyze Geographical Slices
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()
    affected_slice_ids: List[str] = []
    partial_count = 0
    full_count = 0
    slice_overlap_map: Dict[str, float] = {}

    for sl in slices:
        overlap = polygon_overlap_percentage(sl.geometry_geojson, poly)
        slice_overlap_map[sl.slice_id] = overlap
        if overlap <= 0.0:
            continue
        affected_slice_ids.append(sl.slice_id)
        sl.affected_percentage = overlap
        # Intensity modulates severity
        eff_severity = min(1.0, (overlap / 100.0) * 0.65 + (intensity / 5.0) * 0.45)
        sl.risk_score = round(max(sl.base_risk_score, eff_severity), 2)

        if overlap >= 65.0 or (overlap >= 45.0 and intensity >= 4.0):
            sl.impact_status = "Fully Affected"
            sl.risk_level = "Critical"
            full_count += 1
        else:
            sl.impact_status = "Partially Affected"
            sl.risk_level = "High" if intensity >= 3.0 else "Moderate"
            partial_count += 1

        sl.impact_reason = (
            f"Simulated {disaster_type} (Intensity {intensity}/5) overlaps {overlap}% of slice area."
        )
        sl.accessibility_status = "Severely Restricted" if sl.impact_status == "Fully Affected" else "Restricted"
        sl.delivery_status = "Rerouting Required"

    # Emergency disaster reprioritisation across state demands:
    # CRITICAL / REGULAR / BULK dynamically adapt to the exact event type:
    # - Riot / Civil Unrest: surges REGULAR essentials (milk, daily rations, retail staples depleted by curfew/market halt) + moderate CRITICAL; defers commercial BULK.
    # - Road or Bridge Failure: keeps engineering BULK strong (bridge girders/aggregates) alongside CRITICAL & REGULAR.
    # - Flood / Earthquake / Cyclone / Landslide / Weather: sharp CRITICAL medical/rescue surge + moderate REGULAR rise + BULK deferral.
    int_f = max(0.3, min(1.0, float(intensity) / 5.0))
    dtype_lower = (disaster_type or "").lower()
    is_riot = "riot" in dtype_lower or "unrest" in dtype_lower
    is_infra = "bridge" in dtype_lower or "road" in dtype_lower
    for dm in db.query(Demand).filter(Demand.state_id == state_id).all():
        overlap = slice_overlap_map.get(dm.slice_id, 0.0)
        if is_riot:
            if dm.channel == "REGULAR":
                surge = 1.0 + 1.30 * int_f + (overlap / 100.0) * 1.50 * int_f
                dm.required_qty = round(dm.base_required_qty * surge, 1)
            elif dm.channel == "CRITICAL":
                surge = 1.0 + 0.72 * int_f + (overlap / 100.0) * 0.95 * int_f
                dm.required_qty = round(dm.base_required_qty * surge, 1)
            else:  # BULK
                bulk_factor = max(0.18, 0.42 - 0.16 * int_f - (overlap / 100.0) * 0.12)
                dm.required_qty = round(dm.base_required_qty * bulk_factor, 1)
        elif is_infra:
            if dm.channel == "CRITICAL":
                surge = 1.0 + 0.95 * int_f + (overlap / 100.0) * 1.25 * int_f
                dm.required_qty = round(dm.base_required_qty * surge, 1)
            elif dm.channel == "REGULAR":
                surge = 1.0 + 0.48 * int_f + (overlap / 100.0) * 0.65 * int_f
                dm.required_qty = round(dm.base_required_qty * surge, 1)
            else:  # BULK engineering materials needed for bridge/road restoration
                surge = 1.0 + 0.25 * int_f + (overlap / 100.0) * 0.45 * int_f
                dm.required_qty = round(dm.base_required_qty * surge, 1)
        else:
            if dm.channel == "CRITICAL":
                surge = 1.0 + 1.55 * int_f + (overlap / 100.0) * 2.40 * int_f
                dm.required_qty = round(dm.base_required_qty * surge, 1)
            elif dm.channel == "REGULAR":
                surge = 1.0 + 0.18 * int_f + (overlap / 100.0) * 0.48 * int_f
                dm.required_qty = round(dm.base_required_qty * surge, 1)
            else:  # BULK
                bulk_factor = max(0.18, 0.50 - 0.22 * int_f - (overlap / 100.0) * 0.18)
                dm.required_qty = round(dm.base_required_qty * bulk_factor, 1)

    for sl in slices:
        if sl.slice_id in affected_slice_ids:
            sl_dems = db.query(Demand).filter(Demand.state_id == state_id, Demand.slice_id == sl.slice_id, Demand.channel == "CRITICAL").all()
            if sl_dems:
                sl.critical_demand = round(sum(d.required_qty for d in sl_dems), 1)

    # 2. Analyze Transport Segments (only intersecting segments!)
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()
    blocked_segs = 0
    risky_segs = 0
    impacts_to_add: List[DisasterImpact] = []

    for seg in segments:
        coords = seg.geometry_geojson.get("coordinates", [])
        intersects = linestring_intersects_polygon(coords, poly)
        # Weather impact on air/helicopter corridors
        is_weather_restricted = (
            disaster_type in ("Cyclone", "Snowfall or Severe Weather", "Heavy Rainfall")
            and seg.transport_mode in ("helicopter", "air")
            and intensity >= 3.5
        )
        if not intersects and not is_weather_restricted:
            continue

        # Air/water segments aren't blocked by surface landslides, floods, or road unrest unless weather restricts them
        if seg.transport_mode in ("air", "helicopter") and disaster_type in ("Flood", "Landslide", "Road or Bridge Failure", "Riot / Civil Unrest"):
            continue
        if seg.transport_mode == "water" and disaster_type in ("Landslide", "Road or Bridge Failure", "Riot / Civil Unrest"):
            continue

        if is_weather_restricted and not intersects:
            seg.current_status = "High Risk"
            seg.risk_level = "High"
            seg.accessibility = 0.35
            seg.disaster_intersection_status = "Weather Restricted"
            seg.status_reason = f"Simulated {disaster_type} limits visibility and safe rotor/air ops."
            seg.estimated_travel_time_min = round(seg.base_travel_time_min * 2.0, 1)
            risky_segs += 1
        elif seg.is_bridge or intensity >= 3.2 or seg.transport_mode == "road":
            if seg.is_bridge or intensity >= 3.5:
                seg.current_status = "Blocked"
                seg.risk_level = "Critical"
                seg.accessibility = 0.0
                seg.disaster_intersection_status = "Submerged" if disaster_type == "Flood" else "Severed"
                seg.status_reason = (
                    f"{'Bridge' if seg.is_bridge else 'Corridor'} intersects simulated {disaster_type} zone (Intensity {intensity}/5)."
                )
                seg.estimated_travel_time_min = round(seg.base_travel_time_min * 9.0, 1)
                blocked_segs += 1
            else:
                seg.current_status = "High Risk"
                seg.risk_level = "High"
                seg.accessibility = 0.35
                seg.disaster_intersection_status = "Intersected"
                seg.status_reason = f"Partially impacted by simulated {disaster_type} zone."
                seg.estimated_travel_time_min = round(seg.base_travel_time_min * 2.1, 1)
                risky_segs += 1
        else:
            seg.current_status = "Partially Accessible"
            seg.risk_level = "Moderate"
            seg.accessibility = 0.6
            seg.disaster_intersection_status = "Intersected"
            seg.status_reason = f"Speed restriction due to simulated {disaster_type}."
            seg.estimated_travel_time_min = round(seg.base_travel_time_min * 1.45, 1)
            risky_segs += 1

        if seg.sub_segments:
            seg.sub_segments = [{**s, "status": seg.current_status} for s in seg.sub_segments]

    # Update Slice connectivity based on segments passing through each slice
    seg_by_slice: Dict[str, List[TransportSegment]] = {}
    for seg in segments:
        for sid in (seg.connected_slices or []):
            seg_by_slice.setdefault(sid, []).append(seg)

    for sl in slices:
        s_segs = seg_by_slice.get(sl.slice_id, [])
        if any(sg.current_status == "Blocked" for sg in s_segs):
            if all(sg.current_status == "Blocked" for sg in s_segs):
                sl.transport_connectivity = "Cut Off"
            else:
                sl.transport_connectivity = "Partially Disrupted"
        elif any(sg.current_status in ("High Risk", "Partially Accessible") for sg in s_segs):
            sl.transport_connectivity = "Partially Disrupted"

    # 3. Check Depot status (affected if inside disaster polygon)
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    affected_depots = 0
    for dep in depots:
        if point_in_geojson(dep.lat, dep.lng, poly):
            dep.operational_status = "Disrupted" if intensity >= 3.5 else "Restricted"
            affected_depots += 1

    # 4. Check Destination connectivity & find original vs alternative routes
    destinations = db.query(Destination).filter(Destination.state_id == state_id).all()
    affected_dest_count = 0
    for dst in destinations:
        orig_depot_id = dst.primary_depot_id or (depots[0].depot_id if depots else None)
        if not orig_depot_id:
            continue
        orig_route = find_optimal_route(db, state_id, orig_depot_id, dst.destination_id, ignore_blocks=True)
        alt_route = find_optimal_route(db, state_id, orig_depot_id, dst.destination_id, ignore_blocks=False)

        # If primary depot route is blocked, search all accessible depots
        chosen_alt = alt_route
        if not chosen_alt:
            for dep in sorted(depots, key=lambda d: 0 if d.operational_status == "Operational" else 1):
                if dep.operational_status == "Offline":
                    continue
                cand = find_optimal_route(db, state_id, dep.depot_id, dst.destination_id, ignore_blocks=False)
                if cand and (chosen_alt is None or cand["estimated_time_min"] < chosen_alt["estimated_time_min"]):
                    chosen_alt = cand

        in_zone = point_in_geojson(dst.lat, dst.lng, poly)
        if in_zone or not alt_route:
            affected_dest_count += 1
            if not chosen_alt:
                dst.connectivity_status = "Cut Off"
            elif not alt_route or chosen_alt["origin_depot_id"] != orig_depot_id:
                dst.connectivity_status = "Disrupted"
            else:
                dst.connectivity_status = "Partially Disrupted"
        else:
            dst.connectivity_status = "Connected"

        if orig_route:
            db.add(
                ShipmentRoute(
                    route_code=f"ORIG-{dst.destination_id}-{uuid.uuid4().hex[:4]}",
                    state_id=state_id,
                    origin_depot_id=orig_route["origin_depot_id"],
                    destination_id=dst.destination_id,
                    route_type="original",
                    transport_modes=orig_route["transport_modes"],
                    segment_ids=orig_route["segment_ids"],
                    node_sequence=orig_route["node_sequence"],
                    geometry_geojson=orig_route["geometry_geojson"],
                    total_distance_km=orig_route["total_distance_km"],
                    estimated_time_min=orig_route["estimated_time_min"],
                    feasible=True,
                    explanation="Baseline pre-disaster shortest corridor.",
                )
            )
        if chosen_alt:
            db.add(
                ShipmentRoute(
                    route_code=f"ALT-{dst.destination_id}-{uuid.uuid4().hex[:4]}",
                    state_id=state_id,
                    origin_depot_id=chosen_alt["origin_depot_id"],
                    destination_id=dst.destination_id,
                    route_type="alternative",
                    transport_modes=chosen_alt["transport_modes"],
                    segment_ids=chosen_alt["segment_ids"],
                    node_sequence=chosen_alt["node_sequence"],
                    geometry_geojson=chosen_alt["geometry_geojson"],
                    total_distance_km=chosen_alt["total_distance_km"],
                    estimated_time_min=chosen_alt["estimated_time_min"],
                    feasible=True,
                    explanation=f"Disaster-adjusted feasible route via {chosen_alt['origin_depot_name']} ({', '.join(chosen_alt['transport_modes'])}).",
                )
            )

    # Reroute active shipments if their corridor became blocked
    for shp in db.query(Shipment).filter(Shipment.state_id == state_id).all():
        if shp.status in ("Delivered", "Cancelled"):
            continue
        alt = find_optimal_route(db, state_id, shp.origin_depot_id, shp.destination_id, ignore_blocks=False)
        if not alt:
            # Try alternative depot
            for dep in depots:
                if dep.operational_status == "Offline":
                    continue
                cand = find_optimal_route(db, state_id, dep.depot_id, shp.destination_id, ignore_blocks=False)
                if cand:
                    alt = cand
                    break
        if alt:
            orig_segs = set()
            if shp.assigned_route_code and alt["segment_ids"]:
                pass
            shp.active_route_geojson = alt["geometry_geojson"]
            if alt["origin_depot_id"] != shp.origin_depot_id or len(alt["segment_ids"]) > 1:
                if blocked_segs > 0:
                    shp.status = "Rerouted"
                    shp.transport_mode = "+".join(alt["transport_modes"])
                    shp.estimated_delivery_hours = round(alt["estimated_time_min"] / 60.0, 1)
                    shp.delay_reason = f"Rerouted around simulated {disaster_type} disruption."
        else:
            shp.status = "Delayed"
            shp.delay_reason = f"Corridor blocked by simulated {disaster_type}; awaiting clearance or air-lift."

    # Update state operational status
    state.operational_status = "Critical" if (full_count > 0 or blocked_segs >= 2) else ("High Risk" if affected_slice_ids else "Elevated")

    db.flush()
    after_metrics = _compute_snapshot_metrics(db, state_id, is_revised=True)

    timeline = [
        {"t_plus_hours": 0, "event": f"Simulated {disaster_type} triggered (Intensity {intensity}/5)", "status": "Triggered"},
        {"t_plus_hours": 0.5, "event": f"{len(affected_slice_ids)} geographical slices flagged ({full_count} full, {partial_count} partial)", "status": "Slicing"},
        {"t_plus_hours": 1.0, "event": f"{blocked_segs} transport segments blocked, {risky_segs} high-risk/restricted", "status": "Network"},
        {"t_plus_hours": 1.5, "event": f"NetworkX alternative routing & SciPy 3-channel optimisation completed", "status": "Optimised"},
        {"t_plus_hours": round(duration_hours, 1), "event": f"Projected fulfilment under revised plan: {after_metrics['overall_fulfilment_pct']}%", "status": "Projected"},
    ]

    run = SimulationRun(
        run_code=f"RUN-{state.code}-{uuid.uuid4().hex[:6].upper()}",
        state_id=state.id,
        scenario_id=scenario.id,
        scenario_name=scen_name,
        disaster_type=disaster_type,
        intensity=float(intensity),
        status="Completed",
        progress_pct=100.0,
        affected_slices_count=len(affected_slice_ids),
        partially_affected_count=partial_count,
        fully_affected_count=full_count,
        blocked_segments_count=blocked_segs,
        risky_segments_count=risky_segs,
        affected_destinations_count=affected_dest_count,
        before_metrics=before_metrics,
        after_metrics=after_metrics,
        impact_timeline=timeline,
    )
    db.add(run)
    db.flush()

    # Record structured DisasterImpact rows
    for sl in slices:
        if sl.affected_percentage > 0:
            impacts_to_add.append(
                DisasterImpact(
                    simulation_run_id=run.id,
                    state_id=state.id,
                    entity_type="slice",
                    entity_id=sl.slice_id,
                    impact_level=sl.impact_status,
                    affected_pct=sl.affected_percentage,
                    reason=sl.impact_reason,
                )
            )
    for seg in segments:
        if seg.current_status != seg.base_status:
            impacts_to_add.append(
                DisasterImpact(
                    simulation_run_id=run.id,
                    state_id=state.id,
                    entity_type="segment",
                    entity_id=seg.segment_id,
                    impact_level=seg.current_status,
                    affected_pct=100.0 if seg.current_status == "Blocked" else 50.0,
                    reason=seg.status_reason,
                )
            )
    db.add_all(impacts_to_add)
    db.commit()

    # Generate transparent rule-based + optimization AI recommendations
    from app.services.ai_decision_service import generate_recommendations_for_state
    from app.services.slice_supply_service import recalculate_slice_supply
    recalculate_slice_supply(db, state.id, is_revised=True)
    recs = generate_recommendations_for_state(db, state.id, run.id)

    return {
        "run_code": run.run_code,
        "scenario_code": scen_code,
        "state_code": state.code,
        "state_name": state.name,
        "disaster_type": disaster_type,
        "intensity": intensity,
        "status": run.status,
        "affected_slices_count": len(affected_slice_ids),
        "partially_affected_count": partial_count,
        "fully_affected_count": full_count,
        "blocked_segments_count": blocked_segs,
        "risky_segments_count": risky_segs,
        "affected_depots_count": affected_depots,
        "affected_destinations_count": affected_dest_count,
        "before_metrics": before_metrics,
        "after_metrics": after_metrics,
        "impact_timeline": timeline,
        "recommendations_count": len(recs),
        "polygon_geojson": poly,
    }


def set_simulation_pause_state(db: Session, state_id: int, paused: bool) -> Dict[str, Any]:
    run = (
        db.query(SimulationRun)
        .filter(SimulationRun.state_id == state_id, SimulationRun.status != "Reset")
        .order_by(SimulationRun.id.desc())
        .first()
    )
    scen = (
        db.query(DisasterScenario)
        .filter(DisasterScenario.state_id == state_id, DisasterScenario.status.in_(["Active", "Paused"]))
        .order_by(DisasterScenario.id.desc())
        .first()
    )
    new_run_status = "Paused" if paused else "Completed"
    new_scen_status = "Paused" if paused else "Active"
    if run:
        run.status = new_run_status
    if scen:
        scen.status = new_scen_status
    db.commit()
    return {"status": new_run_status, "scenario_status": new_scen_status}
