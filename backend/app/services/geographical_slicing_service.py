import math
from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session
from app.models import (
    State,
    District,
    GeographicalSlice,
    Depot,
    Destination,
    Demand,
    TransportSegment,
)
from app.services.gis_service import (
    create_hexagon_polygon,
    haversine_km,
    km_to_deg_lat,
    km_to_deg_lng,
    linestring_intersects_polygon,
    point_in_geojson,
    polygon_area_sq_km,
    polygon_centroid,
    polygon_ring_from_geojson,
)


HEX_RESOLUTION_KM = {
    5: 38.0,
    6: 26.0,
    7: 18.0,
    8: 12.0,
}


def _find_nearest_district(lat: float, lng: float, districts: List[District]) -> Optional[District]:
    for d in districts:
        if point_in_geojson(lat, lng, d.boundary_geojson):
            return d
    if not districts:
        return None
    return min(districts, key=lambda d: haversine_km(lat, lng, d.center_lat, d.center_lng))


def _compute_slice_logistics_attrs(
    lat: float,
    lng: float,
    geom: Dict[str, Any],
    districts: List[District],
    depots: List[Depot],
    destinations: List[Destination],
    demands: List[Demand],
) -> Dict[str, Any]:
    dist = _find_nearest_district(lat, lng, districts)
    sorted_depots = sorted(depots, key=lambda dp: haversine_km(lat, lng, dp.lat, dp.lng))
    primary_depot = sorted_depots[0] if sorted_depots else None
    alt_depot = sorted_depots[1] if len(sorted_depots) > 1 else primary_depot

    # Aggregate demands of destinations falling inside or near this slice
    inside_dests = [dst for dst in destinations if point_in_geojson(dst.lat, dst.lng, geom)]
    dest_ids = {dst.destination_id for dst in inside_dests}
    slice_demands = [dm for dm in demands if dm.destination_id in dest_ids]

    if slice_demands:
        crit = sum(dm.required_qty for dm in slice_demands if dm.channel == "CRITICAL")
        reg = sum(dm.required_qty for dm in slice_demands if dm.channel == "REGULAR")
        blk = sum(dm.required_qty for dm in slice_demands if dm.channel == "BULK")
        pop = sum(dst.population_served for dst in inside_dests)
    else:
        # Realistic synthetic baseline demand proportional to district population density
        base_pop = (dist.population // 80) if dist and dist.population else 1200
        pop = max(400, min(8500, base_pop))
        crit = round(pop * 0.018, 1)
        reg = round(pop * 0.055, 1)
        blk = round(pop * 0.090, 1)

    total_demand = crit + reg + blk
    # Stock locally staged at nearest depot share
    avail_stock = round(total_demand * 1.15, 1) if primary_depot else round(total_demand * 0.7, 1)
    coverage_days = round(max(1.0, (avail_stock / max(1.0, total_demand)) * 5.0), 1)

    return {
        "district_id": dist.id if dist else None,
        "nearest_warehouse_id": primary_depot.id if primary_depot else None,
        "alternative_warehouse_id": alt_depot.id if alt_depot else None,
        "population_demand": int(pop),
        "critical_demand": crit,
        "regular_demand": reg,
        "bulk_demand": blk,
        "available_stock": avail_stock,
        "stock_coverage_days": coverage_days,
    }


def _link_segments_to_slices(db: Session, state_id: int, slices: List[GeographicalSlice]) -> None:
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()
    for seg in segments:
        coords = seg.geometry_geojson.get("coordinates", [])
        hit_slices = []
        for sl in slices:
            if linestring_intersects_polygon(coords, sl.geometry_geojson):
                hit_slices.append(sl.slice_id)
        seg.connected_slices = hit_slices


def generate_slices_for_state(
    db: Session,
    state_id: int,
    method: str = "grid",
    resolution: float = 35.0,
) -> List[GeographicalSlice]:
    """
    Dynamically generates geographical slices for a state using:
    - 'grid': configurable cell size in km (15..80 km)
    - 'hexagonal': H3-compatible hexagonal grid (resolution 5..8)
    - 'district': administrative district-level operational slices
    Preserves custom slices unless explicitly deleted.
    """
    state = db.query(State).filter(State.id == state_id).first()
    if not state:
        raise ValueError(f"State {state_id} not found")

    districts = db.query(District).filter(District.state_id == state_id).all()
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    destinations = db.query(Destination).filter(Destination.state_id == state_id).all()
    demands = db.query(Demand).filter(Demand.state_id == state_id).all()

    # Remove previous non-custom slices for this state
    db.query(GeographicalSlice).filter(
        GeographicalSlice.state_id == state_id,
        GeographicalSlice.is_custom == False,
    ).delete(synchronize_session=False)
    db.flush()
    db.expire_all()

    ring = polygon_ring_from_geojson(state.boundary_geojson)
    min_lng = min(p[0] for p in ring)
    max_lng = max(p[0] for p in ring)
    min_lat = min(p[1] for p in ring)
    max_lat = max(p[1] for p in ring)

    created: List[GeographicalSlice] = []
    prefix_map = {"grid": "GRD", "hexagonal": "HEX", "district": "DIS"}
    method_tag = prefix_map.get(method, "GRD")

    if method == "district":
        for idx, dist in enumerate(districts, start=1):
            geom = dist.boundary_geojson
            d_ring = polygon_ring_from_geojson(geom)
            clat, clng = polygon_centroid(d_ring)
            area = polygon_area_sq_km(d_ring)
            attrs = _compute_slice_logistics_attrs(clat, clng, geom, districts, depots, destinations, demands)
            sid = f"{state.code}-DIS-{idx:03d}"
            sl = GeographicalSlice(
                slice_id=sid,
                state_id=state.id,
                slicing_method="district",
                resolution=float(len(districts)),
                operational_zone=f"Zone-{dist.name[:8].upper()}",
                geometry_geojson=geom,
                centroid_lat=round(clat, 5),
                centroid_lng=round(clng, 5),
                area_sq_km=area,
                neighbors=[],
                base_risk_score=0.18,
                risk_score=0.18,
                risk_level="Low",
                affected_percentage=0.0,
                impact_status="Unaffected",
                base_connectivity="Open",
                transport_connectivity="Open",
                delivery_status="Scheduled",
                accessibility_status="Accessible",
                **attrs,
            )
            db.add(sl)
            created.append(sl)

    elif method == "hexagonal":
        res_int = int(max(5, min(8, round(resolution if 5 <= resolution <= 8 else 6))))
        hex_radius_km = HEX_RESOLUTION_KM[res_int]
        dlat_step = km_to_deg_lat(hex_radius_km * 1.5)
        dlng_step = km_to_deg_lng(hex_radius_km * math.sqrt(3), state.center_lat)

        idx = 1
        row = 0
        lat = min_lat
        while lat <= max_lat + dlat_step * 0.3:
            lng_offset = (dlng_step * 0.5) if (row % 2 == 1) else 0.0
            lng = min_lng + lng_offset
            while lng <= max_lng + dlng_step * 0.3:
                hex_geom = create_hexagon_polygon(lat, lng, hex_radius_km)
                hex_ring = polygon_ring_from_geojson(hex_geom)
                # Keep hex if center or any vertex lies inside state boundary
                if point_in_geojson(lat, lng, state.boundary_geojson) or any(
                    point_in_geojson(pt[1], pt[0], state.boundary_geojson) for pt in hex_ring
                ):
                    area = polygon_area_sq_km(hex_ring)
                    attrs = _compute_slice_logistics_attrs(lat, lng, hex_geom, districts, depots, destinations, demands)
                    sid = f"{state.code}-HEX-R{res_int}-{idx:03d}"
                    sl = GeographicalSlice(
                        slice_id=sid,
                        state_id=state.id,
                        slicing_method="hexagonal",
                        resolution=float(res_int),
                        operational_zone=f"H3-Zone-{(idx - 1) // 4 + 1}",
                        geometry_geojson=hex_geom,
                        centroid_lat=round(lat, 5),
                        centroid_lng=round(lng, 5),
                        area_sq_km=area,
                        neighbors=[],
                        base_risk_score=0.15,
                        risk_score=0.15,
                        risk_level="Low",
                        affected_percentage=0.0,
                        impact_status="Unaffected",
                        base_connectivity="Open",
                        transport_connectivity="Open",
                        delivery_status="Scheduled",
                        accessibility_status="Accessible",
                        **attrs,
                    )
                    db.add(sl)
                    created.append(sl)
                    idx += 1
                lng += dlng_step
            lat += dlat_step
            row += 1

    else:
        # Grid slicing
        cell_km = max(14.0, min(85.0, float(resolution)))
        dlat = km_to_deg_lat(cell_km)
        dlng = km_to_deg_lng(cell_km, state.center_lat)
        idx = 1
        lat = min_lat
        while lat < max_lat:
            lng = min_lng
            while lng < max_lng:
                c_lat = lat + dlat / 2.0
                c_lng = lng + dlng / 2.0
                cell_ring = [
                    [round(lng, 5), round(lat, 5)],
                    [round(lng + dlng, 5), round(lat, 5)],
                    [round(lng + dlng, 5), round(lat + dlat, 5)],
                    [round(lng, 5), round(lat + dlat, 5)],
                    [round(lng, 5), round(lat, 5)],
                ]
                cell_geom = {"type": "Polygon", "coordinates": [cell_ring]}
                if point_in_geojson(c_lat, c_lng, state.boundary_geojson) or any(
                    point_in_geojson(pt[1], pt[0], state.boundary_geojson) for pt in cell_ring[:4]
                ):
                    area = polygon_area_sq_km(cell_ring)
                    attrs = _compute_slice_logistics_attrs(c_lat, c_lng, cell_geom, districts, depots, destinations, demands)
                    sid = f"{state.code}-{method_tag}-{idx:03d}"
                    sl = GeographicalSlice(
                        slice_id=sid,
                        state_id=state.id,
                        slicing_method="grid",
                        resolution=cell_km,
                        operational_zone=f"Sector-{chr(65 + ((idx - 1) % 6))}",
                        geometry_geojson=cell_geom,
                        centroid_lat=round(c_lat, 5),
                        centroid_lng=round(c_lng, 5),
                        area_sq_km=area,
                        neighbors=[],
                        base_risk_score=0.14,
                        risk_score=0.14,
                        risk_level="Low",
                        affected_percentage=0.0,
                        impact_status="Unaffected",
                        base_connectivity="Open",
                        transport_connectivity="Open",
                        delivery_status="Scheduled",
                        accessibility_status="Accessible",
                        **attrs,
                    )
                    db.add(sl)
                    created.append(sl)
                    idx += 1
                lng += dlng
            lat += dlat

    db.flush()

    # Compute neighbor adjacency between slices (for hexagonal and grid grouping)
    threshold_km = (
        HEX_RESOLUTION_KM.get(int(round(resolution)), 26.0) * 2.1
        if method == "hexagonal"
        else max(25.0, float(resolution) * 1.45)
    )
    for sl in created:
        nbrs = [
            other.slice_id
            for other in created
            if other.slice_id != sl.slice_id
            and haversine_km(sl.centroid_lat, sl.centroid_lng, other.centroid_lat, other.centroid_lng) <= threshold_km
        ]
        sl.neighbors = nbrs[:8]

    # Re-link destinations to nearest slice
    for dst in destinations:
        if created:
            nearest = min(created, key=lambda s: haversine_km(dst.lat, dst.lng, s.centroid_lat, s.centroid_lng))
            dst.slice_id = nearest.slice_id

    _link_segments_to_slices(db, state_id, created)
    db.commit()
    from app.services.slice_supply_service import recalculate_slice_supply
    recalculate_slice_supply(db, state_id)
    return created


def create_custom_slice(
    db: Session,
    state_id: int,
    name: str,
    geometry_geojson: Dict[str, Any],
) -> GeographicalSlice:
    state = db.query(State).filter(State.id == state_id).first()
    if not state:
        raise ValueError("State not found")

    ring = polygon_ring_from_geojson(geometry_geojson)
    if len(ring) < 3:
        raise ValueError("Custom slice requires a valid Polygon geometry with at least 3 points")

    clat, clng = polygon_centroid(ring)
    area = polygon_area_sq_km(ring)
    districts = db.query(District).filter(District.state_id == state_id).all()
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    destinations = db.query(Destination).filter(Destination.state_id == state_id).all()
    demands = db.query(Demand).filter(Demand.state_id == state_id).all()

    attrs = _compute_slice_logistics_attrs(clat, clng, geometry_geojson, districts, depots, destinations, demands)
    existing_custom = db.query(GeographicalSlice).filter(
        GeographicalSlice.state_id == state_id,
        GeographicalSlice.is_custom == True,
    ).count()

    sl = GeographicalSlice(
        slice_id=f"{state.code}-CST-{existing_custom + 1:03d}",
        state_id=state.id,
        slicing_method="custom",
        resolution=0.0,
        operational_zone=name or "Custom Zone",
        geometry_geojson=geometry_geojson,
        centroid_lat=round(clat, 5),
        centroid_lng=round(clng, 5),
        area_sq_km=area,
        neighbors=[],
        base_risk_score=0.2,
        risk_score=0.2,
        risk_level="Low",
        affected_percentage=0.0,
        impact_status="Unaffected",
        base_connectivity="Open",
        transport_connectivity="Open",
        delivery_status="Scheduled",
        accessibility_status="Accessible",
        is_custom=True,
        data_classification="imported",
        **attrs,
    )
    db.add(sl)
    db.commit()
    db.refresh(sl)
    return sl
