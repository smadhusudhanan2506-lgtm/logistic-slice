from typing import Any, Dict, List
from sqlalchemy.orm import Session
from app.models import (
    DataSource,
    State,
    District,
    TransportNode,
    TransportSegment,
    Warehouse,
    Depot,
    Destination,
    Goods,
    Inventory,
    Demand,
    SupplyChannel,
    Disaster,
    Shipment,
    SupplyAllocation,
)
from app.services.gis_service import (
    haversine_km,
    polygon_area_sq_km,
    polygon_centroid,
)


def _make_district_poly(clat: float, clng: float, dlat: float, dlng: float) -> Dict[str, Any]:
    ring = [
        [round(clng - dlng, 4), round(clat - dlat * 0.7, 4)],
        [round(clng - dlng * 0.3, 4), round(clat - dlat, 4)],
        [round(clng + dlng * 0.8, 4), round(clat - dlat * 0.8, 4)],
        [round(clng + dlng, 4), round(clat + dlat * 0.2, 4)],
        [round(clng + dlng * 0.5, 4), round(clat + dlat, 4)],
        [round(clng - dlng * 0.6, 4), round(clat + dlat * 0.85, 4)],
        [round(clng - dlng, 4), round(clat - dlat * 0.7, 4)],
    ]
    return {"type": "Polygon", "coordinates": [ring]}


STATE_DEFINITIONS: List[Dict[str, Any]] = [
    {
        "code": "AS",
        "name": "Assam",
        "capital": "Dispur (Guwahati)",
        "center_lat": 26.25,
        "center_lng": 92.85,
        "default_zoom": 7,
        "primary_hazards": ["Flood", "Heavy Rainfall", "Road or Bridge Failure", "Landslide", "Cyclone"],
        "default_scenario_type": "Flood",
        "boundary": [
            [89.72, 26.68], [90.25, 26.85], [91.45, 26.88], [92.75, 26.92], [93.95, 27.15],
            [94.95, 27.65], [95.85, 27.85], [96.02, 27.45], [95.45, 26.95], [94.45, 26.62],
            [93.75, 26.15], [93.30, 25.45], [92.95, 24.42], [92.42, 24.48], [92.22, 25.15],
            [91.45, 25.92], [90.45, 25.98], [89.88, 25.58], [89.72, 26.68],
        ],
        "districts": [
            {"code": "AS-KMP", "name": "Kamrup Metro", "lat": 26.1445, "lng": 91.7362, "dlat": 0.28, "dlng": 0.38, "pop": 1253938, "terrain": "Riverine Plains"},
            {"code": "AS-SON", "name": "Sonitpur", "lat": 26.6528, "lng": 92.7926, "dlat": 0.30, "dlng": 0.42, "pop": 1192456, "terrain": "Foothills & Plains"},
            {"code": "AS-NAG", "name": "Nagaon", "lat": 26.3480, "lng": 92.6840, "dlat": 0.28, "dlng": 0.36, "pop": 1892550, "terrain": "Riverine Plains"},
            {"code": "AS-JOR", "name": "Jorhat & Majuli", "lat": 26.7509, "lng": 94.2037, "dlat": 0.32, "dlng": 0.38, "pop": 1092256, "terrain": "Brahmaputra Island & Plains"},
            {"code": "AS-DHM", "name": "Dhemaji", "lat": 27.4820, "lng": 94.5580, "dlat": 0.30, "dlng": 0.45, "pop": 686133, "terrain": "Floodplain"},
            {"code": "AS-DIB", "name": "Dibrugarh", "lat": 27.4728, "lng": 94.9120, "dlat": 0.30, "dlng": 0.42, "pop": 1326335, "terrain": "Upper Brahmaputra Valley"},
            {"code": "AS-CAC", "name": "Cachar (Barak Valley)", "lat": 24.8333, "lng": 92.7789, "dlat": 0.30, "dlng": 0.36, "pop": 1736617, "terrain": "River Valley"},
        ],
        "nodes": [
            {"code": "AS-WH-GHY", "name": "Guwahati Regional Logistics Hub", "type": "Warehouse", "lat": 26.1445, "lng": 91.7362, "district": "AS-KMP", "elev": 55, "air_drop": True},
            {"code": "AS-APT-GHY", "name": "Lokpriya Gopinath Airport", "type": "Airport", "lat": 26.1061, "lng": 91.5859, "district": "AS-KMP", "elev": 49, "weather": True, "air_drop": True},
            {"code": "AS-DEP-TEZ", "name": "Tezpur North-Bank Depot", "type": "Depot", "lat": 26.6528, "lng": 92.7926, "district": "AS-SON", "elev": 48},
            {"code": "AS-DEP-NAG", "name": "Nagaon Central Railhead Depot", "type": "Railhead", "lat": 26.3480, "lng": 92.6840, "district": "AS-NAG", "elev": 62},
            {"code": "AS-DEP-JOR", "name": "Jorhat Forward Supply Depot", "type": "Depot", "lat": 26.7509, "lng": 94.2037, "district": "AS-JOR", "elev": 116},
            {"code": "AS-APT-DIB", "name": "Dibrugarh Air & Rail Hub", "type": "Airport", "lat": 27.4839, "lng": 95.0169, "district": "AS-DIB", "elev": 110, "weather": True, "air_drop": True},
            {"code": "AS-DEP-SIL", "name": "Silchar Barak Depot", "type": "Depot", "lat": 24.8333, "lng": 92.7789, "district": "AS-CAC", "elev": 22},
            {"code": "AS-BRG-KOL", "name": "Koliabhomora Brahmaputra Bridge", "type": "Bridge", "lat": 26.6050, "lng": 92.8550, "district": "AS-SON", "elev": 50},
            {"code": "AS-BRG-BOG", "name": "Bogibeel Rail-Road Bridge", "type": "Bridge", "lat": 27.4090, "lng": 94.7600, "district": "AS-DIB", "elev": 102},
            {"code": "AS-JNC-LKP", "name": "Lakhimpur Junction", "type": "Junction", "lat": 27.2360, "lng": 94.1030, "district": "AS-DHM", "elev": 95},
            {"code": "AS-JNC-LUM", "name": "Lumding Rail & Road Junction", "type": "Junction", "lat": 25.7520, "lng": 93.1720, "district": "AS-NAG", "elev": 140},
            {"code": "AS-RVP-NIM", "name": "Nimati River Port", "type": "RiverPort", "lat": 26.8550, "lng": 94.1200, "district": "AS-JOR", "elev": 88},
            {"code": "AS-DST-MAJ", "name": "Majuli Island Relief Post", "type": "RemotePost", "lat": 26.9500, "lng": 94.1650, "district": "AS-JOR", "elev": 84, "helipad": True, "water": True},
            {"code": "AS-DST-DHM", "name": "Dhemaji Flood Relief Post", "type": "RemotePost", "lat": 27.4820, "lng": 94.5580, "district": "AS-DHM", "elev": 98, "helipad": True},
            {"code": "AS-DST-SAD", "name": "Sadiya Trans-River Post", "type": "RemotePost", "lat": 27.8320, "lng": 95.6620, "district": "AS-DIB", "elev": 124, "helipad": True, "water": True},
            {"code": "AS-DST-HAF", "name": "Haflong Hill Supply Post", "type": "RemotePost", "lat": 25.1700, "lng": 93.0180, "district": "AS-CAC", "elev": 513},
        ],
        "segments": [
            ("SEG-AS-01", "Guwahati - Tezpur NH-15", "AS-WH-GHY", "AS-DEP-TEZ", "National Highway", "road", False, 35.0),
            ("SEG-AS-02", "Guwahati - Nagaon NH-27", "AS-WH-GHY", "AS-DEP-NAG", "National Highway", "road", False, 40.0),
            ("SEG-AS-03", "Nagaon - Koliabhomora Approach", "AS-DEP-NAG", "AS-BRG-KOL", "State Highway", "road", False, 25.0),
            ("SEG-AS-04", "Koliabhomora Bridge Crossing", "AS-BRG-KOL", "AS-DEP-TEZ", "Bridge", "road", True, 28.0),
            ("SEG-AS-05", "Tezpur - Lakhimpur NH-15", "AS-DEP-TEZ", "AS-JNC-LKP", "National Highway", "road", False, 24.0),
            ("SEG-AS-06", "Lakhimpur - Dhemaji Highway", "AS-JNC-LKP", "AS-DST-DHM", "National Highway", "road", False, 22.0),
            ("SEG-AS-07", "Dhemaji - Bogibeel North Approach", "AS-DST-DHM", "AS-BRG-BOG", "National Highway", "road", False, 26.0),
            ("SEG-AS-08", "Bogibeel Bridge Crossing", "AS-BRG-BOG", "AS-APT-DIB", "Bridge", "road", True, 35.0),
            ("SEG-AS-09", "Nagaon - Jorhat NH-37 South Bank", "AS-DEP-NAG", "AS-DEP-JOR", "National Highway", "road", False, 35.0),
            ("SEG-AS-10", "Jorhat - Dibrugarh NH-37", "AS-DEP-JOR", "AS-APT-DIB", "National Highway", "road", False, 35.0),
            ("SEG-AS-11", "Jorhat - Nimati Port Road", "AS-DEP-JOR", "AS-RVP-NIM", "State Highway", "road", False, 18.0),
            ("SEG-AS-12", "Nimati - Majuli River Ferry NW-2", "AS-RVP-NIM", "AS-DST-MAJ", "Waterway", "water", False, 14.0),
            ("SEG-AS-13", "Lakhimpur - Majuli Embankment Road", "AS-JNC-LKP", "AS-DST-MAJ", "Border Road", "road", False, 12.0),
            ("SEG-AS-14", "Dibrugarh - Sadiya Bridge & NH-15", "AS-APT-DIB", "AS-DST-SAD", "Bridge", "road", True, 20.0),
            ("SEG-AS-15", "Nagaon - Lumding Hill Road", "AS-DEP-NAG", "AS-JNC-LUM", "National Highway", "road", False, 24.0),
            ("SEG-AS-16", "Lumding - Haflong Hill Corridor", "AS-JNC-LUM", "AS-DST-HAF", "State Highway", "road", False, 16.0),
            ("SEG-AS-17", "Haflong - Silchar NH-27", "AS-DST-HAF", "AS-DEP-SIL", "National Highway", "road", False, 22.0),
            ("SEG-AS-18", "Guwahati - Dibrugarh NF Railway", "AS-WH-GHY", "AS-APT-DIB", "Railway", "rail", False, 180.0),
            ("SEG-AS-19", "Guwahati - Lumding - Silchar Rail", "AS-WH-GHY", "AS-DEP-SIL", "Railway", "rail", False, 140.0),
            ("SEG-AS-20", "Guwahati Air Hub - Dibrugarh Cargo", "AS-APT-GHY", "AS-APT-DIB", "Air Corridor", "air", False, 40.0),
            ("SEG-AS-21", "Dibrugarh - Dhemaji Heli Shuttle", "AS-APT-DIB", "AS-DST-DHM", "Helicopter Link", "helicopter", False, 4.5),
            ("SEG-AS-22", "Dibrugarh - Sadiya Heli Shuttle", "AS-APT-DIB", "AS-DST-SAD", "Helicopter Link", "helicopter", False, 4.5),
            ("SEG-AS-23", "Guwahati - Majuli Heli Relief Link", "AS-APT-GHY", "AS-DST-MAJ", "Helicopter Link", "helicopter", False, 4.5),
        ],
    },
    {
        "code": "AR",
        "name": "Arunachal Pradesh",
        "capital": "Itanagar",
        "center_lat": 28.10,
        "center_lng": 94.65,
        "default_zoom": 7,
        "primary_hazards": ["Landslide", "Snowfall or Severe Weather", "Heavy Rainfall", "Road or Bridge Failure", "Earthquake"],
        "default_scenario_type": "Landslide",
        "boundary": [
            [91.58, 27.05], [91.68, 27.78], [92.45, 27.95], [93.45, 28.35], [94.55, 28.95],
            [95.65, 29.35], [96.65, 29.15], [97.35, 28.35], [96.95, 27.55], [96.15, 27.12],
            [95.55, 27.55], [94.45, 27.48], [93.65, 26.98], [92.55, 26.88], [91.58, 27.05],
        ],
        "districts": [
            {"code": "AR-PAP", "name": "Papum Pare (Itanagar)", "lat": 27.0844, "lng": 93.6053, "dlat": 0.25, "dlng": 0.35, "pop": 176573, "terrain": "Foothills"},
            {"code": "AR-TAW", "name": "Tawang", "lat": 27.5861, "lng": 91.8594, "dlat": 0.25, "dlng": 0.32, "pop": 49977, "terrain": "High Altitude"},
            {"code": "AR-WKM", "name": "West Kameng (Bomdila)", "lat": 27.2645, "lng": 92.4159, "dlat": 0.28, "dlng": 0.35, "pop": 83947, "terrain": "Mountainous"},
            {"code": "AR-ESI", "name": "East Siang (Pasighat)", "lat": 28.0660, "lng": 95.3260, "dlat": 0.28, "dlng": 0.35, "pop": 99214, "terrain": "River Valley"},
            {"code": "AR-DIB", "name": "Dibang Valley (Anini)", "lat": 28.7950, "lng": 95.9040, "dlat": 0.32, "dlng": 0.38, "pop": 8004, "terrain": "Remote Alpine"},
        ],
        "nodes": [
            {"code": "AR-WH-ITN", "name": "Itanagar State Logistics Base", "type": "Warehouse", "lat": 27.0844, "lng": 93.6053, "district": "AR-PAP", "elev": 320, "air_drop": True},
            {"code": "AR-APT-HOL", "name": "Donyi Polo Airport (Hollongi)", "type": "Airport", "lat": 26.9680, "lng": 93.6620, "district": "AR-PAP", "elev": 135, "weather": True, "air_drop": True},
            {"code": "AR-DEP-BOM", "name": "Bomdila Mountain Depot", "type": "Depot", "lat": 27.2645, "lng": 92.4159, "district": "AR-WKM", "elev": 2415},
            {"code": "AR-DEP-PAS", "name": "Pasighat Advance Supply Base", "type": "Airport", "lat": 28.0660, "lng": 95.3260, "district": "AR-ESI", "elev": 155, "air_drop": True},
            {"code": "AR-BRG-SEL", "name": "Sela Pass High-Altitude Corridor", "type": "Bridge", "lat": 27.5030, "lng": 92.1040, "district": "AR-TAW", "elev": 4170, "weather": True},
            {"code": "AR-JNC-SEP", "name": "Seppa Bypass Junction", "type": "Junction", "lat": 27.3620, "lng": 93.0440, "district": "AR-WKM", "elev": 363},
            {"code": "AR-JNC-ROI", "name": "Roing Foothill Junction", "type": "Junction", "lat": 28.1450, "lng": 95.8350, "district": "AR-ESI", "elev": 390},
            {"code": "AR-DST-TAW", "name": "Tawang Forward Post", "type": "RemotePost", "lat": 27.5861, "lng": 91.8594, "district": "AR-TAW", "elev": 3048, "helipad": True, "air_drop": True},
            {"code": "AR-DST-ANI", "name": "Anini Frontier Post", "type": "RemotePost", "lat": 28.7950, "lng": 95.9040, "district": "AR-DIB", "elev": 1968, "helipad": True, "air_drop": True},
            {"code": "AR-DST-ZIR", "name": "Ziro Valley Relief Hub", "type": "RemotePost", "lat": 27.5449, "lng": 93.8196, "district": "AR-PAP", "elev": 1500, "helipad": True},
        ],
        "segments": [
            ("SEG-AR-01", "Itanagar - Ziro NH-13", "AR-WH-ITN", "AR-DST-ZIR", "National Highway", "road", False, 18.0),
            ("SEG-AR-02", "Itanagar - Seppa Highway", "AR-WH-ITN", "AR-JNC-SEP", "State Highway", "road", False, 16.0),
            ("SEG-AR-03", "Seppa - Bomdila Mountain Road", "AR-JNC-SEP", "AR-DEP-BOM", "Border Road", "road", False, 14.0),
            ("SEG-AR-04", "Bomdila - Sela Tunnel/Pass Road", "AR-DEP-BOM", "AR-BRG-SEL", "Border Road", "road", True, 12.0),
            ("SEG-AR-05", "Sela Pass - Tawang Road", "AR-BRG-SEL", "AR-DST-TAW", "Border Road", "road", False, 12.0),
            ("SEG-AR-06", "Ziro - Pasighat Trans-Arunachal NH-13", "AR-DST-ZIR", "AR-DEP-PAS", "National Highway", "road", False, 16.0),
            ("SEG-AR-07", "Pasighat - Roing Bridge Road", "AR-DEP-PAS", "AR-JNC-ROI", "Bridge", "road", True, 18.0),
            ("SEG-AR-08", "Roing - Anini NH-313", "AR-JNC-ROI", "AR-DST-ANI", "Border Road", "road", False, 10.0),
            ("SEG-AR-09", "Hollongi - Pasighat Air Cargo", "AR-APT-HOL", "AR-DEP-PAS", "Air Corridor", "air", False, 35.0),
            ("SEG-AR-10", "Hollongi - Tawang Heli Lift", "AR-APT-HOL", "AR-DST-TAW", "Helicopter Link", "helicopter", False, 4.0),
            ("SEG-AR-11", "Pasighat - Anini Heli Lift", "AR-DEP-PAS", "AR-DST-ANI", "Helicopter Link", "helicopter", False, 4.0),
        ],
    },
    {
        "code": "SK",
        "name": "Sikkim",
        "capital": "Gangtok",
        "center_lat": 27.53,
        "center_lng": 88.51,
        "default_zoom": 9,
        "primary_hazards": ["Earthquake", "Landslide", "Snowfall or Severe Weather", "Road or Bridge Failure", "Heavy Rainfall"],
        "default_scenario_type": "Earthquake",
        "boundary": [
            [88.02, 27.12], [88.08, 27.62], [88.35, 28.05], [88.85, 28.12],
            [88.95, 27.55], [88.85, 27.15], [88.45, 27.06], [88.02, 27.12],
        ],
        "districts": [
            {"code": "SK-GTK", "name": "Gangtok", "lat": 27.3314, "lng": 88.6138, "dlat": 0.14, "dlng": 0.18, "pop": 283583, "terrain": "Steep Mountainous"},
            {"code": "SK-MGN", "name": "Mangan (North Sikkim)", "lat": 27.6800, "lng": 88.5300, "dlat": 0.24, "dlng": 0.28, "pop": 43709, "terrain": "Alpine Glacial"},
            {"code": "SK-NAM", "name": "Namchi (South Sikkim)", "lat": 27.1667, "lng": 88.3639, "dlat": 0.14, "dlng": 0.16, "pop": 146850, "terrain": "Hilly"},
            {"code": "SK-GYL", "name": "Gyalshing (West Sikkim)", "lat": 27.2890, "lng": 88.2530, "dlat": 0.16, "dlng": 0.16, "pop": 136435, "terrain": "Mountainous"},
        ],
        "nodes": [
            {"code": "SK-WH-RNG", "name": "Rangpo Gateway Warehouse", "type": "Warehouse", "lat": 27.1767, "lng": 88.5320, "district": "SK-GTK", "elev": 330},
            {"code": "SK-DEP-GTK", "name": "Gangtok Central Depot", "type": "Depot", "lat": 27.3314, "lng": 88.6138, "district": "SK-GTK", "elev": 1650},
            {"code": "SK-APT-PAK", "name": "Pakyong Helipad & Air Strip", "type": "Airport", "lat": 27.2275, "lng": 88.5892, "district": "SK-GTK", "elev": 1400, "weather": True, "air_drop": True},
            {"code": "SK-DEP-NAM", "name": "Namchi South Supply Hub", "type": "Depot", "lat": 27.1667, "lng": 88.3639, "district": "SK-NAM", "elev": 1315},
            {"code": "SK-BRG-SNT", "name": "Singtam Teesta Bridge", "type": "Bridge", "lat": 27.2340, "lng": 88.4970, "district": "SK-GTK", "elev": 410},
            {"code": "SK-BRG-CHU", "name": "Chungthang Teesta Bridge", "type": "Bridge", "lat": 27.6040, "lng": 88.6450, "district": "SK-MGN", "elev": 1790},
            {"code": "SK-DST-MGN", "name": "Mangan District Post", "type": "RemotePost", "lat": 27.5060, "lng": 88.5230, "district": "SK-MGN", "elev": 1200, "helipad": True},
            {"code": "SK-DST-LCH", "name": "Lachen High-Altitude Post", "type": "RemotePost", "lat": 27.7280, "lng": 88.5540, "district": "SK-MGN", "elev": 2750, "helipad": True, "air_drop": True},
            {"code": "SK-DST-GYL", "name": "Gyalshing Western Post", "type": "RemotePost", "lat": 27.2890, "lng": 88.2530, "district": "SK-GYL", "elev": 1660},
        ],
        "segments": [
            ("SEG-SK-01", "Rangpo - Singtam NH-10", "SK-WH-RNG", "SK-BRG-SNT", "National Highway", "road", False, 16.0),
            ("SEG-SK-02", "Singtam - Gangtok NH-10", "SK-BRG-SNT", "SK-DEP-GTK", "National Highway", "road", True, 16.0),
            ("SEG-SK-03", "Rangpo - Namchi Bypass", "SK-WH-RNG", "SK-DEP-NAM", "State Highway", "road", False, 14.0),
            ("SEG-SK-04", "Singtam - Namchi West Link", "SK-BRG-SNT", "SK-DEP-NAM", "State Highway", "road", False, 14.0),
            ("SEG-SK-05", "Namchi - Gyalshing Hill Road", "SK-DEP-NAM", "SK-DST-GYL", "State Highway", "road", False, 12.0),
            ("SEG-SK-06", "Gangtok - Mangan North Highway", "SK-DEP-GTK", "SK-DST-MGN", "Border Road", "road", False, 12.0),
            ("SEG-SK-07", "Gyalshing - Mangan West Ridge", "SK-DST-GYL", "SK-DST-MGN", "Border Road", "road", False, 10.0),
            ("SEG-SK-08", "Mangan - Chungthang Bridge", "SK-DST-MGN", "SK-BRG-CHU", "Bridge", "road", True, 10.0),
            ("SEG-SK-09", "Chungthang - Lachen Alpine Road", "SK-BRG-CHU", "SK-DST-LCH", "Border Road", "road", False, 8.0),
            ("SEG-SK-10", "Pakyong - Lachen Heli Sortie", "SK-APT-PAK", "SK-DST-LCH", "Helicopter Link", "helicopter", False, 3.5),
            ("SEG-SK-11", "Pakyong - Mangan Heli Link", "SK-APT-PAK", "SK-DST-MGN", "Helicopter Link", "helicopter", False, 3.5),
        ],
    },
    {
        "code": "ML",
        "name": "Meghalaya",
        "capital": "Shillong",
        "center_lat": 25.55,
        "center_lng": 91.30,
        "default_zoom": 8,
        "primary_hazards": ["Heavy Rainfall", "Landslide", "Flood", "Road or Bridge Failure"],
        "default_scenario_type": "Heavy Rainfall",
        "boundary": [
            [89.85, 25.75], [90.85, 25.95], [91.95, 26.05], [92.65, 25.65],
            [92.45, 25.12], [91.55, 25.18], [90.65, 25.18], [89.85, 25.45], [89.85, 25.75],
        ],
        "districts": [
            {"code": "ML-EKH", "name": "East Khasi Hills (Shillong)", "lat": 25.5788, "lng": 91.8933, "dlat": 0.22, "dlng": 0.28, "pop": 825922, "terrain": "Plateau & Escarpment"},
            {"code": "ML-WGH", "name": "West Garo Hills (Tura)", "lat": 25.5142, "lng": 90.2032, "dlat": 0.24, "dlng": 0.30, "pop": 643291, "terrain": "Hills & Plains"},
            {"code": "ML-JNT", "name": "Jaintia Hills (Jowai)", "lat": 25.4494, "lng": 92.2030, "dlat": 0.22, "dlng": 0.28, "pop": 395124, "terrain": "Karst Plateau"},
            {"code": "ML-SGH", "name": "South Garo Hills (Baghmara)", "lat": 25.1970, "lng": 90.6350, "dlat": 0.20, "dlng": 0.26, "pop": 142334, "terrain": "Steep Gorge"},
        ],
        "nodes": [
            {"code": "ML-WH-SHL", "name": "Shillong Plateau Warehouse", "type": "Warehouse", "lat": 25.5788, "lng": 91.8933, "district": "ML-EKH", "elev": 1496},
            {"code": "ML-APT-UMR", "name": "Umroi Airport", "type": "Airport", "lat": 25.7036, "lng": 91.9787, "district": "ML-EKH", "elev": 887, "weather": True, "air_drop": True},
            {"code": "ML-DEP-TUR", "name": "Tura Garo Hills Depot", "type": "Depot", "lat": 25.5142, "lng": 90.2032, "district": "ML-WGH", "elev": 349},
            {"code": "ML-DEP-JOW", "name": "Jowai Eastern Depot", "type": "Depot", "lat": 25.4494, "lng": 92.2030, "district": "ML-JNT", "elev": 1365},
            {"code": "ML-JNC-NNG", "name": "Nongstoin Ridge Junction", "type": "Junction", "lat": 25.5170, "lng": 91.2670, "district": "ML-EKH", "elev": 1409},
            {"code": "ML-BRG-SON", "name": "Sonapur Tunnel & Bridge Sector", "type": "Bridge", "lat": 25.1120, "lng": 92.3650, "district": "ML-JNT", "elev": 290},
            {"code": "ML-DST-CHJ", "name": "Sohra (Cherrapunji) Post", "type": "RemotePost", "lat": 25.2702, "lng": 91.7323, "district": "ML-EKH", "elev": 1484, "helipad": True},
            {"code": "ML-DST-BAG", "name": "Baghmara Border Post", "type": "RemotePost", "lat": 25.1970, "lng": 90.6350, "district": "ML-SGH", "elev": 85, "helipad": True},
            {"code": "ML-DST-DAW", "name": "Dawki River Gorge Post", "type": "RemotePost", "lat": 25.1840, "lng": 92.0190, "district": "ML-JNT", "elev": 110},
        ],
        "segments": [
            ("SEG-ML-01", "Umroi - Shillong NH-6", "ML-APT-UMR", "ML-WH-SHL", "National Highway", "road", False, 24.0),
            ("SEG-ML-02", "Shillong - Jowai NH-6", "ML-WH-SHL", "ML-DEP-JOW", "National Highway", "road", False, 22.0),
            ("SEG-ML-03", "Jowai - Sonapur Landslide Zone", "ML-DEP-JOW", "ML-BRG-SON", "Bridge", "road", True, 16.0),
            ("SEG-ML-04", "Shillong - Dawki Escarpment Road", "ML-WH-SHL", "ML-DST-DAW", "National Highway", "road", False, 15.0),
            ("SEG-ML-05", "Jowai - Dawki Southern Link", "ML-DEP-JOW", "ML-DST-DAW", "State Highway", "road", False, 14.0),
            ("SEG-ML-06", "Shillong - Sohra Ridge Road", "ML-WH-SHL", "ML-DST-CHJ", "State Highway", "road", False, 14.0),
            ("SEG-ML-07", "Shillong - Nongstoin NH-106", "ML-WH-SHL", "ML-JNC-NNG", "National Highway", "road", False, 18.0),
            ("SEG-ML-08", "Nongstoin - Tura Highway", "ML-JNC-NNG", "ML-DEP-TUR", "State Highway", "road", False, 16.0),
            ("SEG-ML-09", "Tura - Baghmara NH-217", "ML-DEP-TUR", "ML-DST-BAG", "National Highway", "road", False, 15.0),
            ("SEG-ML-10", "Nongstoin - Baghmara Bypass", "ML-JNC-NNG", "ML-DST-BAG", "Border Road", "road", False, 12.0),
            ("SEG-ML-11", "Umroi - Baghmara Heli Link", "ML-APT-UMR", "ML-DST-BAG", "Helicopter Link", "helicopter", False, 4.0),
        ],
    },
    {
        "code": "NL",
        "name": "Nagaland",
        "capital": "Kohima",
        "center_lat": 26.15,
        "center_lng": 94.55,
        "default_zoom": 8,
        "primary_hazards": ["Landslide", "Heavy Rainfall", "Road or Bridge Failure", "Earthquake"],
        "default_scenario_type": "Landslide",
        "boundary": [
            [93.35, 25.85], [93.95, 26.55], [94.85, 27.05], [95.25, 26.75],
            [95.15, 25.95], [94.65, 25.35], [93.75, 25.45], [93.35, 25.85],
        ],
        "districts": [
            {"code": "NL-DIM", "name": "Dimapur", "lat": 25.9091, "lng": 93.7266, "dlat": 0.18, "dlng": 0.22, "pop": 378811, "terrain": "Foothill Plains"},
            {"code": "NL-KOH", "name": "Kohima", "lat": 25.6751, "lng": 94.1086, "dlat": 0.20, "dlng": 0.22, "pop": 267988, "terrain": "Mountain Ridge"},
            {"code": "NL-MOK", "name": "Mokokchung", "lat": 26.3220, "lng": 94.5130, "dlat": 0.20, "dlng": 0.24, "pop": 194622, "terrain": "Hilly"},
            {"code": "NL-TUE", "name": "Tuensang & Noklak", "lat": 26.2670, "lng": 94.8240, "dlat": 0.22, "dlng": 0.24, "pop": 196596, "terrain": "Remote Frontier Hills"},
        ],
        "nodes": [
            {"code": "NL-WH-DIM", "name": "Dimapur Rail & Air Logistics Hub", "type": "Warehouse", "lat": 25.9091, "lng": 93.7266, "district": "NL-DIM", "elev": 145, "air_drop": True},
            {"code": "NL-APT-DIM", "name": "Dimapur Airport", "type": "Airport", "lat": 25.8839, "lng": 93.7711, "district": "NL-DIM", "elev": 148, "weather": True, "air_drop": True},
            {"code": "NL-DEP-KOH", "name": "Kohima Highland Depot", "type": "Depot", "lat": 25.6751, "lng": 94.1086, "district": "NL-KOH", "elev": 1444},
            {"code": "NL-DEP-MOK", "name": "Mokokchung Northern Depot", "type": "Depot", "lat": 26.3220, "lng": 94.5130, "district": "NL-MOK", "elev": 1325},
            {"code": "NL-JNC-WOK", "name": "Wokha Ridge Junction", "type": "Junction", "lat": 26.0980, "lng": 94.2590, "district": "NL-KOH", "elev": 1313},
            {"code": "NL-BRG-CHU", "name": "Chumukedima Pagla Pahar Bridge", "type": "Bridge", "lat": 25.7920, "lng": 93.8350, "district": "NL-DIM", "elev": 320},
            {"code": "NL-DST-TUE", "name": "Tuensang Eastern Post", "type": "RemotePost", "lat": 26.2670, "lng": 94.8240, "district": "NL-TUE", "elev": 1371, "helipad": True},
            {"code": "NL-DST-MON", "name": "Mon Frontier Post", "type": "RemotePost", "lat": 26.7250, "lng": 95.0320, "district": "NL-MOK", "elev": 655, "helipad": True},
        ],
        "segments": [
            ("SEG-NL-01", "Dimapur - Chumukedima NH-29", "NL-WH-DIM", "NL-BRG-CHU", "National Highway", "road", False, 24.0),
            ("SEG-NL-02", "Pagla Pahar - Kohima NH-29", "NL-BRG-CHU", "NL-DEP-KOH", "Bridge", "road", True, 18.0),
            ("SEG-NL-03", "Dimapur - Wokha Foothill Bypass", "NL-WH-DIM", "NL-JNC-WOK", "State Highway", "road", False, 15.0),
            ("SEG-NL-04", "Kohima - Wokha NH-2", "NL-DEP-KOH", "NL-JNC-WOK", "National Highway", "road", False, 16.0),
            ("SEG-NL-05", "Wokha - Mokokchung NH-2", "NL-JNC-WOK", "NL-DEP-MOK", "National Highway", "road", False, 15.0),
            ("SEG-NL-06", "Mokokchung - Tuensang NH-202", "NL-DEP-MOK", "NL-DST-TUE", "National Highway", "road", False, 12.0),
            ("SEG-NL-07", "Kohima - Zunheboto - Tuensang", "NL-DEP-KOH", "NL-DST-TUE", "Border Road", "road", False, 12.0),
            ("SEG-NL-08", "Mokokchung - Mon Frontier Road", "NL-DEP-MOK", "NL-DST-MON", "Border Road", "road", False, 12.0),
            ("SEG-NL-09", "Dimapur - Tuensang Heli Link", "NL-APT-DIM", "NL-DST-TUE", "Helicopter Link", "helicopter", False, 4.0),
            ("SEG-NL-10", "Dimapur - Mon Heli Link", "NL-APT-DIM", "NL-DST-MON", "Helicopter Link", "helicopter", False, 4.0),
        ],
    },
    {
        "code": "MN",
        "name": "Manipur",
        "capital": "Imphal",
        "center_lat": 24.66,
        "center_lng": 93.90,
        "default_zoom": 8,
        "primary_hazards": ["Flood", "Landslide", "Heavy Rainfall", "Road or Bridge Failure"],
        "default_scenario_type": "Landslide",
        "boundary": [
            [93.05, 24.85], [93.55, 25.45], [94.45, 25.55], [94.75, 24.75],
            [94.35, 23.85], [93.55, 23.95], [93.05, 24.45], [93.05, 24.85],
        ],
        "districts": [
            {"code": "MN-IMP", "name": "Imphal Valley", "lat": 24.8170, "lng": 93.9368, "dlat": 0.22, "dlng": 0.24, "pop": 974000, "terrain": "Alluvial Valley"},
            {"code": "MN-JIR", "name": "Tamenglong & Jiribam", "lat": 24.8050, "lng": 93.3500, "dlat": 0.24, "dlng": 0.26, "pop": 140651, "terrain": "Steep Hills"},
            {"code": "MN-UKH", "name": "Ukhrul", "lat": 25.1150, "lng": 94.3620, "dlat": 0.22, "dlng": 0.24, "pop": 183998, "terrain": "Highland"},
            {"code": "MN-CCP", "name": "Churachandpur", "lat": 24.3330, "lng": 93.6790, "dlat": 0.24, "dlng": 0.24, "pop": 274143, "terrain": "Hilly Valley"},
        ],
        "nodes": [
            {"code": "MN-WH-IMP", "name": "Imphal Central Logistics Depot", "type": "Warehouse", "lat": 24.8170, "lng": 93.9368, "district": "MN-IMP", "elev": 786, "air_drop": True},
            {"code": "MN-APT-IMP", "name": "Bir Tikendrajit Airport", "type": "Airport", "lat": 24.7600, "lng": 93.8967, "district": "MN-IMP", "elev": 774, "weather": True, "air_drop": True},
            {"code": "MN-DEP-JIR", "name": "Jiribam Railhead Gateway", "type": "Railhead", "lat": 24.8020, "lng": 93.1220, "district": "MN-JIR", "elev": 39},
            {"code": "MN-DEP-CCP", "name": "Churachandpur South Depot", "type": "Depot", "lat": 24.3330, "lng": 93.6790, "district": "MN-CCP", "elev": 914},
            {"code": "MN-BRG-BAR", "name": "Barak River Bridge NH-37", "type": "Bridge", "lat": 24.7910, "lng": 93.3100, "district": "MN-JIR", "elev": 180},
            {"code": "MN-JNC-NON", "name": "Noney Hill Junction", "type": "Junction", "lat": 24.8490, "lng": 93.6190, "district": "MN-JIR", "elev": 520},
            {"code": "MN-DST-UKH", "name": "Ukhrul Eastern Post", "type": "RemotePost", "lat": 25.1150, "lng": 94.3620, "district": "MN-UKH", "elev": 1662, "helipad": True},
            {"code": "MN-DST-MOR", "name": "Moreh Frontier Post", "type": "RemotePost", "lat": 24.2520, "lng": 94.3010, "district": "MN-CCP", "elev": 220, "helipad": True},
            {"code": "MN-DST-TML", "name": "Tamenglong Ridge Post", "type": "RemotePost", "lat": 24.9880, "lng": 93.5010, "district": "MN-JIR", "elev": 1290, "helipad": True},
        ],
        "segments": [
            ("SEG-MN-01", "Jiribam - Barak Bridge NH-37", "MN-DEP-JIR", "MN-BRG-BAR", "National Highway", "road", False, 20.0),
            ("SEG-MN-02", "Barak Bridge - Noney NH-37", "MN-BRG-BAR", "MN-JNC-NON", "Bridge", "road", True, 18.0),
            ("SEG-MN-03", "Noney - Imphal NH-37", "MN-JNC-NON", "MN-WH-IMP", "National Highway", "road", False, 22.0),
            ("SEG-MN-04", "Noney - Tamenglong Hill Link", "MN-JNC-NON", "MN-DST-TML", "Border Road", "road", False, 12.0),
            ("SEG-MN-05", "Imphal - Tamenglong Ridge Road", "MN-WH-IMP", "MN-DST-TML", "State Highway", "road", False, 14.0),
            ("SEG-MN-06", "Imphal - Ukhrul NH-202", "MN-WH-IMP", "MN-DST-UKH", "National Highway", "road", False, 16.0),
            ("SEG-MN-07", "Imphal - Churachandpur NH-2", "MN-WH-IMP", "MN-DEP-CCP", "National Highway", "road", False, 22.0),
            ("SEG-MN-08", "Imphal - Moreh NH-102", "MN-WH-IMP", "MN-DST-MOR", "National Highway", "road", False, 18.0),
            ("SEG-MN-09", "Churachandpur - Moreh Southern Link", "MN-DEP-CCP", "MN-DST-MOR", "Border Road", "road", False, 12.0),
            ("SEG-MN-10", "Imphal - Tamenglong Heli Lift", "MN-APT-IMP", "MN-DST-TML", "Helicopter Link", "helicopter", False, 4.0),
            ("SEG-MN-11", "Imphal - Ukhrul Heli Lift", "MN-APT-IMP", "MN-DST-UKH", "Helicopter Link", "helicopter", False, 4.0),
        ],
    },
    {
        "code": "MZ",
        "name": "Mizoram",
        "capital": "Aizawl",
        "center_lat": 23.25,
        "center_lng": 92.85,
        "default_zoom": 8,
        "primary_hazards": ["Landslide", "Heavy Rainfall", "Cyclone", "Road or Bridge Failure"],
        "default_scenario_type": "Landslide",
        "boundary": [
            [92.25, 23.95], [92.85, 24.45], [93.35, 23.85], [93.42, 22.75],
            [93.15, 21.95], [92.65, 22.05], [92.25, 22.95], [92.25, 23.95],
        ],
        "districts": [
            {"code": "MZ-AIZ", "name": "Aizawl", "lat": 23.7271, "lng": 92.7176, "dlat": 0.24, "dlng": 0.24, "pop": 400309, "terrain": "Steep Ridges"},
            {"code": "MZ-LNG", "name": "Lunglei", "lat": 22.8850, "lng": 92.7350, "dlat": 0.24, "dlng": 0.26, "pop": 161428, "terrain": "Hilly"},
            {"code": "MZ-CHM", "name": "Champhai", "lat": 23.4560, "lng": 93.3290, "dlat": 0.22, "dlng": 0.24, "pop": 125745, "terrain": "Border Highlands"},
            {"code": "MZ-SAI", "name": "Siaha & Lawngtlai", "lat": 22.4900, "lng": 92.9800, "dlat": 0.26, "dlng": 0.28, "pop": 174473, "terrain": "River Gorge"},
        ],
        "nodes": [
            {"code": "MZ-WH-AIZ", "name": "Aizawl Ridge Warehouse", "type": "Warehouse", "lat": 23.7271, "lng": 92.7176, "district": "MZ-AIZ", "elev": 1132},
            {"code": "MZ-APT-LNG", "name": "Lengpui Airport", "type": "Airport", "lat": 23.8406, "lng": 92.6197, "district": "MZ-AIZ", "elev": 405, "weather": True, "air_drop": True},
            {"code": "MZ-DEP-LUN", "name": "Lunglei Southern Depot", "type": "Depot", "lat": 22.8850, "lng": 92.7350, "district": "MZ-LNG", "elev": 722},
            {"code": "MZ-JNC-SRC", "name": "Serchhip Mid-Ridge Junction", "type": "Junction", "lat": 23.3100, "lng": 92.8510, "district": "MZ-AIZ", "elev": 888},
            {"code": "MZ-BRG-TLW", "name": "Tlawng River Bridge", "type": "Bridge", "lat": 23.7800, "lng": 92.6520, "district": "MZ-AIZ", "elev": 210},
            {"code": "MZ-DST-CHM", "name": "Champhai Frontier Post", "type": "RemotePost", "lat": 23.4560, "lng": 93.3290, "district": "MZ-CHM", "elev": 1678, "helipad": True},
            {"code": "MZ-DST-SAI", "name": "Siaha Kaladan Post", "type": "RemotePost", "lat": 22.4900, "lng": 92.9800, "district": "MZ-SAI", "elev": 729, "helipad": True, "water": True},
            {"code": "MZ-DST-LAW", "name": "Lawngtlai Valley Post", "type": "RemotePost", "lat": 22.5280, "lng": 92.8930, "district": "MZ-SAI", "elev": 450},
        ],
        "segments": [
            ("SEG-MZ-01", "Lengpui - Tlawng Bridge Approach", "MZ-APT-LNG", "MZ-BRG-TLW", "State Highway", "road", False, 18.0),
            ("SEG-MZ-02", "Tlawng Bridge - Aizawl", "MZ-BRG-TLW", "MZ-WH-AIZ", "Bridge", "road", True, 18.0),
            ("SEG-MZ-03", "Aizawl - Serchhip NH-54", "MZ-WH-AIZ", "MZ-JNC-SRC", "National Highway", "road", False, 16.0),
            ("SEG-MZ-04", "Serchhip - Lunglei NH-54", "MZ-JNC-SRC", "MZ-DEP-LUN", "National Highway", "road", False, 16.0),
            ("SEG-MZ-05", "Aizawl - Champhai NH-6", "MZ-WH-AIZ", "MZ-DST-CHM", "National Highway", "road", False, 14.0),
            ("SEG-MZ-06", "Serchhip - Champhai East Link", "MZ-JNC-SRC", "MZ-DST-CHM", "Border Road", "road", False, 12.0),
            ("SEG-MZ-07", "Lunglei - Lawngtlai NH-54", "MZ-DEP-LUN", "MZ-DST-LAW", "National Highway", "road", False, 14.0),
            ("SEG-MZ-08", "Lawngtlai - Siaha Link", "MZ-DST-LAW", "MZ-DST-SAI", "Border Road", "road", False, 14.0),
            ("SEG-MZ-09", "Lengpui - Siaha Heli Sortie", "MZ-APT-LNG", "MZ-DST-SAI", "Helicopter Link", "helicopter", False, 4.0),
            ("SEG-MZ-10", "Lengpui - Champhai Heli Link", "MZ-APT-LNG", "MZ-DST-CHM", "Helicopter Link", "helicopter", False, 4.0),
        ],
    },
    {
        "code": "TR",
        "name": "Tripura",
        "capital": "Agartala",
        "center_lat": 23.82,
        "center_lng": 91.78,
        "default_zoom": 8,
        "primary_hazards": ["Flood", "Cyclone", "Heavy Rainfall", "Road or Bridge Failure"],
        "default_scenario_type": "Flood",
        "boundary": [
            [91.15, 23.95], [91.95, 24.48], [92.35, 24.35], [92.25, 23.45],
            [91.75, 22.95], [91.35, 23.25], [91.15, 23.95],
        ],
        "districts": [
            {"code": "TR-WTR", "name": "West Tripura (Agartala)", "lat": 23.8315, "lng": 91.2868, "dlat": 0.18, "dlng": 0.18, "pop": 918200, "terrain": "Alluvial Plains"},
            {"code": "TR-GOM", "name": "Gomati (Udaipur)", "lat": 23.5340, "lng": 91.4880, "dlat": 0.18, "dlng": 0.20, "pop": 441538, "terrain": "River Basin"},
            {"code": "TR-DHL", "name": "Dhalai (Ambassa)", "lat": 23.9240, "lng": 91.8550, "dlat": 0.22, "dlng": 0.20, "pop": 378230, "terrain": "Valley & Hills"},
            {"code": "TR-NTR", "name": "North Tripura (Dharmanagar)", "lat": 24.3660, "lng": 92.1670, "dlat": 0.20, "dlng": 0.20, "pop": 417441, "terrain": "Foothills"},
        ],
        "nodes": [
            {"code": "TR-WH-AGT", "name": "Agartala State Warehouse", "type": "Warehouse", "lat": 23.8315, "lng": 91.2868, "district": "TR-WTR", "elev": 16, "air_drop": True},
            {"code": "TR-APT-AGT", "name": "MBB Airport Agartala", "type": "Airport", "lat": 23.8870, "lng": 91.2404, "district": "TR-WTR", "elev": 14, "weather": True, "air_drop": True},
            {"code": "TR-DEP-DHR", "name": "Dharmanagar Railhead Depot", "type": "Railhead", "lat": 24.3660, "lng": 92.1670, "district": "TR-NTR", "elev": 26},
            {"code": "TR-DEP-UDA", "name": "Udaipur Gomati Depot", "type": "Depot", "lat": 23.5340, "lng": 91.4880, "district": "TR-GOM", "elev": 22},
            {"code": "TR-BRG-GOM", "name": "Gomati River Flood Bridge", "type": "Bridge", "lat": 23.5620, "lng": 91.4720, "district": "TR-GOM", "elev": 18},
            {"code": "TR-JNC-AMB", "name": "Ambassa Central Junction", "type": "Junction", "lat": 23.9240, "lng": 91.8550, "district": "TR-DHL", "elev": 84},
            {"code": "TR-DST-SAB", "name": "Sabroom Border Relief Post", "type": "RemotePost", "lat": 23.0050, "lng": 91.7120, "district": "TR-GOM", "elev": 24, "helipad": True},
            {"code": "TR-DST-KAN", "name": "Kanchanpur Hill Post", "type": "RemotePost", "lat": 24.0540, "lng": 92.2010, "district": "TR-NTR", "elev": 140, "helipad": True},
        ],
        "segments": [
            ("SEG-TR-01", "Agartala - Ambassa NH-8", "TR-WH-AGT", "TR-JNC-AMB", "National Highway", "road", False, 25.0),
            ("SEG-TR-02", "Ambassa - Dharmanagar NH-8", "TR-JNC-AMB", "TR-DEP-DHR", "National Highway", "road", False, 25.0),
            ("SEG-TR-03", "Agartala - Gomati Bridge NH-8", "TR-WH-AGT", "TR-BRG-GOM", "National Highway", "road", False, 22.0),
            ("SEG-TR-04", "Gomati Bridge - Udaipur", "TR-BRG-GOM", "TR-DEP-UDA", "Bridge", "road", True, 20.0),
            ("SEG-TR-05", "Ambassa - Udaipur Bypass Road", "TR-JNC-AMB", "TR-DEP-UDA", "State Highway", "road", False, 18.0),
            ("SEG-TR-06", "Udaipur - Sabroom NH-8", "TR-DEP-UDA", "TR-DST-SAB", "National Highway", "road", False, 20.0),
            ("SEG-TR-07", "Dharmanagar - Kanchanpur Road", "TR-DEP-DHR", "TR-DST-KAN", "State Highway", "road", False, 16.0),
            ("SEG-TR-08", "Ambassa - Kanchanpur East Link", "TR-JNC-AMB", "TR-DST-KAN", "Border Road", "road", False, 14.0),
            ("SEG-TR-09", "Agartala - Dharmanagar Rail", "TR-WH-AGT", "TR-DEP-DHR", "Railway", "rail", False, 120.0),
            ("SEG-TR-10", "Agartala - Udaipur - Sabroom Rail", "TR-WH-AGT", "TR-DST-SAB", "Railway", "rail", False, 100.0),
            ("SEG-TR-11", "Agartala - Kanchanpur Heli Link", "TR-APT-AGT", "TR-DST-KAN", "Helicopter Link", "helicopter", False, 4.0),
        ],
    },
]


DISASTER_CATALOG = [
    {
        "code": "Flood",
        "name": "Flood",
        "applicable_states": ["AS", "TR", "MN", "ML"],
        "default_radius_km": 32.0,
        "overlay_color": "#0EA5E9",
        "description": "Riverine / flash flood inundating low-lying slices, embankments, and bridge approaches.",
    },
    {
        "code": "Landslide",
        "name": "Landslide",
        "applicable_states": ["AR", "SK", "ML", "NL", "MN", "MZ", "AS"],
        "default_radius_km": 22.0,
        "overlay_color": "#F97316",
        "description": "Slope failure severing hill highways, border roads, and mountain passes.",
    },
    {
        "code": "Earthquake",
        "name": "Earthquake",
        "applicable_states": ["SK", "AR", "AS", "NL", "MN", "ML", "MZ", "TR"],
        "default_radius_km": 38.0,
        "overlay_color": "#EF4444",
        "description": "Seismic Zone-V tremor impacting bridges, hill roads, and warehouse structures.",
    },
    {
        "code": "Heavy Rainfall",
        "name": "Heavy Rainfall",
        "applicable_states": ["ML", "AS", "AR", "SK", "TR", "MZ", "MN", "NL"],
        "default_radius_km": 30.0,
        "overlay_color": "#38BDF8",
        "description": "Extreme precipitation reducing visibility for air/heli lifts and causing localized washouts.",
    },
    {
        "code": "Cyclone",
        "name": "Cyclone",
        "applicable_states": ["TR", "MZ", "AS", "ML"],
        "default_radius_km": 42.0,
        "overlay_color": "#8B5CF6",
        "description": "Severe cyclonic storm disrupting southern valley roads, power, and air operations.",
    },
    {
        "code": "Road or Bridge Failure",
        "name": "Road or Bridge Failure",
        "applicable_states": ["AS", "AR", "SK", "ML", "NL", "MN", "MZ", "TR"],
        "default_radius_km": 14.0,
        "overlay_color": "#EAB308",
        "description": "Localized structural failure on a critical bridge or highway bottleneck.",
    },
    {
        "code": "Snowfall or Severe Weather",
        "name": "Snowfall or Severe Weather",
        "applicable_states": ["AR", "SK"],
        "default_radius_km": 25.0,
        "overlay_color": "#93C5FD",
        "description": "High-altitude snowfall blocking mountain passes (Sela, Lachen) and restricting helicopter sorties.",
    },
    {
        "code": "Riot / Civil Unrest",
        "name": "Riot / Civil Unrest",
        "applicable_states": ["AS", "MN", "NL", "ML", "TR", "AR", "MZ", "SK"],
        "default_radius_km": 22.0,
        "overlay_color": "#F59E0B",
        "description": "Localized highway bandh, civil unrest, or security cordon halting surface convoys and requiring air/alternate routing.",
    },
    {
        "code": "Custom Disaster Zone",
        "name": "Custom Disaster Zone",
        "applicable_states": ["AS", "AR", "SK", "ML", "NL", "MN", "MZ", "TR"],
        "default_radius_km": 25.0,
        "overlay_color": "#F43F5E",
        "description": "Operator-drawn custom hazard polygon for scenario stress-testing.",
    },
]


GOODS_CATALOG = [
    ("MED-KIT-01", "Emergency Trauma & Medical Kit", "Medicine", "CRITICAL", "units", 4.5, 0.03),
    ("LIFE-SUP-02", "Portable Life-Saving Oxygen & First Aid", "Emergency Supplies", "CRITICAL", "units", 8.0, 0.05),
    ("FOOD-PKT-03", "Daily Ready-to-Eat Ration Packs", "Food", "REGULAR", "units", 2.0, 0.015),
    ("HYG-KIT-04", "Sanitation & Hygiene Kits", "Other Essentials", "REGULAR", "units", 1.5, 0.01),
    ("GRAIN-BLK-05", "Bulk Food Grains (50kg Sacks)", "Food", "BULK", "units", 50.0, 0.08),
    ("WATER-BLK-06", "Potable Drinking Water Drums", "Water", "BULK", "units", 40.0, 0.06),
    ("FUEL-BLK-07", "Diesel & Generator Fuel Barrels", "Fuel", "BULK", "units", 180.0, 0.22),
    ("EQUIP-BLK-08", "Shelter Tents & Dewatering Pumps", "Equipment", "BULK", "units", 65.0, 0.15),
]


def seed_database(db: Session) -> None:
    if db.query(State).count() > 0:
        return

    # 1. Data Sources (transparency records)
    sources = [
        DataSource(
            code="OSM-NE-SYNTH",
            name="OpenStreetMap-Aligned Synthetic Topology (NE India)",
            data_type="transport",
            classification="synthetic",
            is_real=False,
            confidence=0.82,
            description="Simplified road, bridge, rail, and waterway graph modeled on major NE India corridors for operational simulation.",
            license_info="ODbL reference topology / Synthetic sample network",
        ),
        DataSource(
            code="BOUNDARY-NE-EST",
            name="Generalized NE State & District Boundaries",
            data_type="boundary",
            classification="estimated",
            is_real=False,
            confidence=0.78,
            description="Generalized geographic polygons representing the 8 North-Eastern states and representative districts. Upload official Survey of India / GeoJSON boundaries in Settings for precision.",
            license_info="Synthetic / Generalized",
        ),
        DataSource(
            code="DEPOT-INV-SYNTH",
            name="Synthetic Logistics Depot & Inventory Dataset",
            data_type="warehouse",
            classification="synthetic",
            is_real=False,
            confidence=0.75,
            description="Sample warehouses, regional depots, remote forward posts, and stock levels created for demonstration.",
            license_info="Synthetic Demonstration Data",
        ),
        DataSource(
            code="DISASTER-SIM-MODE",
            name="Synthetic Disaster Simulation Layer (Non-Live)",
            data_type="disaster",
            classification="synthetic",
            is_real=False,
            confidence=0.90,
            description="Operator-triggered simulated hazard zones. Not connected to live IMD, CWC, GSI, or NRSC feeds.",
            license_info="Simulation Only",
        ),
    ]
    db.add_all(sources)

    # 2. Supply Channels
    channels = [
        SupplyChannel(code="CRITICAL", name="Critical Channel", description="Emergency medicines, first-aid, life-saving equipment.", priority_weight=3.0),
        SupplyChannel(code="REGULAR", name="Regular Channel", description="Daily food packets, hygiene products, routine medicines.", priority_weight=2.0),
        SupplyChannel(code="BULK", name="Bulk Channel", description="Food grains, drinking water, fuel, heavy equipment.", priority_weight=1.0),
    ]
    db.add_all(channels)

    # 3. Disasters
    for d in DISASTER_CATALOG:
        db.add(Disaster(**d))

    # 4. Goods
    goods_objs: Dict[str, Goods] = {}
    for sku, name, cat, chan, unit, wt, vol in GOODS_CATALOG:
        g = Goods(sku=sku, name=name, category=cat, default_channel=chan, unit=unit, unit_weight_kg=wt, unit_volume_m3=vol)
        db.add(g)
        goods_objs[sku] = g
    db.flush()

    # 5. States, Districts, Nodes, Segments, Depots, Destinations, Inventory, Demand, Initial Shipments
    from app.services.geographical_slicing_service import generate_slices_for_state
    from app.services.boundary_loader import load_real_boundaries

    real_bounds = load_real_boundaries().get("states", {})

    for st_def in STATE_DEFINITIONS:
        boundary_geo = real_bounds.get(st_def["code"]) or {"type": "Polygon", "coordinates": [st_def["boundary"]]}
        area_km2 = polygon_area_sq_km(boundary_geo["coordinates"][0])
        state = State(
            code=st_def["code"],
            name=st_def["name"],
            capital=st_def["capital"],
            center_lat=st_def["center_lat"],
            center_lng=st_def["center_lng"],
            default_zoom=st_def["default_zoom"],
            area_sq_km=area_km2,
            primary_hazards=st_def["primary_hazards"],
            default_scenario_type=st_def["default_scenario_type"],
            boundary_geojson=boundary_geo,
            operational_status="Normal",
            data_source_code="GEOBOUNDARIES-ADM1" if st_def["code"] in real_bounds else "BOUNDARY-NE-EST",
        )
        db.add(state)
        db.flush()

        # Districts
        district_map: Dict[str, District] = {}
        for d_def in st_def["districts"]:
            d_poly = _make_district_poly(d_def["lat"], d_def["lng"], d_def["dlat"], d_def["dlng"])
            d_area = polygon_area_sq_km(d_poly["coordinates"][0])
            dist = District(
                code=d_def["code"],
                state_id=state.id,
                name=d_def["name"],
                center_lat=d_def["lat"],
                center_lng=d_def["lng"],
                area_sq_km=d_area,
                population=d_def["pop"],
                terrain_type=d_def["terrain"],
                boundary_geojson=d_poly,
                data_source_code="BOUNDARY-NE-EST",
            )
            db.add(dist)
            db.flush()
            district_map[d_def["code"]] = dist

        # Transport Nodes + Warehouses / Depots / Destinations
        node_map: Dict[str, TransportNode] = {}
        depot_objs: List[Depot] = []
        dest_objs: List[Destination] = []

        for n_def in st_def["nodes"]:
            dist_obj = district_map.get(n_def["district"])
            node = TransportNode(
                node_code=n_def["code"],
                state_id=state.id,
                district_id=dist_obj.id if dist_obj else None,
                name=n_def["name"],
                node_type=n_def["type"],
                lat=n_def["lat"],
                lng=n_def["lng"],
                elevation_m=float(n_def.get("elev", 100)),
                weather_sensitive=bool(n_def.get("weather", False)),
                air_drop_approved=bool(n_def.get("air_drop", False)),
            )
            db.add(node)
            db.flush()
            node_map[n_def["code"]] = node

            if n_def["type"] == "Warehouse":
                wh = Warehouse(
                    warehouse_code=n_def["code"],
                    state_id=state.id,
                    name=n_def["name"],
                    lat=n_def["lat"],
                    lng=n_def["lng"],
                    capacity_units=12000.0,
                )
                db.add(wh)
                db.flush()
                dep = Depot(
                    depot_id=n_def["code"],
                    state_id=state.id,
                    district_id=dist_obj.id if dist_obj else None,
                    warehouse_id=wh.id,
                    node_id=node.id,
                    name=n_def["name"],
                    facility_type="Regional Warehouse",
                    lat=n_def["lat"],
                    lng=n_def["lng"],
                    storage_capacity=12000.0,
                    current_stock=6400.0,
                    reserved_stock=650.0,
                    available_stock=5750.0,
                    goods_categories=["Food", "Water", "Medicine", "Fuel", "Equipment", "Emergency Supplies"],
                    operational_status="Operational",
                    base_status="Operational",
                )
                db.add(dep)
                db.flush()
                depot_objs.append(dep)
            elif n_def["type"] in ("Depot", "Railhead", "Airport"):
                ftype = {
                    "Depot": "Local Depot",
                    "Railhead": "Railhead",
                    "Airport": "Airport",
                }[n_def["type"]]
                cap = 6000.0 if n_def["type"] == "Depot" else 4200.0
                cur = 3200.0 if n_def["type"] == "Depot" else 2100.0
                res = 350.0 if n_def["type"] == "Depot" else 250.0
                dep = Depot(
                    depot_id=n_def["code"],
                    state_id=state.id,
                    district_id=dist_obj.id if dist_obj else None,
                    node_id=node.id,
                    name=n_def["name"],
                    facility_type=ftype,
                    lat=n_def["lat"],
                    lng=n_def["lng"],
                    storage_capacity=cap,
                    current_stock=cur,
                    reserved_stock=res,
                    available_stock=cur - res,
                    goods_categories=["Food", "Water", "Medicine", "Fuel", "Emergency Supplies"],
                    operational_status="Operational",
                    base_status="Operational",
                )
                db.add(dep)
                db.flush()
                depot_objs.append(dep)
            elif n_def["type"] == "RemotePost":
                dest = Destination(
                    destination_id=n_def["code"],
                    state_id=state.id,
                    district_id=dist_obj.id if dist_obj else None,
                    node_id=node.id,
                    name=n_def["name"],
                    destination_type="Remote Post",
                    lat=n_def["lat"],
                    lng=n_def["lng"],
                    population_served=3200 if st_def["code"] == "AS" else 1800,
                    priority_tier="Critical" if n_def.get("helipad") else "High",
                    helipad_available=bool(n_def.get("helipad", False)),
                    waterway_access=bool(n_def.get("water", False)),
                    air_drop_approved=bool(n_def.get("air_drop", False)),
                    connectivity_status="Connected",
                    fulfilment_pct=100.0,
                )
                db.add(dest)
                db.flush()
                dest_objs.append(dest)

        # Assign primary and alternative depots to destinations by distance
        for dest in dest_objs:
            sorted_depots = sorted(
                depot_objs,
                key=lambda dp: haversine_km(dest.lat, dest.lng, dp.lat, dp.lng),
            )
            if sorted_depots:
                dest.primary_depot_id = sorted_depots[0].depot_id
                dest.alternative_depot_id = sorted_depots[1].depot_id if len(sorted_depots) > 1 else sorted_depots[0].depot_id

        # Inventory per Depot across Goods categories
        for idx, dep in enumerate(depot_objs):
            scale = 1.6 if dep.facility_type == "Regional Warehouse" else 0.9
            inv_items = [
                ("MED-KIT-01", "Medicine", "CRITICAL", round(380 * scale), 40, 80),
                ("LIFE-SUP-02", "Emergency Supplies", "CRITICAL", round(240 * scale), 25, 60),
                ("FOOD-PKT-03", "Food", "REGULAR", round(1100 * scale), 120, 220),
                ("HYG-KIT-04", "Other Essentials", "REGULAR", round(650 * scale), 60, 140),
                ("GRAIN-BLK-05", "Food", "BULK", round(1400 * scale), 150, 300),
                ("WATER-BLK-06", "Water", "BULK", round(1300 * scale), 120, 280),
                ("FUEL-BLK-07", "Fuel", "BULK", round(820 * scale), 90, 180),
                ("EQUIP-BLK-08", "Equipment", "BULK", round(510 * scale), 45, 110),
            ]
            total_cur = 0.0
            total_res = 0.0
            for sku, cat, chan, cur, res, thresh in inv_items:
                avail = max(0.0, cur - res)
                total_cur += cur
                total_res += res
                db.add(
                    Inventory(
                        depot_id=dep.id,
                        goods_id=goods_objs[sku].id,
                        category=cat,
                        channel=chan,
                        current_stock=float(cur),
                        reserved_stock=float(res),
                        available_stock=float(avail),
                        incoming_qty=float(round(80 * scale)) if idx > 0 else 0.0,
                        outgoing_qty=float(res),
                        reorder_threshold=float(thresh),
                        replenishment_status="Adequate" if avail > thresh * 1.5 else "Monitor",
                    )
                )
            dep.current_stock = total_cur
            dep.reserved_stock = total_res
            dep.available_stock = total_cur - total_res

        # Transport Segments
        speed_map = {
            "road": 38.0,
            "rail": 52.0,
            "water": 18.0,
            "air": 340.0,
            "helicopter": 170.0,
        }
        for seg_id, name, s_code, e_code, rtype, mode, is_brg, payload in st_def["segments"]:
            sn = node_map[s_code]
            en = node_map[e_code]
            dist_km = max(3.5, round(haversine_km(sn.lat, sn.lng, en.lat, en.lng) * (1.22 if mode == "road" else 1.05), 1))
            tmin = round((dist_km / speed_map.get(mode, 35.0)) * 60.0, 1)

            # Create curved multi-vertex LineString for visual realism + sub-segments
            mid_lat = round((sn.lat + en.lat) / 2.0 + (0.015 if mode == "road" else 0.0), 5)
            mid_lng = round((sn.lng + en.lng) / 2.0 + (0.012 if mode == "road" else 0.0), 5)
            coords = [[sn.lng, sn.lat], [mid_lng, mid_lat], [en.lng, en.lat]]

            sub_segs = [
                {
                    "sub_id": f"{seg_id}-A",
                    "label": f"{sn.name} → Mid-Corridor Sector",
                    "length_km": round(dist_km * 0.5, 1),
                    "status": "Open",
                    "coords": [coords[0], coords[1]],
                },
                {
                    "sub_id": f"{seg_id}-B",
                    "label": f"Mid-Corridor Sector → {en.name}",
                    "length_km": round(dist_km * 0.5, 1),
                    "status": "Open",
                    "coords": [coords[1], coords[2]],
                },
            ]
            connected_deps = [c for c in (s_code, e_code) if "-WH-" in c or "-DEP-" in c or "-APT-" in c]
            connected_dsts = [c for c in (s_code, e_code) if "-DST-" in c]

            db.add(
                TransportSegment(
                    segment_id=seg_id,
                    state_id=state.id,
                    name=name,
                    start_node_id=sn.id,
                    end_node_id=en.id,
                    start_location=sn.name,
                    end_location=en.name,
                    road_type=rtype,
                    transport_mode=mode,
                    is_bridge=is_brg,
                    length_km=dist_km,
                    base_travel_time_min=tmin,
                    estimated_travel_time_min=tmin,
                    max_payload_tons=payload,
                    geometry_geojson={"type": "LineString", "coordinates": coords},
                    base_accessibility=1.0,
                    accessibility=1.0,
                    base_risk_level="Low",
                    risk_level="Low",
                    disaster_intersection_status="Clear",
                    base_status="Open",
                    current_status="Open",
                    status_reason="Normal operational corridor",
                    connected_slices=[],
                    connected_depots=connected_deps,
                    connected_destinations=connected_dsts,
                    sub_segments=sub_segs,
                )
            )
        db.flush()

        # Generate Initial Grid Slices for each state
        slices = generate_slices_for_state(db, state.id, method="grid", resolution=40.0 if state.code == "AS" else 30.0)

        # Link destinations to slices and create Demand records
        for dest in dest_objs:
            nearest_slice = min(
                slices,
                key=lambda sl: haversine_km(dest.lat, dest.lng, sl.centroid_lat, sl.centroid_lng),
            ) if slices else None
            if nearest_slice:
                dest.slice_id = nearest_slice.slice_id

            # Create Critical, Regular, Bulk demand records per destination
            demand_rows = [
                ("Medicine", "CRITICAL", 110.0, 0.85, 8.0, 495.0, 3.3),
                ("Food", "REGULAR", 280.0, 0.65, 18.0, 560.0, 4.2),
                ("Water", "BULK", 360.0, 0.55, 24.0, 14400.0, 21.6),
                ("Fuel", "BULK", 160.0, 0.50, 36.0, 28800.0, 35.2),
            ]
            for cat, chan, qty, urg, ddl, wt, vol in demand_rows:
                db.add(
                    Demand(
                        state_id=state.id,
                        district_id=dest.district_id,
                        slice_id=dest.slice_id or f"{state.code}-GRD-001",
                        destination_id=dest.destination_id,
                        category=cat,
                        channel=chan,
                        base_required_qty=qty,
                        required_qty=qty,
                        urgency_score=urg,
                        deadline_hours=ddl,
                        weight_kg=wt,
                        volume_m3=vol,
                    )
                )

        # Create initial baseline Shipments & SupplyAllocations for each state
        for idx, dest in enumerate(dest_objs):
            dep_id = dest.primary_depot_id or depot_objs[0].depot_id
            dep_obj = next((d for d in depot_objs if d.depot_id == dep_id), depot_objs[0])
            route_geom = {
                "type": "LineString",
                "coordinates": [[dep_obj.lng, dep_obj.lat], [dest.lng, dest.lat]],
            }
            chan = "CRITICAL" if idx == 0 else ("REGULAR" if idx % 2 == 1 else "BULK")
            cat = "Medicine" if chan == "CRITICAL" else ("Food" if chan == "REGULAR" else "Water")
            qty = 95.0 if chan == "CRITICAL" else (240.0 if chan == "REGULAR" else 320.0)
            status = "In transit" if idx == 0 else ("Dispatched" if idx == 1 else "Planned")
            prog = 45.0 if status == "In transit" else (15.0 if status == "Dispatched" else 0.0)
            cur_lat = dep_obj.lat + (dest.lat - dep_obj.lat) * (prog / 100.0)
            cur_lng = dep_obj.lng + (dest.lng - dep_obj.lng) * (prog / 100.0)

            db.add(
                Shipment(
                    shipment_id=f"SHP-{state.code}-{101 + idx}",
                    state_id=state.id,
                    origin_depot_id=dep_obj.depot_id,
                    destination_id=dest.destination_id,
                    assigned_slice_id=dest.slice_id or f"{state.code}-GRD-001",
                    goods_category=cat,
                    supply_channel=chan,
                    quantity=qty,
                    transport_mode="road",
                    assigned_route_code=f"RT-{state.code}-{101 + idx}",
                    original_route_geojson=route_geom,
                    active_route_geojson=route_geom,
                    status=status,
                    packing_status="Ready for Dispatch" if status != "Planned" else "Packed",
                    dispatch_readiness="Dispatched" if status != "Planned" else "Ready",
                    vehicle_assignment="4x4 Hill Logistics Truck" if state.code in ("AR", "SK", "NL", "MZ") else "All-Terrain Supply Convoy",
                    priority_level="Critical" if chan == "CRITICAL" else "High",
                    estimated_delivery_hours=round(max(2.5, haversine_km(dep_obj.lat, dep_obj.lng, dest.lat, dest.lng) / 32.0), 1),
                    simulated_progress_pct=prog,
                    current_lat=round(cur_lat, 5),
                    current_lng=round(cur_lng, 5),
                    reverse_logistics_status="Reusable Crates Pending" if status == "In transit" else "None",
                    is_simulated_movement=True,
                )
            )
        db.commit()
