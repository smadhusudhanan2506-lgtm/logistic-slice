from typing import Any, Dict, List, Optional, Tuple
import networkx as nx
from sqlalchemy.orm import Session
from app.models import (
    Depot,
    Destination,
    TransportNode,
    TransportSegment,
    DisasterScenario,
)
from app.services.gis_service import haversine_km


def build_transport_graph(
    db: Session,
    state_id: int,
    ignore_blocks: bool = False,
    allowed_modes: Optional[List[str]] = None,
    weather_hazard: Optional[str] = None,
) -> nx.MultiDiGraph:
    """
    Constructs a directed multi-graph of all transport nodes and segments in a state.
    When ignore_blocks=False, Blocked segments are excluded and High Risk / Partially Accessible
    segments carry appropriate traversal penalties.
    """
    G = nx.MultiDiGraph()
    nodes = db.query(TransportNode).filter(TransportNode.state_id == state_id).all()
    for n in nodes:
        G.add_node(
            n.id,
            node_code=n.node_code,
            name=n.name,
            node_type=n.node_type,
            lat=n.lat,
            lng=n.lng,
            helipad=n.node_type in ("Airport", "Helipad") or n.air_drop_approved,
        )

    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()
    for seg in segments:
        if allowed_modes and seg.transport_mode not in allowed_modes:
            continue
        status = seg.base_status if ignore_blocks else seg.current_status
        if not ignore_blocks and status == "Blocked":
            continue

        # Weather constraints: heavy snowfall/cyclone restricts helicopter/air visibility
        if (
            not ignore_blocks
            and weather_hazard in ("Cyclone", "Snowfall or Severe Weather")
            and seg.transport_mode in ("helicopter", "air")
        ):
            continue

        penalty = 1.0
        if not ignore_blocks:
            if status == "High Risk":
                penalty = 2.4
            elif status == "Partially Accessible":
                penalty = 1.55
            elif status == "Unknown":
                penalty = 1.8

        base_time = seg.base_travel_time_min if ignore_blocks else seg.estimated_travel_time_min
        weight = max(1.0, base_time * penalty)

        edge_attrs = {
            "segment_id": seg.segment_id,
            "name": seg.name,
            "transport_mode": seg.transport_mode,
            "road_type": seg.road_type,
            "length_km": seg.length_km,
            "time_min": base_time,
            "weight": weight,
            "status": status,
            "coords": seg.geometry_geojson.get("coordinates", []),
        }
        # Bidirectional operational corridors
        G.add_edge(seg.start_node_id, seg.end_node_id, key=seg.segment_id, **edge_attrs)
        rev_coords = list(reversed(edge_attrs["coords"]))
        rev_attrs = dict(edge_attrs)
        rev_attrs["coords"] = rev_coords
        G.add_edge(seg.end_node_id, seg.start_node_id, key=f"{seg.segment_id}-REV", **rev_attrs)

    return G


def _extract_path_details(G: nx.MultiDiGraph, node_path: List[int]) -> Dict[str, Any]:
    segment_ids = []
    modes = []
    coords: List[List[float]] = []
    total_km = 0.0
    total_min = 0.0
    node_codes = [G.nodes[nid]["node_code"] for nid in node_path]

    for i in range(len(node_path) - 1):
        u, v = node_path[i], node_path[i + 1]
        edge_dict = G.get_edge_data(u, v)
        best_edge = min(edge_dict.values(), key=lambda e: e["weight"])
        segment_ids.append(best_edge["segment_id"])
        if best_edge["transport_mode"] not in modes:
            modes.append(best_edge["transport_mode"])
        total_km += best_edge["length_km"]
        total_min += best_edge["time_min"]
        seg_coords = best_edge["coords"]
        if seg_coords:
            if not coords:
                coords.extend(seg_coords)
            else:
                coords.extend(seg_coords[1:])

    return {
        "node_sequence": node_codes,
        "segment_ids": segment_ids,
        "transport_modes": modes,
        "total_distance_km": round(total_km, 1),
        "estimated_time_min": round(total_min, 1),
        "geometry_geojson": {"type": "LineString", "coordinates": coords},
    }


def find_optimal_route(
    db: Session,
    state_id: int,
    origin_depot_id: str,
    destination_id: str,
    ignore_blocks: bool = False,
    allowed_modes: Optional[List[str]] = None,
    weather_hazard: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    depot = db.query(Depot).filter(Depot.state_id == state_id, Depot.depot_id == origin_depot_id).first()
    dest = db.query(Destination).filter(Destination.state_id == state_id, Destination.destination_id == destination_id).first()
    if not depot or not dest or not depot.node_id or not dest.node_id:
        return None

    G = build_transport_graph(
        db,
        state_id,
        ignore_blocks=ignore_blocks,
        allowed_modes=allowed_modes,
        weather_hazard=weather_hazard,
    )
    if depot.node_id not in G or dest.node_id not in G:
        return None

    try:
        path = nx.shortest_path(G, source=depot.node_id, target=dest.node_id, weight="weight")
        details = _extract_path_details(G, path)
        details["feasible"] = True
        details["origin_depot_id"] = depot.depot_id
        details["origin_depot_name"] = depot.name
        details["destination_id"] = dest.destination_id
        details["destination_name"] = dest.name
        return details
    except nx.NetworkXNoPath:
        return None


def compare_multimodal_options(
    db: Session,
    state_id: int,
    destination_id: str,
    urgency: str = "High",
) -> Dict[str, Any]:
    """
    Evaluates all feasible supply depots and transport mode combinations (Road, Rail+Road,
    Waterway, Air/Helicopter, Multi-modal) for a destination under current network conditions.
    """
    dest = db.query(Destination).filter(Destination.state_id == state_id, Destination.destination_id == destination_id).first()
    if not dest:
        raise ValueError("Destination not found")

    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    active_scenario = (
        db.query(DisasterScenario)
        .filter(DisasterScenario.state_id == state_id, DisasterScenario.status == "Active")
        .first()
    )
    weather_hazard = active_scenario.disaster_type if active_scenario else None

    mode_profiles = [
        ("Road Transport", ["road"], "Standard surface convoy; high capacity, sensitive to road/bridge blocks."),
        ("Rail + Road Multi-Modal", ["rail", "road"], "High-volume railhead trunk combined with last-mile road link."),
        ("Waterway + Road", ["water", "road"], "River ferry / inland waterway bypass where river ports exist."),
        ("Air Cargo + Helicopter", ["air", "helicopter"], "Rapid critical lift; requires airport/helipad infrastructure & clear weather."),
        ("Full Multi-Modal (All Verified Modes)", None, "NetworkX shortest weighted path across all operational corridors."),
    ]

    options: List[Dict[str, Any]] = []
    for dep in depots:
        if dep.operational_status == "Offline":
            continue
        for label, modes, note in mode_profiles:
            # Strict infrastructure check for helicopter/air/waterway
            if modes == ["air", "helicopter"] and not dest.helipad_available and not dest.air_drop_approved:
                continue
            if modes == ["water", "road"] and not dest.waterway_access:
                continue

            res = find_optimal_route(
                db,
                state_id,
                dep.depot_id,
                dest.destination_id,
                ignore_blocks=False,
                allowed_modes=modes,
                weather_hazard=weather_hazard,
            )
            if not res:
                continue

            # Compute payload & cost-time score
            has_heli = "helicopter" in res["transport_modes"]
            has_air = "air" in res["transport_modes"]
            has_rail = "rail" in res["transport_modes"]
            payload_tons = 3.5 if has_heli else (28.0 if has_air else (120.0 if has_rail else 18.0))
            if dep.operational_status == "Disrupted":
                score_penalty = 60.0
            elif dep.operational_status == "Restricted":
                score_penalty = 20.0
            else:
                score_penalty = 0.0

            urgency_bonus = -30.0 if (urgency == "Critical" and (has_heli or has_air)) else 0.0
            rank_score = round(res["estimated_time_min"] + score_penalty + urgency_bonus, 1)

            options.append(
                {
                    "option_label": label,
                    "depot_id": dep.depot_id,
                    "depot_name": dep.name,
                    "depot_status": dep.operational_status,
                    "available_stock": round(dep.available_stock, 1),
                    "transport_modes": res["transport_modes"],
                    "segment_ids": res["segment_ids"],
                    "node_sequence": res["node_sequence"],
                    "distance_km": res["total_distance_km"],
                    "estimated_time_min": res["estimated_time_min"],
                    "max_payload_tons": payload_tons,
                    "weather_feasible": weather_hazard not in ("Cyclone", "Snowfall or Severe Weather") or not (has_heli or has_air),
                    "infrastructure_verified": True,
                    "safety_note": (
                        "Air-drop / Helipad verified in scenario topology."
                        if (has_heli or has_air)
                        else note
                    ),
                    "rank_score": rank_score,
                    "geometry_geojson": res["geometry_geojson"],
                }
            )

    options.sort(key=lambda o: o["rank_score"])
    # Deduplicate identical segment paths from same depot
    seen = set()
    unique_options = []
    for opt in options:
        sig = (opt["depot_id"], tuple(opt["segment_ids"]))
        if sig not in seen:
            seen.add(sig)
            unique_options.append(opt)

    return {
        "destination_id": dest.destination_id,
        "destination_name": dest.name,
        "helipad_available": dest.helipad_available,
        "waterway_access": dest.waterway_access,
        "air_drop_approved": dest.air_drop_approved,
        "weather_hazard": weather_hazard,
        "recommended": unique_options[0] if unique_options else None,
        "options": unique_options[:8],
    }
