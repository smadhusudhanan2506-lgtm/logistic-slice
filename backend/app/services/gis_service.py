import csv
import io
import json
import math
import xml.etree.ElementTree as ET
from typing import Any, Dict, List, Optional, Tuple


EARTH_RADIUS_KM = 6371.0


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    lat1_r, lng1_r, lat2_r, lng2_r = map(math.radians, [lat1, lng1, lat2, lng2])
    dlat = lat2_r - lat1_r
    dlng = lng2_r - lng1_r
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1_r) * math.cos(lat2_r) * math.sin(dlng / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def km_to_deg_lat(km: float) -> float:
    return km / 110.574


def km_to_deg_lng(km: float, lat: float) -> float:
    cos_lat = max(0.2, math.cos(math.radians(lat)))
    return km / (111.320 * cos_lat)


def polygon_ring_from_geojson(geometry: Dict[str, Any]) -> List[List[float]]:
    gtype = geometry.get("type", "")
    coords = geometry.get("coordinates", [])
    if gtype == "Polygon" and coords:
        return coords[0]
    if gtype == "MultiPolygon" and coords and coords[0]:
        return coords[0][0]
    return []


def polygon_centroid(ring: List[List[float]]) -> Tuple[float, float]:
    """Returns (lat, lng) centroid of a GeoJSON [lng, lat] ring."""
    if not ring:
        return (0.0, 0.0)
    pts = ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else ring
    lngs = [p[0] for p in pts]
    lats = [p[1] for p in pts]
    return (sum(lats) / len(lats), sum(lngs) / len(lngs))


def polygon_area_sq_km(ring: List[List[float]]) -> float:
    if len(ring) < 3:
        return 0.0
    clat, _ = polygon_centroid(ring)
    cos_lat = math.cos(math.radians(clat))
    area = 0.0
    n = len(ring)
    for i in range(n):
        j = (i + 1) % n
        x1 = ring[i][0] * 111.320 * cos_lat
        y1 = ring[i][1] * 110.574
        x2 = ring[j][0] * 111.320 * cos_lat
        y2 = ring[j][1] * 110.574
        area += x1 * y2 - x2 * y1
    return round(abs(area) / 2.0, 2)


def point_in_ring(lng: float, lat: float, ring: List[List[float]]) -> bool:
    if len(ring) < 3:
        return False
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        intersect = ((yi > lat) != (yj > lat)) and (
            lng < (xj - xi) * (lat - yi) / ((yj - yi) if (yj - yi) != 0 else 1e-12) + xi
        )
        if intersect:
            inside = not inside
        j = i
    return inside


def point_in_geojson(lat: float, lng: float, geometry: Dict[str, Any]) -> bool:
    gtype = geometry.get("type", "")
    coords = geometry.get("coordinates", [])
    if gtype == "Polygon" and coords:
        return point_in_ring(lng, lat, coords[0])
    if gtype == "MultiPolygon":
        return any(point_in_ring(lng, lat, poly[0]) for poly in coords if poly)
    return False


def _ccw(a: Tuple[float, float], b: Tuple[float, float], c: Tuple[float, float]) -> bool:
    return (c[1] - a[1]) * (b[0] - a[0]) > (b[1] - a[1]) * (c[0] - a[0])


def segments_intersect(
    p1: Tuple[float, float], p2: Tuple[float, float], p3: Tuple[float, float], p4: Tuple[float, float]
) -> bool:
    return (_ccw(p1, p3, p4) != _ccw(p2, p3, p4)) and (_ccw(p1, p2, p3) != _ccw(p1, p2, p4))


def linestring_intersects_polygon(coords: List[List[float]], polygon_geom: Dict[str, Any]) -> bool:
    ring = polygon_ring_from_geojson(polygon_geom)
    if len(ring) < 3 or len(coords) < 2:
        return False
    # Check vertices and midpoints inside polygon
    for idx in range(len(coords) - 1):
        p1 = coords[idx]
        p2 = coords[idx + 1]
        for t in (0.0, 0.25, 0.5, 0.75, 1.0):
            lng = p1[0] + (p2[0] - p1[0]) * t
            lat = p1[1] + (p2[1] - p1[1]) * t
            if point_in_ring(lng, lat, ring):
                return True
        # Check edge-edge intersection
        for r_idx in range(len(ring) - 1):
            if segments_intersect(
                (p1[0], p1[1]),
                (p2[0], p2[1]),
                (ring[r_idx][0], ring[r_idx][1]),
                (ring[r_idx + 1][0], ring[r_idx + 1][1]),
            ):
                return True
    return False


def polygon_overlap_percentage(slice_geom: Dict[str, Any], disaster_geom: Dict[str, Any]) -> float:
    """Estimates % of slice_geom covered by disaster_geom using a 6x6 stratified sample grid + vertex checks."""
    s_ring = polygon_ring_from_geojson(slice_geom)
    d_ring = polygon_ring_from_geojson(disaster_geom)
    if len(s_ring) < 3 or len(d_ring) < 3:
        return 0.0

    min_lng = min(p[0] for p in s_ring)
    max_lng = max(p[0] for p in s_ring)
    min_lat = min(p[1] for p in s_ring)
    max_lat = max(p[1] for p in s_ring)

    d_min_lng = min(p[0] for p in d_ring)
    d_max_lng = max(p[0] for p in d_ring)
    d_min_lat = min(p[1] for p in d_ring)
    d_max_lat = max(p[1] for p in d_ring)

    # Fast bounding box reject
    if max_lng < d_min_lng or min_lng > d_max_lng or max_lat < d_min_lat or min_lat > d_max_lat:
        return 0.0

    inside_slice = 0
    inside_both = 0
    steps = 7
    for i in range(steps):
        for j in range(steps):
            lng = min_lng + (max_lng - min_lng) * (i + 0.5) / steps
            lat = min_lat + (max_lat - min_lat) * (j + 0.5) / steps
            if point_in_ring(lng, lat, s_ring):
                inside_slice += 1
                if point_in_ring(lng, lat, d_ring):
                    inside_both += 1

    if inside_slice == 0:
        clat, clng = polygon_centroid(s_ring)
        return 100.0 if point_in_ring(clng, clat, d_ring) else 0.0

    pct = (inside_both / inside_slice) * 100.0
    # Edge check: if small overlap missed by grid, check disaster vertices inside slice or edge crossings
    if pct == 0.0:
        for p in d_ring:
            if point_in_ring(p[0], p[1], s_ring):
                return 8.0
        for p in s_ring:
            if point_in_ring(p[0], p[1], d_ring):
                return 8.0
        for i in range(len(s_ring) - 1):
            for j in range(len(d_ring) - 1):
                if segments_intersect(
                    (s_ring[i][0], s_ring[i][1]),
                    (s_ring[i + 1][0], s_ring[i + 1][1]),
                    (d_ring[j][0], d_ring[j][1]),
                    (d_ring[j + 1][0], d_ring[j + 1][1]),
                ):
                    return 6.0
    return round(min(100.0, pct), 1)


def create_circle_polygon(center_lat: float, center_lng: float, radius_km: float, points: int = 32) -> Dict[str, Any]:
    dlat = km_to_deg_lat(radius_km)
    dlng = km_to_deg_lng(radius_km, center_lat)
    ring = []
    for i in range(points):
        angle = 2 * math.pi * i / points
        lng = round(center_lng + dlng * math.cos(angle), 5)
        lat = round(center_lat + dlat * math.sin(angle), 5)
        ring.append([lng, lat])
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}


def create_disaster_polygon(
    center_lat: float,
    center_lng: float,
    radius_km: float,
    disaster_type: str,
) -> Dict[str, Any]:
    """
    Creates hazard-shaped GeoJSON polygons:
    - Flood: organic river-valley elongated floodplain lobe
    - Landslide: directional hillslope debris-fan runout
    - Earthquake / Others: radial seismic shake / hazard perimeter
    """
    points = 36
    dlat = km_to_deg_lat(radius_km)
    dlng = km_to_deg_lng(radius_km, center_lat)
    ring = []

    if disaster_type == "Flood":
        # Elongated along ENE river corridor (~22 deg) with organic meandering lobes
        rot = math.radians(22)
        for i in range(points):
            a = 2 * math.pi * i / points
            wobble = 1.0 + 0.16 * math.sin(3 * a + 0.5) + 0.08 * math.cos(5 * a)
            rx = 1.38 * wobble * math.cos(a)
            ry = 0.72 * wobble * math.sin(a)
            gx = rx * math.cos(rot) - ry * math.sin(rot)
            gy = rx * math.sin(rot) + ry * math.cos(rot)
            ring.append([round(center_lng + dlng * gx, 5), round(center_lat + dlat * gy, 5)])
    elif disaster_type == "Landslide":
        # Debris fan: narrow upper scarp crown, wider downslope runout
        rot = math.radians(-35)
        for i in range(points):
            a = 2 * math.pi * i / points
            fan = 1.0 + 0.28 * math.sin(a) + 0.12 * math.cos(2 * a)
            rx = 0.75 * fan * math.cos(a)
            ry = 1.15 * fan * math.sin(a)
            gx = rx * math.cos(rot) - ry * math.sin(rot)
            gy = rx * math.sin(rot) + ry * math.cos(rot)
            ring.append([round(center_lng + dlng * gx, 5), round(center_lat + dlat * gy, 5)])
    else:
        return create_circle_polygon(center_lat, center_lng, radius_km, points=points)

    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}


def create_hexagon_polygon(center_lat: float, center_lng: float, radius_km: float) -> Dict[str, Any]:
    dlat = km_to_deg_lat(radius_km)
    dlng = km_to_deg_lng(radius_km, center_lat)
    ring = []
    for i in range(6):
        angle = math.radians(60 * i + 30)
        lng = round(center_lng + dlng * math.cos(angle), 5)
        lat = round(center_lat + dlat * math.sin(angle), 5)
        ring.append([lng, lat])
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}


def parse_uploaded_file(filename: str, content_bytes: bytes) -> Dict[str, Any]:
    """Validates and parses GeoJSON, CSV, or KML uploads into standardized feature records."""
    lower = filename.lower()
    text = content_bytes.decode("utf-8", errors="replace")

    if lower.endswith(".geojson") or lower.endswith(".json"):
        data = json.loads(text)
        if data.get("type") == "FeatureCollection":
            features = data.get("features", [])
        elif data.get("type") == "Feature":
            features = [data]
        elif data.get("type") in ("Polygon", "MultiPolygon", "LineString", "Point"):
            features = [{"type": "Feature", "properties": {"name": filename}, "geometry": data}]
        else:
            raise ValueError("Invalid GeoJSON: expected FeatureCollection, Feature, or Geometry.")
        if not features:
            raise ValueError("GeoJSON contains no features.")
        return {"format": "geojson", "features": features}

    if lower.endswith(".csv"):
        reader = csv.DictReader(io.StringIO(text))
        rows = list(reader)
        if not rows:
            raise ValueError("CSV file is empty or missing headers.")
        return {"format": "csv", "rows": rows, "headers": reader.fieldnames or []}

    if lower.endswith(".kml"):
        root = ET.fromstring(text)
        ns = {"kml": "http://www.opengis.net/kml/2.2"}
        placemarks = root.findall(".//kml:Placemark", ns) or root.findall(".//Placemark")
        features = []
        for idx, pm in enumerate(placemarks):
            name_el = pm.find("kml:name", ns) or pm.find("name")
            name = name_el.text.strip() if name_el is not None and name_el.text else f"KML Feature {idx + 1}"
            coords_el = pm.find(".//kml:coordinates", ns) or pm.find(".//coordinates")
            if coords_el is None or not coords_el.text:
                continue
            pts = []
            for token in coords_el.text.strip().split():
                parts = token.split(",")
                if len(parts) >= 2:
                    pts.append([float(parts[0]), float(parts[1])])
            if len(pts) >= 3:
                if pts[0] != pts[-1]:
                    pts.append(pts[0])
                geom = {"type": "Polygon", "coordinates": [pts]}
            elif len(pts) == 2:
                geom = {"type": "LineString", "coordinates": pts}
            elif len(pts) == 1:
                geom = {"type": "Point", "coordinates": pts[0]}
            else:
                continue
            features.append({"type": "Feature", "properties": {"name": name}, "geometry": geom})
        if not features:
            raise ValueError("No valid Placemark geometries found in KML.")
        return {"format": "kml", "features": features}

    raise ValueError("Unsupported file format. Upload .geojson, .json, .csv, or .kml.")
