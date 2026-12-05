from typing import Any, Dict, List
from sqlalchemy.orm import Session
from app.models import (
    State,
    District,
    GeographicalSlice,
    TransportNode,
    TransportSegment,
    Depot,
    Destination,
    DisasterScenario,
    SimulationRun,
    Shipment,
    ShipmentRoute,
    AIRecommendation,
    SupplyAllocation,
    SupplierCountry,
    Inventory,
    Demand,
    DataSource,
)


BORDER_SHORTAGE_CHANNEL_IMPACTS: Dict[str, List[Dict[str, Any]]] = {
    "Bangladesh": [
        {"name": "Cement & Clinker", "channel": "BULK", "states": ("TR", "MZ", "AS"), "qty": 420.0},
        {"name": "Marine Products / Fish", "channel": "REGULAR", "states": ("TR", "AS", "ML"), "qty": 340.0},
        {"name": "Processed Foods & Snacks", "channel": "REGULAR", "states": ("TR", "AS", "ML"), "qty": 300.0},
        {"name": "Garments", "channel": "REGULAR", "states": ("TR", "AS", "ML"), "qty": 240.0},
        {"name": "Plastic Goods", "channel": "REGULAR", "states": ("TR", "ML", "AS"), "qty": 220.0},
        {"name": "Cereal Preparations", "channel": "REGULAR", "states": ("TR", "AS"), "qty": 280.0},
    ],
    "Myanmar": [
        {"name": "Betel Nut / Areca Nut", "channel": "BULK", "states": ("MZ", "MN", "AS"), "qty": 260.0},
        {"name": "Timber / Forest Items", "channel": "BULK", "states": ("MN", "MZ", "NL"), "qty": 360.0},
        {"name": "Pulses / Agricultural Goods", "channel": "REGULAR", "states": ("MN", "MZ"), "qty": 380.0},
        {"name": "Consumer Items", "channel": "REGULAR", "states": ("MN", "MZ"), "qty": 280.0},
    ],
    "Bhutan": [
        {"name": "Hydropower", "channel": "CRITICAL", "states": ("AS", "AR"), "qty": 460.0},
        {"name": "Minerals", "channel": "BULK", "states": ("AS", "ML"), "qty": 350.0},
        {"name": "Forest & Horticultural Items", "channel": "REGULAR", "states": ("AS",), "qty": 250.0},
        {"name": "Regional Produce", "channel": "REGULAR", "states": ("AS", "AR"), "qty": 320.0},
    ],
    "China": [
        {"name": "Highland Goods, Wool & Crafts", "channel": "REGULAR", "states": ("SK", "AR"), "qty": 340.0},
        {"name": "Agricultural & Processed Items", "channel": "REGULAR", "states": ("SK",), "qty": 360.0},
    ],
    "Nepal": [
        {"name": "Highland Goods, Wool & Crafts", "channel": "REGULAR", "states": ("SK", "AR"), "qty": 340.0},
        {"name": "Agricultural & Processed Items", "channel": "REGULAR", "states": ("SK",), "qty": 360.0},
    ],
}


def _apply_border_shortages_to_channels(
    blocked_country_names: List[str],
    state_code: str,
    chan_map: Dict[str, Dict[str, Any]],
) -> None:
    """Simultaneously adjusts required/shortage quantities for CRITICAL/REGULAR/BULK based on halted country goods."""
    if not blocked_country_names:
        return
    for country_name in blocked_country_names:
        for item in BORDER_SHORTAGE_CHANNEL_IMPACTS.get(country_name, []):
            if state_code not in item["states"]:
                continue
            ch = item["channel"]
            if ch in chan_map:
                surge_qty = float(item["qty"])
                chan_map[ch]["required"] = round(chan_map[ch]["required"] + surge_qty, 1)
                chan_map[ch]["shortage"] = round(chan_map[ch]["shortage"] + surge_qty * 0.72, 1)


def get_regional_overview(db: Session) -> Dict[str, Any]:
    states = db.query(State).order_by(State.id).all()
    all_slices = db.query(GeographicalSlice).all()
    all_segments = db.query(TransportSegment).all()
    all_depots = db.query(Depot).all()
    all_dests = db.query(Destination).all()
    all_shipments = db.query(Shipment).all()
    all_inventories = db.query(Inventory).all()
    all_demands = db.query(Demand).all()
    all_allocs = db.query(SupplyAllocation).all()
    active_scenarios = db.query(DisasterScenario).filter(DisasterScenario.status == "Active").all()
    all_recs = db.query(AIRecommendation).order_by(AIRecommendation.id.desc()).limit(8).all()
    all_runs = db.query(SimulationRun).order_by(SimulationRun.id.desc()).limit(10).all()
    blocked_country_names = [
        c.name
        for c in db.query(SupplierCountry)
        .filter(SupplierCountry.configured_status == "Simulated Interruption")
        .all()
    ]

    depot_state_lookup = {d.id: d.state_id for d in all_depots}
    latest_active_state_ids = {sc.state_id for sc in active_scenarios} | {
        r.state_id
        for r in db.query(SimulationRun).filter(SimulationRun.status != "Reset").all()
    }

    regional_channels: Dict[str, Dict[str, Any]] = {
        "CRITICAL": {
            "channel": "CRITICAL",
            "label": "Critical Goods",
            "required": 0.0,
            "available": 0.0,
            "allocated": 0.0,
            "shortage": 0.0,
            "pending_shipments": 0,
            "examples": ["Emergency Medicines", "First-Aid Kits", "Rescue Gear", "Medical Consumables"],
        },
        "REGULAR": {
            "channel": "REGULAR",
            "label": "Regular Goods",
            "required": 0.0,
            "available": 0.0,
            "allocated": 0.0,
            "shortage": 0.0,
            "pending_shipments": 0,
            "examples": ["Food Packets", "Drinking Water", "Hygiene Kits", "Routine Medicines"],
        },
        "BULK": {
            "channel": "BULK",
            "label": "Bulk Goods",
            "required": 0.0,
            "available": 0.0,
            "allocated": 0.0,
            "shortage": 0.0,
            "pending_shipments": 0,
            "examples": ["Fuel / Diesel", "Coal", "Cement", "Heavy Equipment"],
        },
    }

    state_cards: List[Dict[str, Any]] = []
    for st in states:
        st_slices = [s for s in all_slices if s.state_id == st.id]
        st_segs = [sg for sg in all_segments if sg.state_id == st.id]
        st_dests = [d for d in all_dests if d.state_id == st.id]
        st_shps = [sp for sp in all_shipments if sp.state_id == st.id]
        st_scens = [sc for sc in active_scenarios if sc.state_id == st.id]
        st_invs = [inv for inv in all_inventories if depot_state_lookup.get(inv.depot_id) == st.id]
        st_dems = [dm for dm in all_demands if dm.state_id == st.id]

        has_active_sim = st.id in latest_active_state_ids
        st_allocs = [a for a in all_allocs if a.state_id == st.id and a.is_revised == has_active_sim]
        if not st_allocs:
            st_allocs = [a for a in all_allocs if a.state_id == st.id]

        st_chan = {
            ch: {
                "required": 0.0,
                "available": 0.0,
                "allocated": 0.0,
                "shortage": 0.0,
                "share_pct": 0.0,
                "fulfilment_pct": 100.0,
                "pending_shipments": 0,
            }
            for ch in ("CRITICAL", "REGULAR", "BULK")
        }
        for inv in st_invs:
            if inv.channel in st_chan:
                st_chan[inv.channel]["available"] += float(inv.available_stock or 0.0)
        for dm in st_dems:
            if dm.channel in st_chan:
                st_chan[dm.channel]["required"] += float(dm.required_qty or 0.0)
        for a in st_allocs:
            if a.channel in st_chan:
                st_chan[a.channel]["allocated"] += float(a.allocated_qty or 0.0)
                st_chan[a.channel]["shortage"] += float(a.shortage_qty or 0.0)

        # Fallback if Demands table is empty for a state: use allocs required_qty
        for ch in ("CRITICAL", "REGULAR", "BULK"):
            if st_chan[ch]["required"] <= 0:
                st_chan[ch]["required"] = sum(
                    float(a.required_qty or 0.0) for a in st_allocs if a.channel == ch
                )
            if st_chan[ch]["shortage"] <= 0 and st_chan[ch]["required"] > st_chan[ch]["allocated"]:
                st_chan[ch]["shortage"] = max(0.0, st_chan[ch]["required"] - st_chan[ch]["allocated"])

        _apply_border_shortages_to_channels(blocked_country_names, st.code, st_chan)

        for ch in ("CRITICAL", "REGULAR", "BULK"):
            st_chan[ch]["required"] = round(st_chan[ch]["required"], 1)
            st_chan[ch]["available"] = round(st_chan[ch]["available"], 1)
            st_chan[ch]["allocated"] = round(st_chan[ch]["allocated"], 1)
            st_chan[ch]["shortage"] = round(st_chan[ch]["shortage"], 1)

            regional_channels[ch]["required"] += st_chan[ch]["required"]
            regional_channels[ch]["available"] += st_chan[ch]["available"]
            regional_channels[ch]["allocated"] += st_chan[ch]["allocated"]
            regional_channels[ch]["shortage"] += st_chan[ch]["shortage"]

        for sp in st_shps:
            if sp.status not in ("Delivered", "Cancelled") and sp.supply_channel in regional_channels:
                regional_channels[sp.supply_channel]["pending_shipments"] += 1
                st_chan[sp.supply_channel]["pending_shipments"] += 1

        st_total_req = sum(st_chan[ch]["required"] for ch in ("CRITICAL", "REGULAR", "BULK")) or 1.0
        for ch in ("CRITICAL", "REGULAR", "BULK"):
            st_chan[ch]["share_pct"] = round((st_chan[ch]["required"] / st_total_req) * 100.0, 1)
            st_chan[ch]["fulfilment_pct"] = round(
                min(100.0, (st_chan[ch]["allocated"] / max(1.0, st_chan[ch]["required"])) * 100.0), 1
            )

        affected_slices = sum(1 for s in st_slices if s.affected_percentage > 0)
        blocked_or_risky = sum(1 for sg in st_segs if sg.current_status in ("Blocked", "High Risk", "Partially Accessible"))
        affected_dests = sum(1 for d in st_dests if d.connectivity_status != "Connected")
        avg_fulfil = round(sum(d.fulfilment_pct for d in st_dests) / max(1, len(st_dests)), 1)

        st_depots = [d for d in all_depots if d.state_id == st.id]
        depot_name_by_code = {d.depot_id: d.name for d in st_depots}
        dest_name_by_code = {d.destination_id: d.name for d in st_dests}

        def _stage_label(shp: Any) -> str:
            if shp.status == "Delivered":
                return "Stage 11/11 · Delivered at Destination"
            if shp.status == "Planned":
                return "Stage 1-2/11 · Source Warehouse & Inventory Check"
            if shp.status == "Prepared":
                return "Stage 3-4/11 · Packing & Vehicle Assignment"
            pct = float(shp.simulated_progress_pct or 0.0)
            if pct >= 85:
                return f"Stage 9-10/11 · Final Approach ({pct:.0f}%)"
            if pct >= 60:
                return f"Stage 7-8/11 · Transfer Hub -> Final Corridor ({pct:.0f}%)"
            if pct >= 35:
                return f"Stage 5-6/11 · Dispatched · Route Segment 1 ({pct:.0f}%)"
            return f"Stage 4-5/11 · Loading / Departing Depot ({pct:.0f}%)"

        state_cards.append(
            {
                "id": st.id,
                "code": st.code,
                "name": st.name,
                "capital": st.capital,
                "center_lat": st.center_lat,
                "center_lng": st.center_lng,
                "operational_status": st.operational_status,
                "active_disaster_count": len(st_scens),
                "active_disaster_types": sorted({sc.disaster_type for sc in st_scens}),
                "active_scenarios": [
                    {
                        "scenario_code": sc.scenario_code,
                        "name": sc.name,
                        "disaster_type": sc.disaster_type,
                        "intensity": sc.intensity,
                        "polygon_geojson": sc.polygon_geojson,
                    }
                    for sc in st_scens
                ],
                "total_slices": len(st_slices),
                "affected_slices": affected_slices,
                "total_segments": len(st_segs),
                "blocked_or_risky_segments": blocked_or_risky,
                "active_shipments": sum(1 for sp in st_shps if sp.status not in ("Delivered", "Cancelled")),
                "fulfilment_pct": avg_fulfil,
                "destinations_count": len(st_dests),
                "affected_destinations": affected_dests,
                "default_scenario_type": st.default_scenario_type,
                "boundary_geojson": st.boundary_geojson,
                "supply_channels": st_chan,
                "depots": [
                    {
                        "depot_id": d.depot_id,
                        "name": d.name,
                        "facility_type": d.facility_type,
                        "operational_status": d.operational_status,
                        "lat": d.lat,
                        "lng": d.lng,
                        "available_stock": round(float(d.available_stock or 0.0), 1),
                        "storage_capacity": round(float(d.storage_capacity or 0.0), 1),
                    }
                    for d in st_depots
                ],
                "shipments": [
                    {
                        "shipment_id": sp.shipment_id,
                        "origin_depot_id": sp.origin_depot_id,
                        "origin_name": depot_name_by_code.get(sp.origin_depot_id, sp.origin_depot_id),
                        "destination_id": sp.destination_id,
                        "destination_name": dest_name_by_code.get(sp.destination_id, sp.destination_id),
                        "assigned_slice_id": sp.assigned_slice_id,
                        "goods_category": sp.goods_category,
                        "supply_channel": sp.supply_channel,
                        "quantity": sp.quantity,
                        "transport_mode": sp.transport_mode,
                        "vehicle_assignment": sp.vehicle_assignment,
                        "status": sp.status,
                        "simulated_progress_pct": sp.simulated_progress_pct,
                        "estimated_delivery_hours": sp.estimated_delivery_hours,
                        "current_stage_label": _stage_label(sp),
                        "delay_reason": sp.delay_reason,
                    }
                    for sp in st_shps
                ],
            }
        )

    reg_total_req = sum(regional_channels[ch]["required"] for ch in ("CRITICAL", "REGULAR", "BULK")) or 1.0
    for ch in ("CRITICAL", "REGULAR", "BULK"):
        rc = regional_channels[ch]
        rc["required"] = round(rc["required"], 1)
        rc["available"] = round(rc["available"], 1)
        rc["allocated"] = round(rc["allocated"], 1)
        rc["shortage"] = round(rc["shortage"], 1)
        rc["share_pct"] = round((rc["required"] / reg_total_req) * 100.0, 1)
        rc["fulfilment_pct"] = round(
            min(100.0, (rc["allocated"] / max(1.0, rc["required"])) * 100.0), 1
        )

    total_slices = len(all_slices)
    total_affected_slices = sum(1 for s in all_slices if s.affected_percentage > 0)
    avail_depots = sum(1 for d in all_depots if d.operational_status == "Operational")
    active_routes = sum(1 for sg in all_segments if sg.current_status == "Open")
    blocked_segments = sum(1 for sg in all_segments if sg.current_status == "Blocked")
    pending_shipments = sum(1 for sp in all_shipments if sp.status not in ("Delivered", "Cancelled"))
    crit_demand = round(sum(s.critical_demand for s in all_slices), 1)
    overall_fulfilment = round(sum(d.fulfilment_pct for d in all_dests) / max(1, len(all_dests)), 1)

    alerts = []
    for sg in all_segments:
        if sg.current_status in ("Blocked", "High Risk"):
            alerts.append(
                {
                    "id": sg.segment_id,
                    "severity": "critical" if sg.current_status == "Blocked" else "warning",
                    "title": f"{sg.segment_id}: {sg.name} ({sg.current_status})",
                    "detail": sg.status_reason,
                }
            )
    for d in all_depots:
        if d.operational_status != "Operational":
            alerts.append(
                {
                    "id": d.depot_id,
                    "severity": "warning",
                    "title": f"Depot {d.name} is {d.operational_status}",
                    "detail": "Inside active simulation zone",
                }
            )

    top_affected_dests = sorted(
        [
            {
                "destination_id": d.destination_id,
                "name": d.name,
                "state_id": d.state_id,
                "connectivity_status": d.connectivity_status,
                "fulfilment_pct": d.fulfilment_pct,
                "population_served": d.population_served,
            }
            for d in all_dests
        ],
        key=lambda x: (x["fulfilment_pct"], -x["population_served"]),
    )[:6]

    timeline = [
        {
            "run_code": r.run_code,
            "scenario_name": r.scenario_name,
            "disaster_type": r.disaster_type,
            "status": r.status,
            "affected_slices_count": r.affected_slices_count,
            "blocked_segments_count": r.blocked_segments_count,
            "created_at": r.created_at.isoformat() if r.created_at else "",
        }
        for r in all_runs
    ]

    return {
        "is_simulation_mode": True,
        "summary": {
            "total_operational_slices": total_slices,
            "affected_slices": total_affected_slices,
            "available_depots": avail_depots,
            "active_delivery_routes": active_routes,
            "blocked_transport_segments": blocked_segments,
            "pending_shipments": pending_shipments,
            "critical_supply_demand": crit_demand,
            "overall_fulfilment_pct": overall_fulfilment,
        },
        "supply_channels": regional_channels,
        "state_cards": state_cards,
        "recent_alerts": alerts[:10],
        "activity_timeline": timeline,
        "top_affected_destinations": top_affected_dests,
        "ai_recommendations": [
            {
                "rec_code": r.rec_code,
                "state_id": r.state_id,
                "title": r.title,
                "recommendation": r.recommendation,
                "status": r.status,
                "data_confidence": r.data_confidence,
            }
            for r in all_recs
        ],
    }


def get_state_workspace(db: Session, state_code: str) -> Dict[str, Any]:
    state = db.query(State).filter(State.code == state_code.upper()).first()
    if not state:
        raise ValueError(f"State '{state_code}' not found")

    districts = db.query(District).filter(District.state_id == state.id).all()
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state.id).all()
    nodes = db.query(TransportNode).filter(TransportNode.state_id == state.id).all()
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state.id).all()
    depots = db.query(Depot).filter(Depot.state_id == state.id).all()
    destinations = db.query(Destination).filter(Destination.state_id == state.id).all()
    shipments = db.query(Shipment).filter(Shipment.state_id == state.id).order_by(Shipment.id.desc()).all()
    routes = db.query(ShipmentRoute).filter(ShipmentRoute.state_id == state.id).all()
    active_scenarios = (
        db.query(DisasterScenario)
        .filter(DisasterScenario.state_id == state.id, DisasterScenario.status.in_(["Active", "Paused"]))
        .all()
    )
    saved_scenarios = (
        db.query(DisasterScenario)
        .filter(DisasterScenario.state_id == state.id)
        .order_by(DisasterScenario.id.desc())
        .limit(12)
        .all()
    )
    latest_run = (
        db.query(SimulationRun)
        .filter(SimulationRun.state_id == state.id, SimulationRun.status != "Reset")
        .order_by(SimulationRun.id.desc())
        .first()
    )
    recs = (
        db.query(AIRecommendation)
        .filter(AIRecommendation.state_id == state.id)
        .order_by(AIRecommendation.id.desc())
        .all()
    )
    allocs = (
        db.query(SupplyAllocation)
        .filter(SupplyAllocation.state_id == state.id, SupplyAllocation.is_revised == (latest_run is not None))
        .all()
    )
    if not allocs:
        allocs = db.query(SupplyAllocation).filter(SupplyAllocation.state_id == state.id).all()

    data_sources = db.query(DataSource).all()

    # Build dynamic channel summary from current allocations
    channel_map = {
        "CRITICAL": {"channel": "CRITICAL", "required": 0.0, "available": 0.0, "allocated": 0.0, "shortage": 0.0},
        "REGULAR": {"channel": "REGULAR", "required": 0.0, "available": 0.0, "allocated": 0.0, "shortage": 0.0},
        "BULK": {"channel": "BULK", "required": 0.0, "available": 0.0, "allocated": 0.0, "shortage": 0.0},
    }
    for a in allocs:
        if a.channel in channel_map:
            channel_map[a.channel]["required"] = round(channel_map[a.channel]["required"] + a.required_qty, 1)
            channel_map[a.channel]["allocated"] = round(channel_map[a.channel]["allocated"] + a.allocated_qty, 1)
            channel_map[a.channel]["shortage"] = round(channel_map[a.channel]["shortage"] + a.shortage_qty, 1)
            channel_map[a.channel]["available"] = max(channel_map[a.channel]["available"], a.available_qty)

    ws_blocked_countries = [
        c.name
        for c in db.query(SupplierCountry)
        .filter(SupplierCountry.configured_status == "Simulated Interruption")
        .all()
    ]
    _apply_border_shortages_to_channels(ws_blocked_countries, state.code, channel_map)
    ws_total_req = sum(channel_map[ch]["required"] for ch in ("CRITICAL", "REGULAR", "BULK")) or 1.0
    for ch in ("CRITICAL", "REGULAR", "BULK"):
        channel_map[ch]["share_pct"] = round((channel_map[ch]["required"] / ws_total_req) * 100.0, 1)

    depot_id_lookup = {d.id: d for d in depots}
    dist_lookup = {d.id: d for d in districts}

    return {
        "state": {
            "id": state.id,
            "code": state.code,
            "name": state.name,
            "capital": state.capital,
            "center_lat": state.center_lat,
            "center_lng": state.center_lng,
            "default_zoom": state.default_zoom,
            "area_sq_km": state.area_sq_km,
            "primary_hazards": state.primary_hazards,
            "default_scenario_type": state.default_scenario_type,
            "boundary_geojson": state.boundary_geojson,
            "operational_status": state.operational_status,
        },
        "districts": [
            {
                "id": d.id,
                "code": d.code,
                "name": d.name,
                "center_lat": d.center_lat,
                "center_lng": d.center_lng,
                "area_sq_km": d.area_sq_km,
                "population": d.population,
                "terrain_type": d.terrain_type,
                "boundary_geojson": d.boundary_geojson,
            }
            for d in districts
        ],
        "slices": [
            {
                "id": sl.id,
                "slice_id": sl.slice_id,
                "district_id": sl.district_id,
                "district_name": dist_lookup[sl.district_id].name if sl.district_id in dist_lookup else "General",
                "slicing_method": sl.slicing_method,
                "resolution": sl.resolution,
                "operational_zone": sl.operational_zone,
                "geometry_geojson": sl.geometry_geojson,
                "centroid_lat": sl.centroid_lat,
                "centroid_lng": sl.centroid_lng,
                "area_sq_km": sl.area_sq_km,
                "neighbors": sl.neighbors,
                "risk_score": sl.risk_score,
                "risk_level": sl.risk_level,
                "affected_percentage": sl.affected_percentage,
                "impact_status": sl.impact_status,
                "population_demand": sl.population_demand,
                "critical_demand": sl.critical_demand,
                "regular_demand": sl.regular_demand,
                "bulk_demand": sl.bulk_demand,
                "available_stock": sl.available_stock,
                "stock_coverage_days": sl.stock_coverage_days,
                "primary_depot_id": depot_id_lookup[sl.nearest_warehouse_id].depot_id if sl.nearest_warehouse_id in depot_id_lookup else None,
                "primary_depot_name": depot_id_lookup[sl.nearest_warehouse_id].name if sl.nearest_warehouse_id in depot_id_lookup else None,
                "alternative_depot_id": depot_id_lookup[sl.alternative_warehouse_id].depot_id if sl.alternative_warehouse_id in depot_id_lookup else None,
                "alternative_depot_name": depot_id_lookup[sl.alternative_warehouse_id].name if sl.alternative_warehouse_id in depot_id_lookup else None,
                "transport_connectivity": sl.transport_connectivity,
                "delivery_status": sl.delivery_status,
                "accessibility_status": sl.accessibility_status,
                "impact_reason": sl.impact_reason,
                "is_custom": sl.is_custom,
                "data_classification": sl.data_classification,
            }
            for sl in slices
        ],
        "nodes": [
            {
                "id": n.id,
                "node_code": n.node_code,
                "name": n.name,
                "node_type": n.node_type,
                "lat": n.lat,
                "lng": n.lng,
                "elevation_m": n.elevation_m,
                "air_drop_approved": n.air_drop_approved,
            }
            for n in nodes
        ],
        "segments": [
            {
                "segment_id": sg.segment_id,
                "name": sg.name,
                "start_location": sg.start_location,
                "end_location": sg.end_location,
                "road_type": sg.road_type,
                "transport_mode": sg.transport_mode,
                "is_bridge": sg.is_bridge,
                "length_km": sg.length_km,
                "base_travel_time_min": sg.base_travel_time_min,
                "estimated_travel_time_min": sg.estimated_travel_time_min,
                "max_payload_tons": sg.max_payload_tons,
                "geometry_geojson": sg.geometry_geojson,
                "accessibility": sg.accessibility,
                "risk_level": sg.risk_level,
                "disaster_intersection_status": sg.disaster_intersection_status,
                "current_status": sg.current_status,
                "status_reason": sg.status_reason,
                "connected_slices": sg.connected_slices,
                "connected_depots": sg.connected_depots,
                "connected_destinations": sg.connected_destinations,
                "sub_segments": sg.sub_segments,
            }
            for sg in segments
        ],
        "depots": [
            {
                "id": d.id,
                "depot_id": d.depot_id,
                "name": d.name,
                "facility_type": d.facility_type,
                "lat": d.lat,
                "lng": d.lng,
                "storage_capacity": d.storage_capacity,
                "current_stock": round(d.current_stock, 1),
                "reserved_stock": round(d.reserved_stock, 1),
                "available_stock": round(d.available_stock, 1),
                "goods_categories": d.goods_categories,
                "operational_status": d.operational_status,
                "replenishment_status": d.replenishment_status,
                "data_classification": d.data_classification,
            }
            for d in depots
        ],
        "destinations": [
            {
                "id": d.id,
                "destination_id": d.destination_id,
                "name": d.name,
                "destination_type": d.destination_type,
                "slice_id": d.slice_id,
                "lat": d.lat,
                "lng": d.lng,
                "population_served": d.population_served,
                "priority_tier": d.priority_tier,
                "primary_depot_id": d.primary_depot_id,
                "alternative_depot_id": d.alternative_depot_id,
                "helipad_available": d.helipad_available,
                "waterway_access": d.waterway_access,
                "air_drop_approved": d.air_drop_approved,
                "connectivity_status": d.connectivity_status,
                "fulfilment_pct": d.fulfilment_pct,
                "data_classification": d.data_classification,
            }
            for d in destinations
        ],
        "shipments": [
            {
                "shipment_id": s.shipment_id,
                "origin_depot_id": s.origin_depot_id,
                "destination_id": s.destination_id,
                "assigned_slice_id": s.assigned_slice_id,
                "goods_category": s.goods_category,
                "supply_channel": s.supply_channel,
                "quantity": s.quantity,
                "transport_mode": s.transport_mode,
                "assigned_route_code": s.assigned_route_code,
                "original_route_geojson": s.original_route_geojson,
                "active_route_geojson": s.active_route_geojson,
                "status": s.status,
                "packing_status": s.packing_status,
                "dispatch_readiness": s.dispatch_readiness,
                "vehicle_assignment": s.vehicle_assignment,
                "priority_level": s.priority_level,
                "estimated_delivery_hours": s.estimated_delivery_hours,
                "delay_reason": s.delay_reason,
                "simulated_progress_pct": s.simulated_progress_pct,
                "current_lat": s.current_lat,
                "current_lng": s.current_lng,
                "reverse_logistics_status": s.reverse_logistics_status,
                "is_simulated_movement": s.is_simulated_movement,
                "created_at": s.created_at.isoformat() if s.created_at else "",
            }
            for s in shipments
        ],
        "routes": [
            {
                "route_code": r.route_code,
                "origin_depot_id": r.origin_depot_id,
                "destination_id": r.destination_id,
                "route_type": r.route_type,
                "transport_modes": r.transport_modes,
                "segment_ids": r.segment_ids,
                "node_sequence": r.node_sequence,
                "geometry_geojson": r.geometry_geojson,
                "total_distance_km": r.total_distance_km,
                "estimated_time_min": r.estimated_time_min,
                "explanation": r.explanation,
            }
            for r in routes
        ],
        "active_scenarios": [
            {
                "scenario_code": sc.scenario_code,
                "name": sc.name,
                "disaster_type": sc.disaster_type,
                "intensity": sc.intensity,
                "duration_hours": sc.duration_hours,
                "center_lat": sc.center_lat,
                "center_lng": sc.center_lng,
                "radius_km": sc.radius_km,
                "polygon_geojson": sc.polygon_geojson,
                "status": sc.status,
            }
            for sc in active_scenarios
        ],
        "saved_scenarios": [
            {
                "scenario_code": sc.scenario_code,
                "name": sc.name,
                "disaster_type": sc.disaster_type,
                "intensity": sc.intensity,
                "radius_km": sc.radius_km,
                "center_lat": sc.center_lat,
                "center_lng": sc.center_lng,
                "status": sc.status,
                "created_at": sc.created_at.isoformat() if sc.created_at else "",
            }
            for sc in saved_scenarios
        ],
        "latest_simulation": (
            {
                "run_code": latest_run.run_code,
                "scenario_name": latest_run.scenario_name,
                "disaster_type": latest_run.disaster_type,
                "intensity": latest_run.intensity,
                "status": latest_run.status,
                "affected_slices_count": latest_run.affected_slices_count,
                "partially_affected_count": latest_run.partially_affected_count,
                "fully_affected_count": latest_run.fully_affected_count,
                "blocked_segments_count": latest_run.blocked_segments_count,
                "risky_segments_count": latest_run.risky_segments_count,
                "affected_destinations_count": latest_run.affected_destinations_count,
                "before_metrics": latest_run.before_metrics,
                "after_metrics": latest_run.after_metrics,
                "impact_timeline": latest_run.impact_timeline,
            }
            if latest_run
            else None
        ),
        "channels": list(channel_map.values()),
        "allocations": [
            {
                "destination_id": a.destination_id,
                "slice_id": a.slice_id,
                "depot_id": a.depot_id,
                "channel": a.channel,
                "category": a.category,
                "required_qty": a.required_qty,
                "allocated_qty": a.allocated_qty,
                "shortage_qty": a.shortage_qty,
                "transport_mode": a.transport_mode,
                "rationale": a.rationale,
            }
            for a in allocs
        ],
        "recommendations": [
            {
                "rec_code": r.rec_code,
                "title": r.title,
                "recommendation": r.recommendation,
                "reason": r.reason,
                "affected_slices": r.affected_slices,
                "suggested_depot": r.suggested_depot,
                "suggested_route": r.suggested_route,
                "transport_mode": r.transport_mode,
                "expected_benefit": r.expected_benefit,
                "data_confidence": r.data_confidence,
                "assumptions_or_gaps": r.assumptions_or_gaps,
                "status": r.status,
                "operator_note": r.operator_note,
            }
            for r in recs
        ],
        "data_sources": [
            {
                "code": ds.code,
                "name": ds.name,
                "data_type": ds.data_type,
                "classification": ds.classification,
                "is_real": ds.is_real,
                "confidence": ds.confidence,
                "description": ds.description,
                "last_updated": ds.last_updated.isoformat() if ds.last_updated else "",
            }
            for ds in data_sources
        ],
        "slice_supply": _safe_slice_supply(db, state.code),
    }


def _safe_slice_supply(db: Session, state_code: str) -> Dict[str, Any]:
    from app.services.slice_supply_service import get_state_supply_slicing
    return get_state_supply_slicing(db, state_code)
