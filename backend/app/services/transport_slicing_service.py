from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session
from app.models import TransportSegment, TransportNode, GeographicalSlice


def get_state_segments(db: Session, state_id: int) -> List[TransportSegment]:
    return (
        db.query(TransportSegment)
        .filter(TransportSegment.state_id == state_id)
        .order_by(TransportSegment.segment_id)
        .all()
    )


def get_segment_detail(db: Session, segment_id: str) -> Optional[Dict[str, Any]]:
    seg = db.query(TransportSegment).filter(TransportSegment.segment_id == segment_id).first()
    if not seg:
        return None
    s_node = db.query(TransportNode).filter(TransportNode.id == seg.start_node_id).first()
    e_node = db.query(TransportNode).filter(TransportNode.id == seg.end_node_id).first()
    return {
        "segment_id": seg.segment_id,
        "state_id": seg.state_id,
        "name": seg.name,
        "start_location": seg.start_location,
        "end_location": seg.end_location,
        "start_node_code": s_node.node_code if s_node else None,
        "end_node_code": e_node.node_code if e_node else None,
        "road_type": seg.road_type,
        "transport_mode": seg.transport_mode,
        "is_bridge": seg.is_bridge,
        "length_km": seg.length_km,
        "base_travel_time_min": seg.base_travel_time_min,
        "estimated_travel_time_min": seg.estimated_travel_time_min,
        "max_payload_tons": seg.max_payload_tons,
        "accessibility": seg.accessibility,
        "risk_level": seg.risk_level,
        "disaster_intersection_status": seg.disaster_intersection_status,
        "current_status": seg.current_status,
        "status_reason": seg.status_reason,
        "connected_slices": seg.connected_slices,
        "connected_depots": seg.connected_depots,
        "connected_destinations": seg.connected_destinations,
        "sub_segments": seg.sub_segments,
        "geometry_geojson": seg.geometry_geojson,
    }


def split_segment_into_granular_subsegments(db: Session, segment_id: str, parts: int = 3) -> TransportSegment:
    """Dynamically subdivides a transport segment into smaller inspectable sub-segments."""
    seg = db.query(TransportSegment).filter(TransportSegment.segment_id == segment_id).first()
    if not seg:
        raise ValueError(f"Segment {segment_id} not found")
    parts = max(2, min(6, parts))
    coords = seg.geometry_geojson.get("coordinates", [])
    if len(coords) < 2:
        return seg
    start_pt = coords[0]
    end_pt = coords[-1]
    new_subs = []
    for idx in range(parts):
        t0 = idx / parts
        t1 = (idx + 1) / parts
        p0 = [
            round(start_pt[0] + (end_pt[0] - start_pt[0]) * t0, 5),
            round(start_pt[1] + (end_pt[1] - start_pt[1]) * t0, 5),
        ]
        p1 = [
            round(start_pt[0] + (end_pt[0] - start_pt[0]) * t1, 5),
            round(start_pt[1] + (end_pt[1] - start_pt[1]) * t1, 5),
        ]
        new_subs.append(
            {
                "sub_id": f"{seg.segment_id}-S{idx + 1}",
                "label": f"Sector {idx + 1}/{parts}: {seg.start_location if idx == 0 else f'Km {round(seg.length_km * t0, 1)}'} → {seg.end_location if idx == parts - 1 else f'Km {round(seg.length_km * t1, 1)}'}",
                "length_km": round(seg.length_km / parts, 1),
                "status": seg.current_status,
                "coords": [p0, p1],
            }
        )
    seg.sub_segments = new_subs
    db.commit()
    db.refresh(seg)
    return seg


def override_segment_status(
    db: Session,
    segment_id: str,
    status: str,
    reason: str = "Operator status update",
) -> TransportSegment:
    allowed = {"Open", "Partially Accessible", "High Risk", "Blocked", "Unknown"}
    if status not in allowed:
        raise ValueError(f"Invalid status '{status}'. Must be one of {sorted(allowed)}")

    seg = db.query(TransportSegment).filter(TransportSegment.segment_id == segment_id).first()
    if not seg:
        raise ValueError(f"Segment {segment_id} not found")

    seg.current_status = status
    seg.status_reason = reason
    if status == "Blocked":
        seg.accessibility = 0.0
        seg.risk_level = "Critical"
        seg.estimated_travel_time_min = round(seg.base_travel_time_min * 9.0, 1)
    elif status == "High Risk":
        seg.accessibility = 0.35
        seg.risk_level = "High"
        seg.estimated_travel_time_min = round(seg.base_travel_time_min * 2.2, 1)
    elif status == "Partially Accessible":
        seg.accessibility = 0.6
        seg.risk_level = "Moderate"
        seg.estimated_travel_time_min = round(seg.base_travel_time_min * 1.5, 1)
    elif status == "Unknown":
        seg.accessibility = 0.5
        seg.risk_level = "Moderate"
    else:
        seg.accessibility = 1.0
        seg.risk_level = "Low"
        seg.estimated_travel_time_min = seg.base_travel_time_min

    if seg.sub_segments:
        updated_subs = []
        for sub in seg.sub_segments:
            copy_sub = dict(sub)
            copy_sub["status"] = status
            updated_subs.append(copy_sub)
        seg.sub_segments = updated_subs

    db.commit()
    db.refresh(seg)
    return seg
