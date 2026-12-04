import json
import math
import os
from typing import Any, Dict, List, Tuple


DATA_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data"))
RAW_DIR = os.path.join(DATA_DIR, "boundaries")
OUT_FILE = os.path.join(DATA_DIR, "real_ne_boundaries.json")


def _perp_dist(pt: List[float], a: List[float], b: List[float]) -> float:
    dx = b[0] - a[0]
    dy = b[1] - a[1]
    if dx == 0 and dy == 0:
        return math.hypot(pt[0] - a[0], pt[1] - a[1])
    t = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    proj_x = a[0] + t * dx
    proj_y = a[1] + t * dy
    return math.hypot(pt[0] - proj_x, pt[1] - proj_y)


def douglas_peucker(pts: List[List[float]], tolerance: float) -> List[List[float]]:
    if len(pts) < 4:
        return pts
    dmax = 0.0
    index = 0
    end = len(pts) - 1
    for i in range(1, end):
        d = _perp_dist(pts[i], pts[0], pts[end])
        if d > dmax:
            index = i
            dmax = d
    if dmax > tolerance:
        rec1 = douglas_peucker(pts[: index + 1], tolerance)
        rec2 = douglas_peucker(pts[index:], tolerance)
        return rec1[:-1] + rec2
    return [pts[0], pts[end]]


def simplify_ring(ring: List[List[float]], tolerance: float) -> List[List[float]]:
    if len(ring) < 5:
        return ring
    simplified = douglas_peucker(ring, tolerance)
    if len(simplified) < 4:
        simplified = ring[:: max(1, len(ring) // 8)]
    if simplified[0] != simplified[-1]:
        simplified.append(simplified[0])
    return [[round(p[0], 4), round(p[1], 4)] for p in simplified]


def extract_main_polygon(geometry: Dict[str, Any], tolerance: float) -> Dict[str, Any]:
    gtype = geometry.get("type")
    coords = geometry.get("coordinates", [])
    if gtype == "Polygon":
        return {"type": "Polygon", "coordinates": [simplify_ring(coords[0], tolerance)]}
    if gtype == "MultiPolygon":
        # Pick largest rings (mainland + major significant polygons, ignoring tiny islets)
        rings_with_len = [(poly[0], len(poly[0])) for poly in coords if poly and len(poly[0]) >= 4]
        rings_with_len.sort(key=lambda x: x[1], reverse=True)
        if not rings_with_len:
            return {"type": "Polygon", "coordinates": [[]]}
        # Use largest mainland polygon as primary Polygon for fast clean rendering & slicing
        main_ring = simplify_ring(rings_with_len[0][0], tolerance)
        return {"type": "Polygon", "coordinates": [main_ring]}
    return geometry


def build_real_boundaries() -> Dict[str, Any]:
    state_name_to_code = {
        "Assam": "AS",
        "Arunachal Pradesh": "AR",
        "Sikkim": "SK",
        "Meghalaya": "ML",
        "Nagaland": "NL",
        "Manipur": "MN",
        "Mizoram": "MZ",
        "Tripura": "TR",
    }

    ind_path = os.path.join(RAW_DIR, "IND_ADM1.geojson")
    ind_data = json.load(open(ind_path, encoding="utf-8"))
    states_out: Dict[str, Any] = {}
    for feat in ind_data["features"]:
        name = feat.get("properties", {}).get("shapeName")
        if name in state_name_to_code:
            code = state_name_to_code[name]
            tol = 0.004 if code in ("SK", "TR") else 0.007
            states_out[code] = extract_main_polygon(feat["geometry"], tol)

    country_files = {
        "BD": ("BGD.geojson", 0.008),
        "BT": ("BTN.geojson", 0.005),
        "NP": ("NPL.geojson", 0.008),
        "MM": ("MMR.geojson", 0.014),
        "CN": ("CHN.geojson", 0.035),
    }
    countries_out: Dict[str, Any] = {}
    for code, (fname, tol) in country_files.items():
        c_data = json.load(open(os.path.join(RAW_DIR, fname), encoding="utf-8"))
        feat = c_data["features"][0]
        countries_out[code] = extract_main_polygon(feat["geometry"], tol)

    result = {
        "source": "geoBoundaries gbOpen (CC BY 4.0) - Verified Real ADM0/ADM1 Boundaries",
        "states": states_out,
        "countries": countries_out,
    }
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(result, f)
    return result


def load_real_boundaries() -> Dict[str, Any]:
    if not os.path.exists(OUT_FILE):
        return build_real_boundaries()
    with open(OUT_FILE, encoding="utf-8") as f:
        return json.load(f)


if __name__ == "__main__":
    res = build_real_boundaries()
    for k, g in res["states"].items():
        print("State", k, "vertices:", len(g["coordinates"][0]))
    for k, g in res["countries"].items():
        print("Country", k, "vertices:", len(g["coordinates"][0]))
