from datetime import datetime, timedelta, timezone
import io
import math
import uuid
from typing import Any, Dict, List, Optional
from fpdf import FPDF
from sqlalchemy.orm import Session

from app.models import (
    AIRecommendation,
    AdvancePreparationPlan,
    BorderGateway,
    CrossBorderBlockadeScenario,
    CrossBorderSupplyDependency,
    Demand,
    Depot,
    Destination,
    DisasterDamageAssessment,
    DisasterScenario,
    District,
    GeographicalSlice,
    Inventory,
    ProductClassificationOverride,
    Shipment,
    State,
    SupplierCountry,
    SupplyAllocation,
    TransportSegment,
)
from app.services.ai_decision_service import generate_recommendations_for_state
from app.services.cross_border_service import simulate_country_blockade
from app.services.disaster_simulation_service import run_disaster_simulation
from app.services.route_optimisation_service import find_optimal_route
from app.services.supply_chain_service import calculate_dynamic_supply_allocation


DEFAULT_DAMAGE_WEIGHTS = {
    "infrastructure_damage_pct": 0.22,
    "road_damage_pct": 0.18,
    "hospital_disruption_pct": 0.16,
    "water_disruption_pct": 0.14,
    "electricity_disruption_pct": 0.12,
    "food_disruption_pct": 0.10,
    "agriculture_loss_pct": 0.08,
}

# Section 8: Disaster-Specific Starting Resource Requirement Profiles (NOT hardcoded allocation %)
DISASTER_RESOURCE_PROFILES: Dict[str, List[Dict[str, Any]]] = {
    "Flood": [
        {"product": "Emergency Medicines & ORS", "icon": "medical", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "kits", "kg": 1.4, "m3": 0.012, "per_100_pop": 14.0, "infra_mult": 0.5, "base_stock_ratio": 0.48},
        {"product": "Water Purification & Chlorination", "icon": "water", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "packs", "kg": 2.0, "m3": 0.015, "per_100_pop": 22.0, "infra_mult": 1.2, "base_stock_ratio": 0.42},
        {"product": "Emergency Food & High-Energy Rations", "icon": "food", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "packs", "kg": 2.5, "m3": 0.018, "per_100_pop": 30.0, "infra_mult": 0.4, "base_stock_ratio": 0.55},
        {"product": "Rescue Boats & Life-Safety Gear", "icon": "equipment", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "sets", "kg": 28.0, "m3": 0.25, "per_100_pop": 1.2, "infra_mult": 0.8, "base_stock_ratio": 0.60},
        {"product": "Temporary Tarpaulin & Shelter Kits", "icon": "shelter", "default_channel": "BULK", "default_urgency": "HIGH", "unit": "kits", "kg": 14.0, "m3": 0.09, "per_100_pop": 6.5, "infra_mult": 0.9, "base_stock_ratio": 0.52},
        {"product": "Daily Food Packets & Hygiene Kits", "icon": "food", "default_channel": "REGULAR", "default_urgency": "STANDARD", "unit": "packs", "kg": 1.8, "m3": 0.014, "per_100_pop": 26.0, "infra_mult": 0.3, "base_stock_ratio": 0.65},
        {"product": "Diesel & Boat/Generator Fuel", "icon": "fuel", "default_channel": "BULK", "default_urgency": "EMERGENCY", "unit": "litres", "kg": 0.85, "m3": 0.001, "per_100_pop": 18.0, "infra_mult": 1.4, "base_stock_ratio": 0.45},
    ],
    "Landslide": [
        {"product": "Emergency Trauma Medicines", "icon": "medical", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "kits", "kg": 1.5, "m3": 0.012, "per_100_pop": 12.0, "infra_mult": 0.4, "base_stock_ratio": 0.52},
        {"product": "Emergency Food & Ready Meals", "icon": "food", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "packs", "kg": 2.2, "m3": 0.016, "per_100_pop": 24.0, "infra_mult": 0.5, "base_stock_ratio": 0.58},
        {"product": "Slope Rescue & Extraction Gear", "icon": "equipment", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "sets", "kg": 22.0, "m3": 0.18, "per_100_pop": 1.4, "infra_mult": 1.0, "base_stock_ratio": 0.50},
        {"product": "Road-Clearing Earthmoving & Gabion Kits", "icon": "construction", "default_channel": "BULK", "default_urgency": "EMERGENCY", "unit": "units", "kg": 120.0, "m3": 0.85, "per_100_pop": 0.9, "infra_mult": 1.8, "base_stock_ratio": 0.44},
        {"product": "Diesel & Machinery Fuel", "icon": "fuel", "default_channel": "BULK", "default_urgency": "EMERGENCY", "unit": "litres", "kg": 0.85, "m3": 0.001, "per_100_pop": 22.0, "infra_mult": 1.6, "base_stock_ratio": 0.46},
        {"product": "Routine Medicines & Hygiene Essentials", "icon": "medicine", "default_channel": "REGULAR", "default_urgency": "STANDARD", "unit": "packs", "kg": 1.2, "m3": 0.01, "per_100_pop": 18.0, "infra_mult": 0.25, "base_stock_ratio": 0.68},
    ],
    "Earthquake": [
        {"product": "First-Aid & Surgical Medical Equipment", "icon": "medical", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "kits", "kg": 3.0, "m3": 0.025, "per_100_pop": 16.0, "infra_mult": 0.9, "base_stock_ratio": 0.42},
        {"product": "Search, Rescue & Cutting Tools", "icon": "equipment", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "sets", "kg": 30.0, "m3": 0.22, "per_100_pop": 1.6, "infra_mult": 1.3, "base_stock_ratio": 0.48},
        {"product": "Emergency Food & Bottled Water", "icon": "water", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "cases", "kg": 6.0, "m3": 0.02, "per_100_pop": 28.0, "infra_mult": 0.7, "base_stock_ratio": 0.54},
        {"product": "Temporary Modular Shelter Tents", "icon": "shelter", "default_channel": "BULK", "default_urgency": "EMERGENCY", "unit": "tents", "kg": 24.0, "m3": 0.18, "per_100_pop": 4.2, "infra_mult": 1.4, "base_stock_ratio": 0.45},
        {"product": "Heavy Recovery Machinery & Crane Spares", "icon": "construction", "default_channel": "BULK", "default_urgency": "HIGH", "unit": "units", "kg": 150.0, "m3": 1.1, "per_100_pop": 0.6, "infra_mult": 1.7, "base_stock_ratio": 0.50},
        {"product": "Daily Ration & Sanitation Kits", "icon": "food", "default_channel": "REGULAR", "default_urgency": "STANDARD", "unit": "packs", "kg": 1.9, "m3": 0.015, "per_100_pop": 22.0, "infra_mult": 0.35, "base_stock_ratio": 0.62},
    ],
    "GLOF": [
        {"product": "Cold-Weather Trauma & Oxygen Kits", "icon": "medical", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "kits", "kg": 2.4, "m3": 0.02, "per_100_pop": 15.0, "infra_mult": 0.8, "base_stock_ratio": 0.46},
        {"product": "High-Calorie Emergency Rations & Water", "icon": "food", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "packs", "kg": 2.5, "m3": 0.018, "per_100_pop": 28.0, "infra_mult": 0.6, "base_stock_ratio": 0.52},
        {"product": "Swift-Water Rescue & Thermal Shelters", "icon": "shelter", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "kits", "kg": 18.0, "m3": 0.14, "per_100_pop": 3.5, "infra_mult": 1.1, "base_stock_ratio": 0.48},
        {"product": "Bailey Bridge & Transport Recovery Materials", "icon": "construction", "default_channel": "BULK", "default_urgency": "EMERGENCY", "unit": "units", "kg": 140.0, "m3": 0.9, "per_100_pop": 0.7, "infra_mult": 1.6, "base_stock_ratio": 0.45},
        {"product": "Aviation / Generator Fuel", "icon": "fuel", "default_channel": "BULK", "default_urgency": "EMERGENCY", "unit": "litres", "kg": 0.82, "m3": 0.001, "per_100_pop": 24.0, "infra_mult": 1.4, "base_stock_ratio": 0.44},
        {"product": "Daily Necessities & Hygiene Packs", "icon": "food", "default_channel": "REGULAR", "default_urgency": "STANDARD", "unit": "packs", "kg": 1.6, "m3": 0.013, "per_100_pop": 18.0, "infra_mult": 0.3, "base_stock_ratio": 0.65},
    ],
    "Heavy Rainfall": [
        {"product": "Essential Medicines & Water Tablets", "icon": "medical", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "kits", "kg": 1.4, "m3": 0.01, "per_100_pop": 12.0, "infra_mult": 0.6, "base_stock_ratio": 0.56},
        {"product": "Drinking Water & Food Packs", "icon": "water", "default_channel": "CRITICAL", "default_urgency": "HIGH", "unit": "cases", "kg": 5.0, "m3": 0.02, "per_100_pop": 22.0, "infra_mult": 0.5, "base_stock_ratio": 0.60},
        {"product": "Waterproof Shelter Tarpaulins", "icon": "shelter", "default_channel": "BULK", "default_urgency": "HIGH", "unit": "kits", "kg": 12.0, "m3": 0.08, "per_100_pop": 5.0, "infra_mult": 0.7, "base_stock_ratio": 0.58},
        {"product": "Routine Daily Food & Sanitation", "icon": "food", "default_channel": "REGULAR", "default_urgency": "STANDARD", "unit": "packs", "kg": 1.7, "m3": 0.014, "per_100_pop": 24.0, "infra_mult": 0.3, "base_stock_ratio": 0.68},
    ],
    "Riot / Civil Unrest": [
        {"product": "Emergency Medical & Trauma Supplies", "icon": "medical", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "kits", "kg": 2.2, "m3": 0.018, "per_100_pop": 15.0, "infra_mult": 0.85, "base_stock_ratio": 0.48},
        {"product": "Rapid Relief Food & Infant Rations", "icon": "food", "default_channel": "CRITICAL", "default_urgency": "EMERGENCY", "unit": "packs", "kg": 2.0, "m3": 0.016, "per_100_pop": 30.0, "infra_mult": 0.7, "base_stock_ratio": 0.54},
        {"product": "Escort Comms & Relief Lighting Gear", "icon": "equipment", "default_channel": "CRITICAL", "default_urgency": "HIGH", "unit": "sets", "kg": 14.0, "m3": 0.11, "per_100_pop": 1.2, "infra_mult": 0.9, "base_stock_ratio": 0.52},
        {"product": "Daily Ration & Drinking Water", "icon": "water", "default_channel": "REGULAR", "default_urgency": "HIGH", "unit": "cases", "kg": 5.5, "m3": 0.022, "per_100_pop": 22.0, "infra_mult": 0.4, "base_stock_ratio": 0.64},
        {"product": "Reserve Generator & Helipad Fuel", "icon": "fuel", "default_channel": "BULK", "default_urgency": "EMERGENCY", "unit": "litres", "kg": 0.82, "m3": 0.001, "per_100_pop": 18.0, "infra_mult": 1.2, "base_stock_ratio": 0.50},
    ],
}

# Section 10.1 Neighbouring-Country Trade Data (Exports from NE India vs Imports received separately!)
COUNTRY_TRADE_PROFILES: List[Dict[str, Any]] = [
    {
        "code": "BD",
        "name": "Bangladesh",
        "flag": "🇧🇩",
        "bordering_states": ["AS", "ML", "TR", "MZ"],
        "confidence": "Configured Synthetic Baseline (Trade Categories Verified)",
        "exports_from_ne": [
            {"name": "Coal", "icon": "coal", "category": "BULK"},
            {"name": "Limestone", "icon": "coal", "category": "BULK"},
            {"name": "Natural Stones", "icon": "construction", "category": "BULK"},
            {"name": "Citrus Fruits", "icon": "fruit", "category": "REGULAR"},
            {"name": "Pineapple", "icon": "fruit", "category": "REGULAR"},
            {"name": "Jackfruit", "icon": "fruit", "category": "REGULAR"},
            {"name": "Ginger & Spices", "icon": "spice", "category": "REGULAR"},
            {"name": "Tea", "icon": "agriculture", "category": "REGULAR"},
            {"name": "Petroleum Products", "icon": "fuel", "category": "BULK"},
            {"name": "Iron & Steel Products", "icon": "construction", "category": "BULK"},
        ],
        "imports_to_ne": [
            {"name": "Cement and Clinker", "icon": "cement", "category": "BULK", "import_dependency": True},
            {"name": "Marine Products & Fish", "icon": "fish", "category": "REGULAR", "import_dependency": True},
            {"name": "Processed Foods & Snacks", "icon": "food", "category": "REGULAR", "import_dependency": True},
            {"name": "Garments", "icon": "wool", "category": "REGULAR", "import_dependency": True},
            {"name": "Plastic Goods", "icon": "equipment", "category": "REGULAR", "import_dependency": True},
            {"name": "Cereal Preparations", "icon": "agriculture", "category": "REGULAR", "import_dependency": True},
        ],
        "emergency_assistance_notes": "Feasible for bulk cement, processed rations & Tripura/Meghalaya transit only with bilateral customs clearance.",
    },
    {
        "code": "MM",
        "name": "Myanmar",
        "flag": "🇲🇲",
        "bordering_states": ["AR", "NL", "MN", "MZ"],
        "confidence": "Configured Border Trade List (Transit Permissions Required)",
        "exports_from_ne": [
            {"name": "Spices", "icon": "spice", "category": "REGULAR"},
            {"name": "Agricultural Produce", "icon": "agriculture", "category": "REGULAR"},
            {"name": "Border Town Transit Goods (Moreh)", "icon": "equipment", "category": "REGULAR"},
        ],
        "imports_to_ne": [
            {"name": "Betel Nut / Areca Nut", "icon": "nut", "category": "REGULAR", "import_dependency": True},
            {"name": "Timber & Forest Products", "icon": "timber", "category": "BULK", "import_dependency": True},
            {"name": "Pulses", "icon": "agriculture", "category": "REGULAR", "import_dependency": True},
            {"name": "Agricultural Goods", "icon": "agriculture", "category": "REGULAR", "import_dependency": True},
            {"name": "Consumer Items", "icon": "food", "category": "REGULAR", "import_dependency": True},
        ],
        "emergency_assistance_notes": "Subject to ICP Moreh / Zokhawthar security and cross-border movement permissions.",
    },
    {
        "code": "BT",
        "name": "Bhutan",
        "flag": "🇧🇹",
        "bordering_states": ["AS", "AR"],
        "confidence": "Configured Bilateral Trade Profile",
        "exports_from_ne": [
            {"name": "Agricultural Goods", "icon": "agriculture", "category": "REGULAR"},
            {"name": "Industrial Supplies", "icon": "construction", "category": "BULK"},
            {"name": "Consumer Items", "icon": "food", "category": "REGULAR"},
        ],
        "imports_to_ne": [
            {"name": "Hydropower", "icon": "hydropower", "category": "BULK", "import_dependency": True},
            {"name": "Minerals", "icon": "coal", "category": "BULK", "import_dependency": True},
            {"name": "Forest Products", "icon": "timber", "category": "BULK", "import_dependency": True},
            {"name": "Horticultural Products", "icon": "fruit", "category": "REGULAR", "import_dependency": True},
            {"name": "Regional Produce", "icon": "agriculture", "category": "REGULAR", "import_dependency": True},
        ],
        "emergency_assistance_notes": "Phuntsholing & Samdrup Jongkhar corridors feasible for Assam/West Arunachal power & regional produce assistance.",
    },
    {
        "code": "CN",
        "name": "China (Tibet)",
        "flag": "🇨🇳",
        "bordering_states": ["AR", "SK"],
        "confidence": "Limited High-Altitude Border Profile (Unverified Commercial Volume)",
        "exports_from_ne": [
            {"name": "Wool & Crafts (Seasonal)", "icon": "wool", "category": "REGULAR"},
            {"name": "Highland Tea & Spices (Seasonal)", "icon": "spice", "category": "REGULAR"},
        ],
        "imports_to_ne": [
            {"name": "Wool & Highland Crafts", "icon": "wool", "category": "REGULAR", "import_dependency": False},
            {"name": "Highland Goods", "icon": "agriculture", "category": "REGULAR", "import_dependency": False},
            {"name": "Processed Border Trade Items", "icon": "food", "category": "REGULAR", "import_dependency": False},
        ],
        "emergency_assistance_notes": "Nathu La limited seasonal border pass; emergency commercial sourcing treated as Unavailable / Unverified.",
    },
    {
        "code": "NP",
        "name": "Nepal",
        "flag": "🇳🇵",
        "bordering_states": ["SK"],
        "confidence": "Limited Regional Border Profile (Kakarbhitta/Chiwa Corridor)",
        "exports_from_ne": [
            {"name": "Processed Regional Produce", "icon": "fruit", "category": "REGULAR"},
            {"name": "Agricultural Products", "icon": "agriculture", "category": "REGULAR"},
        ],
        "imports_to_ne": [
            {"name": "Highland Goods", "icon": "agriculture", "category": "REGULAR", "import_dependency": True},
            {"name": "Wool & Crafts", "icon": "wool", "category": "REGULAR", "import_dependency": False},
            {"name": "Agricultural & Cardamom Products", "icon": "spice", "category": "REGULAR", "import_dependency": True},
            {"name": "Processed Products", "icon": "food", "category": "REGULAR", "import_dependency": False},
        ],
        "emergency_assistance_notes": "Only borders Sikkim in NE India; feeder corridor feasible for Sikkim relief subject to hill road clearance.",
    },
]

# Section 11: State-Wise Trade Information (Produced, Exported, Imported, Transit, Verified Import Dependency separated!)
STATE_TRADE_PROFILES: Dict[str, Dict[str, Any]] = {
    "AS": {
        "configured": True,
        "produced": ["Tea", "Jute Products", "Handloom & Handicrafts", "Chillies", "Ginger", "Floriculture", "Essential Oils", "Coal", "Limestone"],
        "exported": ["Tea", "Coal", "Limestone", "Ginger", "Essential Oils", "Petroleum Products"],
        "imported": ["Cement & Clinker (Regional Supplement)", "Hydropower (Bhutan)", "Processed Packaged Foods"],
        "transit_goods": ["National Supply Corridor Cargo to AR, NL, MN, MZ, ML, TR"],
        "verified_import_dependency": ["Cement & Clinker (Barak Valley)", "Hydropower (Western Grid)"],
        "note": "Primary regional staging hub; exports tea, coal, and limestone while transiting goods to all sister NE states.",
    },
    "ML": {
        "configured": True,
        "produced": ["Coal", "Limestone", "Broomstick", "Betel Vine", "Areca Nut", "Ginger", "Oranges", "Turmeric", "Potatoes"],
        "exported": ["Coal", "Limestone", "Broomstick", "Areca Nut", "Ginger", "Oranges", "Turmeric"],
        "imported": ["Marine Products & Fish (BD)", "Processed Foods", "Garments"],
        "transit_goods": ["Coal & Limestone via Dawki / Borsora to Bangladesh"],
        "verified_import_dependency": ["Fish & Marine Protein (Border Districts)", "Packaged Consumer Food"],
        "note": "Major mineral & spice exporter via Dawki-Tamabil corridor; border towns import fish & packaged snacks.",
    },
    "TR": {
        "configured": True,
        "produced": ["Fresh Fruits (Pineapple/Jackfruit)", "Processed Fruits", "Raw Rubber", "Processed Rubber", "Handloom & Handicrafts"],
        "exported": ["Fresh Pineapple & Jackfruit", "Raw & Processed Rubber", "Handloom Crafts"],
        "imported": ["Cement & Clinker (BD)", "Marine Products & Fish (BD)", "Plastic Goods", "Cereal Preparations"],
        "transit_goods": ["Chattogram–Akhaura Multimodal Transit Cargo"],
        "verified_import_dependency": ["Cement & Clinker (Akhaura)", "Marine Fish (Sonamura/Agartala)"],
        "note": "High logistical reliance on NH-8 corridor through Assam/Meghalaya and Akhaura gateway imports.",
    },
    "MZ": {
        "configured": True,
        "produced": ["Ginger", "Chillies", "Citrus Fruits", "Passion Fruits", "Tapioca", "Raw Cotton", "Tung Seeds & Oil", "Spices", "Handloom & Handicrafts"],
        "exported": ["Ginger", "Chillies", "Citrus & Passion Fruits", "Spices"],
        "imported": ["Betel Nut (Myanmar Border)", "Pulses", "Cement & Packaged Foods (via Silchar)"],
        "transit_goods": ["Zokhawthar–Champhai Cross-Border Trade Items"],
        "verified_import_dependency": ["Pulses & Dry Rations (Zokhawthar / NH-306)"],
        "note": "Exposed to NH-306 single-arterial landslide disruption between Silchar and Aizawl.",
    },
    "MN": {
        "configured": True,
        "produced": ["Handloom & Handicrafts", "Horticultural Products", "Pineapple", "Organic Spices"],
        "exported": ["Handloom & Handicrafts", "Horticultural Products", "India-Origin Goods via Moreh"],
        "imported": ["Betel Nut / Areca Nut (MM)", "Timber & Forest Products (MM)", "Pulses (MM)"],
        "transit_goods": ["Goods routed towards Myanmar particularly through ICP Moreh"],
        "verified_import_dependency": ["Pulses & Timber (Moreh Corridor)", "Highway Bulk Fuel via NH-2 / NH-37"],
        "note": "Dual highway dependency (NH-2 Dimapur & NH-37 Jiribam) plus ICP Moreh cross-border trade gateway.",
    },
    "AR": {
        "configured": True,
        "produced": ["Citrus Fruits", "Processed Fruits", "Ginger", "Herbal Products", "Handmade Paper", "Carpets"],
        "exported": ["Citrus Fruits", "Ginger", "Herbal Products", "Handloom Carpets"],
        "imported": ["Regional Horticultural Inputs (Bhutan Spur)", "Heavy Construction Cement & Fuel (via Assam)"],
        "transit_goods": ["Trans-Arunachal Forward Post Supplies"],
        "verified_import_dependency": ["Construction Materials & Fuel (via Assam River Crossings)"],
        "note": "Mountain terrain relies on Assam railheads & river bridges plus air-drop contingencies.",
    },
    "NL": {
        "configured": True,
        "produced": ["Horticultural Products", "Handloom & Handicrafts", "Wood Products", "Bamboo Products", "Chopsticks"],
        "exported": ["Bamboo Products", "Chopsticks", "Wood Products", "Handicrafts", "Horticultural Produce"],
        "imported": ["Timber & Pulses (Myanmar Border)", "Fuel & Packaged Foods (via Dimapur)"],
        "transit_goods": ["Dimapur–Kohima–Imphal National Trunk Cargo"],
        "verified_import_dependency": ["Pulses & Dry Consumer Goods (Dimapur Gateway)"],
        "note": "Dimapur railhead/warehouse feeds Kohima and eastern hill districts along steep hill highways.",
    },
    "SK": {
        "configured": False,
        "produced": [],
        "exported": [],
        "imported": [],
        "transit_goods": [],
        "verified_import_dependency": [],
        "note": "State-specific trade dependency data needs to be configured.",
    },
}


def compute_damage_assessment(
    db: Session,
    state_id: int,
    overrides: Optional[Dict[str, Any]] = None,
    weights: Optional[Dict[str, float]] = None,
    persist: bool = True,
) -> Dict[str, Any]:
    """Calculates all 15 Disaster Damage & Loss indicators cleanly without fabricating real events."""
    st = db.query(State).filter(State.id == state_id).first()
    if not st:
        raise ValueError("State not found")

    active_scen = (
        db.query(DisasterScenario)
        .filter(DisasterScenario.state_id == state_id, DisasterScenario.status == "Active")
        .order_by(DisasterScenario.id.desc())
        .first()
    )
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()
    dests = db.query(Destination).filter(Destination.state_id == state_id).all()

    affected_slices = [s for s in slices if s.affected_percentage > 0]
    blocked_segs = [sg for sg in segments if sg.current_status == "Blocked"]
    risky_segs = [sg for sg in segments if sg.current_status in ("High Risk", "Partially Accessible")]
    affected_dests = [d for d in dests if d.connectivity_status != "Connected"]

    ov = overrides or {}
    w = {**DEFAULT_DAMAGE_WEIGHTS, **(weights or {})}

    is_active = active_scen is not None or bool(ov)
    intensity = float(ov.get("intensity", active_scen.intensity if active_scen else 0.0))
    dtype = str(ov.get("disaster_type") or (active_scen.disaster_type if active_scen else st.default_scenario_type))

    calc_area = round(sum(s.area_sq_km * (s.affected_percentage / 100.0) for s in affected_slices), 1)
    total_area_sq_km = float(ov.get("total_area_sq_km", calc_area))

    calc_pop = int(sum(d.population_served for d in affected_dests))
    if is_active and calc_pop == 0:
        calc_pop = int(sum(s.population_demand for s in affected_slices) * 0.6)
    affected_population = int(ov.get("affected_population", calc_pop))

    road_segs = [sg for sg in segments if sg.transport_mode == "road"]
    calc_road_dmg = round(
        (sum(1.0 if sg.current_status == "Blocked" else 0.45 if sg.current_status in ("High Risk", "Partially Accessible") else 0.0 for sg in road_segs)
         / max(1, len(road_segs))) * 100.0,
        1,
    )
    road_damage_pct = float(ov.get("road_damage_pct", calc_road_dmg))

    calc_bridge_dmg = sum(1 for sg in segments if sg.is_bridge and sg.current_status in ("Blocked", "High Risk"))
    bridge_damage_count = int(ov.get("bridge_damage_count", calc_bridge_dmg))

    severity_norm = min(1.0, intensity / 5.0) if is_active else 0.0
    slice_ratio = len(affected_slices) / max(1, len(slices))
    base_infra = round(min(95.0, (road_damage_pct * 0.45 + slice_ratio * 100.0 * 0.35 + severity_norm * 45.0)), 1) if is_active else 0.0

    infrastructure_damage_pct = float(ov.get("infrastructure_damage_pct", base_infra))
    damaged_buildings = int(ov.get("damaged_buildings", round(affected_population * 0.055 * (0.4 + severity_norm))))
    hospital_disruption_pct = float(ov.get("hospital_disruption_pct", round(min(92.0, infrastructure_damage_pct * (0.72 if dtype == "Earthquake" else 0.58)), 1)))
    healthcare_damage_pct = float(ov.get("healthcare_damage_pct", round(min(90.0, hospital_disruption_pct * 0.85), 1)))
    electricity_disruption_pct = float(ov.get("electricity_disruption_pct", round(min(95.0, infrastructure_damage_pct * 0.88), 1)))
    water_disruption_pct = float(ov.get("water_disruption_pct", round(min(95.0, infrastructure_damage_pct * (0.95 if dtype == "Flood" else 0.65)), 1)))
    agriculture_loss_pct = float(ov.get("agriculture_loss_pct", round(min(90.0, slice_ratio * 100.0 * (0.92 if dtype in ("Flood", "Heavy Rainfall") else 0.48)), 1)))
    food_disruption_pct = float(ov.get("food_disruption_pct", round(min(90.0, (road_damage_pct * 0.55 + agriculture_loss_pct * 0.45)), 1)))
    transport_accessibility_pct = float(ov.get("transport_accessibility_pct", round(max(8.0, 100.0 - road_damage_pct * 0.85), 1)))
    affected_remote_posts = int(ov.get("affected_remote_posts", len(affected_dests)))
    duration_hours = float(ov.get("duration_hours", active_scen.duration_hours if active_scen else 24.0))

    weighted_score = round(
        infrastructure_damage_pct * w["infrastructure_damage_pct"]
        + road_damage_pct * w["road_damage_pct"]
        + hospital_disruption_pct * w["hospital_disruption_pct"]
        + water_disruption_pct * w["water_disruption_pct"]
        + electricity_disruption_pct * w["electricity_disruption_pct"]
        + food_disruption_pct * w["food_disruption_pct"]
        + agriculture_loss_pct * w["agriculture_loss_pct"],
        1,
    )

    if not is_active or weighted_score < 12:
        tier = "Low"
    elif weighted_score < 28:
        tier = "Moderate"
    elif weighted_score < 48:
        tier = "High"
    elif weighted_score < 68:
        tier = "Severe"
    else:
        tier = "Extreme"

    missing_fields: List[str] = []
    if is_active:
        if not ov.get("damaged_buildings"):
            missing_fields.append("Building structural count estimated from population exposure (field census pending)")
        if not ov.get("hospital_disruption_pct"):
            missing_fields.append("District hospital telemetry derived synthetically from road/power disruption")
    else:
        missing_fields.append("No active disaster simulation or live observation feed running in this state.")

    payload = {
        "state_code": st.code,
        "state_name": st.name,
        "scenario_code": active_scen.scenario_code if active_scen else None,
        "disaster_type": dtype,
        "data_mode": "User-Entered Simulation" if overrides else ("Simulated Scenario" if active_scen else "Baseline"),
        "is_active": is_active,
        "indicators": {
            "total_area_sq_km": total_area_sq_km,
            "infrastructure_damage_pct": infrastructure_damage_pct,
            "affected_population": affected_population,
            "damaged_buildings": damaged_buildings,
            "road_damage_pct": road_damage_pct,
            "bridge_damage_count": bridge_damage_count,
            "hospital_disruption_pct": hospital_disruption_pct,
            "healthcare_damage_pct": healthcare_damage_pct,
            "electricity_disruption_pct": electricity_disruption_pct,
            "water_disruption_pct": water_disruption_pct,
            "agriculture_loss_pct": agriculture_loss_pct,
            "food_disruption_pct": food_disruption_pct,
            "transport_accessibility_pct": transport_accessibility_pct,
            "affected_remote_posts": affected_remote_posts,
            "duration_hours": duration_hours,
        },
        "weighted_score": weighted_score,
        "overall_impact_tier": tier,
        "weights_config": w,
        "missing_fields": missing_fields,
    }

    if persist:
        code = f"DMG-{st.code}-{uuid.uuid4().hex[:6].upper()}"
        db.add(
            DisasterDamageAssessment(
                assessment_code=code,
                state_id=st.id,
                scenario_code=payload["scenario_code"],
                disaster_type=dtype,
                data_mode=payload["data_mode"],
                **payload["indicators"],
                weighted_score=weighted_score,
                overall_impact_tier=tier,
                weights_config=w,
                missing_fields=missing_fields,
            )
        )
        db.commit()
    return payload


def calculate_product_requirements_and_allocation(
    db: Session,
    state_id: int,
    damage_payload: Dict[str, Any],
    previous_alloc: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Section 6, 7 & 8: Calculates actual required/available/shortage/dispatch quantities per product
    using the disaster profile AND damage assessment inputs (never fixed 33/33/34 or 70/25/5 splits!).
    """
    st = db.query(State).filter(State.id == state_id).first()
    if not st:
        raise ValueError("State not found")

    dtype = damage_payload["disaster_type"]
    ind = damage_payload["indicators"]
    profile = DISASTER_RESOURCE_PROFILES.get(dtype, DISASTER_RESOURCE_PROFILES["Flood"])

    overrides = {
        o.product_name: o
        for o in db.query(ProductClassificationOverride)
        .filter(ProductClassificationOverride.state_code == st.code)
        .all()
    }

    # Aggregate state warehouse usable inventory by channel
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    inv_rows = db.query(Inventory).filter(Inventory.depot_id.in_([d.id for d in depots])).all() if depots else []
    inv_by_channel = {"CRITICAL": 0.0, "REGULAR": 0.0, "BULK": 0.0}
    for inv in inv_rows:
        inv_by_channel[inv.channel] = inv_by_channel.get(inv.channel, 0.0) + max(0.0, inv.available_stock)

    active_shps = db.query(Shipment).filter(Shipment.state_id == state_id, Shipment.status.notin_(["Delivered", "Cancelled"])).all()
    incoming_by_ch = {"CRITICAL": 0.0, "REGULAR": 0.0, "BULK": 0.0}
    for sp in active_shps:
        incoming_by_ch[sp.supply_channel] = incoming_by_ch.get(sp.supply_channel, 0.0) + sp.quantity

    eff_pop = max(800, ind["affected_population"] if damage_payload["is_active"] else 2500)
    duration_days = max(1.0, ind["duration_hours"] / 24.0)
    infra_factor = (
        ind["infrastructure_damage_pct"] * 0.4
        + ind["road_damage_pct"] * 0.35
        + ind["water_disruption_pct"] * 0.25
    ) / 100.0

    # Fleet dispatch capacity constrained by road accessibility
    base_fleet_units = 2400.0 + len(depots) * 450.0
    available_dispatch_units = round(base_fleet_units * max(0.28, ind["transport_accessibility_pct"] / 100.0), 1)

    products_out: List[Dict[str, Any]] = []
    channel_totals = {
        "CRITICAL": {"required_units": 0.0, "available_units": 0.0, "shortage_units": 0.0, "dispatch_units": 0.0, "weight_kg": 0.0, "volume_m3": 0.0},
        "REGULAR": {"required_units": 0.0, "available_units": 0.0, "shortage_units": 0.0, "dispatch_units": 0.0, "weight_kg": 0.0, "volume_m3": 0.0},
        "BULK": {"required_units": 0.0, "available_units": 0.0, "shortage_units": 0.0, "dispatch_units": 0.0, "weight_kg": 0.0, "volume_m3": 0.0},
    }

    for idx, item in enumerate(profile):
        ov = overrides.get(item["product"])
        channel = ov.channel if ov else item["default_channel"]
        urgency = ov.urgency if ov else item["default_urgency"]

        # Actual product requirement driven by population, duration & disaster-specific damage indicators
        pop_scale = eff_pop / 100.0
        damage_boost = 1.0 + infra_factor * item["infra_mult"]
        if item["icon"] == "water":
            damage_boost += (ind["water_disruption_pct"] / 100.0) * 0.9
        if item["icon"] == "medical":
            damage_boost += (ind["hospital_disruption_pct"] / 100.0) * 0.85
        if item["icon"] in ("fuel", "construction"):
            damage_boost += (ind["road_damage_pct"] / 100.0) * 0.95 + (ind["electricity_disruption_pct"] / 100.0) * 0.55

        required = round(item["per_100_pop"] * pop_scale * (0.65 + 0.35 * duration_days) * damage_boost)
        available = round(max(40.0, (inv_by_channel.get(channel, 800.0) / 3.0) * item["base_stock_ratio"] * (1.0 - 0.12 * idx % 2)))
        incoming = round(incoming_by_ch.get(channel, 0.0) / 3.0)
        reserve = round(required * (0.15 if channel == "CRITICAL" else 0.08))
        shortage = round(max(0.0, required + reserve - (available + incoming)))
        # Convert physical items into equivalent dispatch load slots (so fleet % basis is well-defined!)
        dispatch_load = max(10.0, round(required * 0.42 if channel != "BULK" else required * (0.28 if item["unit"] == "litres" else 0.65), 1))

        products_out.append(
            {
                "product": item["product"],
                "icon": item["icon"],
                "channel": channel,
                "urgency": urgency,
                "overridden": ov is not None,
                "unit": item["unit"],
                "required_qty": required,
                "available_stock": available,
                "incoming_qty": incoming,
                "emergency_reserve": reserve,
                "shortage_qty": shortage,
                "recommended_dispatch": round(max(available * 0.6, min(required, available + incoming + shortage * 0.7))),
                "dispatch_load_slots": dispatch_load,
                "weight_kg": round(required * item["kg"], 1),
                "volume_m3": round(required * item["m3"], 2),
                "vehicles_needed": max(1, math.ceil((required * item["kg"]) / 3500.0)),
                "daily_consumption": round(required / duration_days, 1),
            }
        )

        ct = channel_totals[channel]
        ct["required_units"] += required
        ct["available_units"] += available
        ct["shortage_units"] += shortage
        ct["dispatch_units"] += dispatch_load
        ct["weight_kg"] += required * item["kg"]
        ct["volume_m3"] += required * item["m3"]

    total_slots = sum(ct["dispatch_units"] for ct in channel_totals.values()) or 1.0
    crit_pct = round((channel_totals["CRITICAL"]["dispatch_units"] / total_slots) * 100.0, 1)
    reg_pct = round((channel_totals["REGULAR"]["dispatch_units"] / total_slots) * 100.0, 1)
    bulk_pct = round(max(0.0, 100.0 - crit_pct - reg_pct), 1)

    unmet_slots = round(max(0.0, total_slots - available_dispatch_units), 1)
    extra_vehicles = math.ceil(unmet_slots / 180.0) if unmet_slots > 0 else 0

    current_alloc = {
        "basis": "Equivalent Dispatch Fleet Capacity Slots (Normalized 100%)",
        "critical_pct": crit_pct,
        "regular_pct": reg_pct,
        "bulk_pct": bulk_pct,
        "critical_required_qty": round(channel_totals["CRITICAL"]["required_units"]),
        "regular_required_qty": round(channel_totals["REGULAR"]["required_units"]),
        "bulk_required_qty": round(channel_totals["BULK"]["required_units"]),
        "total_dispatch_demand_slots": round(total_slots, 1),
        "available_dispatch_capacity_slots": available_dispatch_units,
        "unmet_capacity_slots": unmet_slots,
        "additional_vehicles_needed": extra_vehicles,
    }

    # Natural-language reason explaining WHY allocation shifted compared to previous
    reasons: List[str] = []
    if ind["hospital_disruption_pct"] >= 20 or ind["water_disruption_pct"] >= 25:
        reasons.append(
            f"Hospital disruption ({ind['hospital_disruption_pct']}%) & water loss ({ind['water_disruption_pct']}%) drove Critical medical/purification demand"
        )
    if ind["road_damage_pct"] >= 20 or ind["bridge_damage_count"] > 0:
        reasons.append(
            f"Road damage ({ind['road_damage_pct']}%) & {ind['bridge_damage_count']} damaged bridge(s) increased Bulk road-clearing & emergency fuel requirements"
        )
    if previous_alloc:
        d_crit = round(crit_pct - previous_alloc.get("critical_pct", crit_pct), 1)
        d_bulk = round(bulk_pct - previous_alloc.get("bulk_pct", bulk_pct), 1)
        reasons.append(
            f"Delta vs previous: Critical {d_crit:+}%, Bulk {d_bulk:+}%, Fleet Demand {round(total_slots, 1)} slots vs {available_dispatch_units} available"
        )
    if unmet_slots > 0:
        reasons.append(
            f"Dispatch capacity deficit of {unmet_slots} slots (~{extra_vehicles} additional 4x4/heavy vehicles or helicopter sorties recommended)"
        )
    if not reasons:
        reasons.append(f"Baseline dispatch mix derived dynamically from {dtype} resource profile and {st.name} stock coverage.")

    return {
        "disaster_type": dtype,
        "products": products_out,
        "current_allocation": current_alloc,
        "previous_allocation": previous_alloc,
        "reason": "; ".join(reasons),
    }


def evaluate_cross_border_emergency_assistance(db: Session, state_id: int) -> List[Dict[str, Any]]:
    """Section 9: Compares Neighbouring-Country Emergency Assistance vs Domestic Indian Warehouses honestly."""
    st = db.query(State).filter(State.id == state_id).first()
    if not st:
        return []

    countries = {c.code: c for c in db.query(SupplierCountry).all()}
    gateways = db.query(BorderGateway).filter(BorderGateway.receiving_state_code == st.code).all()
    depots = db.query(Depot).filter(Depot.state_id == state_id, Depot.operational_status == "Operational").all()

    results: List[Dict[str, Any]] = []
    for cp in COUNTRY_TRADE_PROFILES:
        c_obj = countries.get(cp["code"])
        borders_state = st.code in (cp["bordering_states"] or [])
        c_status = c_obj.configured_status if c_obj else "Normal"
        matched_gws = [g for g in gateways if g.country_code == cp["code"]]

        if cp["code"] == "CN":
            feasibility = "Unavailable"
            customs = "Restricted High-Altitude Pass"
            perm_status = "Unverified / Diplomatic Approval Required"
            eta_hours = None
            distance_km = None
            recommended = False
        elif not borders_state:
            feasibility = "Indirect / Domestic Preferred"
            customs = "Non-Adjacent Border"
            perm_status = "Not Direct Border"
            eta_hours = None
            distance_km = None
            recommended = False
        elif c_status != "Normal":
            feasibility = "Unavailable"
            customs = "Suspended (Simulated Interruption)"
            perm_status = "Blocked"
            eta_hours = None
            distance_km = 140
            recommended = False
        else:
            gw_ok = any(g.current_status == "Normal" for g in matched_gws)
            feasibility = "Feasible (Contingency Aid)" if gw_ok else "Disrupted Corridor"
            customs = "Bilateral Emergency Waiver Required"
            perm_status = "Conditional" if gw_ok else "Closed / Hazard"
            eta_hours = 11.5 if gw_ok else None
            distance_km = 135
            recommended = gw_ok and len(depots) == 0

        results.append(
            {
                "country_code": cp["code"],
                "country_name": cp["name"],
                "flag": cp["flag"],
                "borders_state": borders_state,
                "gateway": matched_gws[0].name if matched_gws else "No Direct Border Gateway",
                "border_status": matched_gws[0].current_status if matched_gws else ("No Direct Border" if not borders_state else "Unconfigured"),
                "distance_km": distance_km,
                "estimated_delivery_hours": eta_hours,
                "customs_status": customs,
                "emergency_permissions": perm_status,
                "feasibility": feasibility,
                "recommended_over_domestic": recommended,
                "domestic_alternative": depots[0].name if depots else "Domestic supplier data required.",
                "notes": cp["emergency_assistance_notes"],
            }
        )
    return results


def compute_risk_alerts(db: Session, state_id: int, damage_payload: Dict[str, Any], alloc_payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Section 19: Risk-based RED / ORANGE / YELLOW / GREEN alert generator."""
    st = db.query(State).filter(State.id == state_id).first()
    if not st:
        return []

    alerts: List[Dict[str, Any]] = []
    now = datetime.now(timezone.utc)

    for p in alloc_payload["products"]:
        if p["shortage_qty"] <= 0:
            continue
        days_left = round(p["available_stock"] / max(1.0, p["daily_consumption"]), 1)
        tier = "RED" if (p["urgency"] == "EMERGENCY" and days_left <= 2.5) else ("ORANGE" if days_left <= 5.0 else "YELLOW")
        alerts.append(
            {
                "tier": tier,
                "label": "CRITICAL" if tier == "RED" else ("HIGH" if tier == "ORANGE" else "WARNING"),
                "product": p["product"],
                "icon": p["icon"],
                "state": st.name,
                "disaster_or_disruption": damage_payload["disaster_type"],
                "reason": f"Shortage of {p['shortage_qty']} {p['unit']} ({days_left} days coverage at simulated surge demand).",
                "estimated_shortage_date": (now + timedelta(days=days_left)).strftime("%Y-%m-%d"),
                "recommended_action": f"Dispatch {p['recommended_dispatch']} {p['unit']} from nearest operational depot immediately." if tier == "RED" else f"Schedule replenishment of {p['shortage_qty']} {p['unit']}.",
                "confidence": 0.84 if damage_payload["is_active"] else 0.78,
            }
        )

    # Cross-border risks for this state (imports ONLY — never exports!)
    for dep in db.query(CrossBorderSupplyDependency).filter(CrossBorderSupplyDependency.receiving_state == st.code).all():
        if dep.current_corridor_status in ("Disrupted", "Delayed"):
            usable = max(0.0, dep.current_stock - dep.reserved_stock)
            days_left = round(usable / max(1.0, dep.avg_daily_consumption), 1)
            tier = "RED" if days_left <= 4 else "ORANGE"
            alerts.append(
                {
                    "tier": tier,
                    "label": "CRITICAL" if tier == "RED" else "HIGH",
                    "product": dep.product_name,
                    "icon": "cement" if "Cement" in dep.product_name else "food",
                    "state": st.name,
                    "country": dep.supplier_country,
                    "disaster_or_disruption": f"{dep.supplier_country} Import Corridor {dep.current_corridor_status}",
                    "reason": f"Imported item stock covers {days_left} days; domestic buffer at {dep.domestic_alternative_depot}.",
                    "estimated_shortage_date": (now + timedelta(days=days_left)).strftime("%Y-%m-%d"),
                    "recommended_action": f"Activate domestic supplier ({dep.alternative_supplier}) & pre-position at {dep.receiving_district}.",
                    "confidence": 0.82,
                }
            )

    if not alerts:
        alerts.append(
            {
                "tier": "GREEN",
                "label": "STABLE",
                "product": "All Monitored Supplies",
                "icon": "medical",
                "state": st.name,
                "disaster_or_disruption": "Baseline Monitoring",
                "reason": "Available inventory is sufficient for the configured operational window.",
                "estimated_shortage_date": "No shortage projected",
                "recommended_action": "Maintain standard replenishment schedule.",
                "confidence": 0.90,
            }
        )
    return alerts


def build_shipment_11_stages(shp: Shipment) -> List[Dict[str, Any]]:
    """Section 15: Deterministic 11-stage end-to-end tracking timeline."""
    pct = float(shp.simulated_progress_pct or 0.0)
    stages = [
        ("Source Warehouse", f"Held at {shp.origin_depot_id}", 0),
        ("Inventory Verification", f"{shp.quantity} units ({shp.supply_channel}) verified", 10),
        ("Shipment Preparation", f"Packing: {shp.packing_status}", 20),
        ("Vehicle Assignment", f"{shp.vehicle_assignment} ({shp.transport_mode})", 30),
        ("Dispatch", f"Dispatched for slice {shp.assigned_slice_id}", 40),
        ("Route Segment 1", "Primary highway leg", 55),
        ("Intermediate Transfer Hub", "Staging / mode check", 70),
        ("Route Segment 2", "Forward district corridor", 82),
        ("Final Route Segment", f"Last-mile approach to {shp.destination_id}", 92),
        ("Affected Destination", f"Arriving at {shp.destination_id}", 98),
        ("Delivery Confirmation", "Signed off & reverse crate tracking initialized", 100),
    ]
    out = []
    for idx, (label, detail, threshold) in enumerate(stages, start=1):
        done = shp.status == "Delivered" or pct >= threshold
        current = not done and (idx == 1 or pct >= stages[idx - 2][2])
        out.append(
            {
                "step": idx,
                "stage": label,
                "detail": detail,
                "status": "Completed" if done else ("In Progress" if current else "Pending"),
            }
        )
    return out


def get_state_intelligence_bundle(
    db: Session,
    state_code: str,
    damage_overrides: Optional[Dict[str, Any]] = None,
    persist_assessment: bool = False,
) -> Dict[str, Any]:
    st = db.query(State).filter(State.code == state_code.upper()).first()
    if not st:
        raise ValueError("State not found")

    prev_rec = (
        db.query(DisasterDamageAssessment)
        .filter(DisasterDamageAssessment.state_id == st.id)
        .order_by(DisasterDamageAssessment.id.desc())
        .first()
    )
    prev_alloc = prev_rec.previous_allocation or prev_rec.current_allocation if prev_rec else None

    damage = compute_damage_assessment(db, st.id, overrides=damage_overrides, persist=persist_assessment)
    allocation = calculate_product_requirements_and_allocation(db, st.id, damage, previous_alloc=prev_alloc)
    sourcing = evaluate_cross_border_emergency_assistance(db, st.id)
    alerts = compute_risk_alerts(db, st.id, damage, allocation)
    trade = STATE_TRADE_PROFILES.get(st.code, STATE_TRADE_PROFILES["SK"])

    if persist_assessment:
        latest = (
            db.query(DisasterDamageAssessment)
            .filter(DisasterDamageAssessment.state_id == st.id)
            .order_by(DisasterDamageAssessment.id.desc())
            .first()
        )
        if latest:
            latest.previous_allocation = prev_alloc or allocation["current_allocation"]
            latest.current_allocation = allocation["current_allocation"]
            latest.allocation_change_reason = allocation["reason"]
            db.commit()

    return {
        "damage_assessment": damage,
        "dynamic_allocation": allocation,
        "emergency_sourcing": sourcing,
        "risk_alerts": alerts,
        "state_trade_profile": trade,
    }


def generate_advance_preparation_plan(db: Session, state_code: str) -> Dict[str, Any]:
    """Section 20: Generates complete Advance Preparation Plan persisted in DB."""
    st = db.query(State).filter(State.code == state_code.upper()).first()
    if not st:
        raise ValueError("State not found")

    intel = get_state_intelligence_bundle(db, st.code, persist_assessment=False)
    dmg = intel["damage_assessment"]
    alloc = intel["dynamic_allocation"]
    dests = db.query(Destination).filter(Destination.state_id == st.id, Destination.connectivity_status != "Connected").all()
    if not dests:
        dests = db.query(Destination).filter(Destination.state_id == st.id).limit(3).all()
    depots = db.query(Depot).filter(Depot.state_id == st.id, Depot.operational_status == "Operational").all()
    segs = db.query(TransportSegment).filter(TransportSegment.state_id == st.id).all()

    routes_summary = []
    for dst in dests[:4]:
        for dep in depots[:1]:
            r = find_optimal_route(db, st.id, dep.depot_id, dst.destination_id, ignore_blocks=False)
            if r:
                routes_summary.append(
                    {
                        "origin": dep.name,
                        "destination": dst.name,
                        "modes": r["transport_modes"],
                        "distance_km": r["total_distance_km"],
                        "eta_min": r["estimated_time_min"],
                        "segments": r["segment_ids"],
                    }
                )

    plan_code = f"PREP-{st.code}-{uuid.uuid4().hex[:6].upper()}"
    payload = {
        "plan_code": plan_code,
        "state_code": st.code,
        "state_name": st.name,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "scenario_summary": f"{dmg['disaster_type']} ({dmg['overall_impact_tier']} Impact, Score {dmg['weighted_score']})",
        "affected_districts": [d.name for d in db.query(District).filter(District.state_id == st.id).limit(4).all()],
        "affected_remote_posts": [d.name for d in dests],
        "damage_indicators": dmg["indicators"],
        "overall_impact_tier": dmg["overall_impact_tier"],
        "dynamic_allocation": alloc["current_allocation"],
        "allocation_reason": alloc["reason"],
        "products": alloc["products"],
        "domestic_warehouses": [{"id": d.depot_id, "name": d.name, "available_stock": round(d.available_stock)} for d in depots],
        "neighbouring_assistance": intel["emergency_sourcing"],
        "recommended_routes": routes_summary,
        "blocked_segments": [sg.name for sg in segs if sg.current_status == "Blocked"],
        "data_gaps_and_confidence": dmg["missing_fields"],
        "status": "Draft",
    }

    rec = AdvancePreparationPlan(
        plan_code=plan_code,
        state_code=st.code,
        scenario_summary=payload["scenario_summary"],
        status="Draft",
        payload_json=payload,
    )
    db.add(rec)
    db.commit()
    return payload


def export_prep_plan_pdf(db: Session, plan_code: str) -> bytes:
    rec = db.query(AdvancePreparationPlan).filter(AdvancePreparationPlan.plan_code == plan_code).first()
    if not rec:
        raise ValueError("Preparation plan not found")
    p = rec.payload_json or {}
    ind = p.get("damage_indicators", {})
    alloc = p.get("dynamic_allocation", {})
    safe = lambda txt: str(txt).encode("latin-1", "replace").decode("latin-1")

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 15)
    pdf.cell(0, 10, safe(f"LogiSlice Advance Preparation Plan - {p.get('state_name', rec.state_code)}"), ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(0, 6, safe(f"Plan Code: {rec.plan_code} | Status: {rec.status} | Scenario: {rec.scenario_summary}"), ln=True)
    pdf.cell(0, 6, safe(f"Affected Population: {ind.get('affected_population', 0)} | Area: {ind.get('total_area_sq_km', 0)} sq km | Road Damage: {ind.get('road_damage_pct', 0)}%"), ln=True)
    pdf.ln(3)

    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Dynamic Allocation Summary (Fleet Capacity Basis = 100%)", ln=True)
    pdf.set_font("Helvetica", "", 9)
    pdf.cell(0, 6, safe(f"Critical: {alloc.get('critical_pct', 0)}% ({alloc.get('critical_required_qty', 0)} units) | Regular: {alloc.get('regular_pct', 0)}% ({alloc.get('regular_required_qty', 0)} units) | Bulk: {alloc.get('bulk_pct', 0)}% ({alloc.get('bulk_required_qty', 0)} units)"), ln=True)
    pdf.set_x(pdf.l_margin)
    pdf.multi_cell(190, 5, safe(f"Rationale: {p.get('allocation_reason', '')}"))
    pdf.ln(3)

    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Product-Level Requirements & Shortages", ln=True)
    pdf.set_font("Helvetica", "", 9)
    for item in p.get("products", [])[:12]:
        line = safe(f"[{item['channel']} / {item['urgency']}] {item['product']}: Req {item['required_qty']} {item['unit']} | Avail {item['available_stock']} | Short {item['shortage_qty']} | Vehicles: {item['vehicles_needed']}")
        pdf.cell(0, 5, line[:105], ln=True)

    pdf.ln(3)
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(0, 6, "Confidence & Data Gap Notes", ln=True)
    pdf.set_font("Helvetica", "", 8)
    for g in p.get("data_gaps_and_confidence", []):
        pdf.set_x(pdf.l_margin)
        pdf.multi_cell(190, 4, safe(f"- {g}"))

    return bytes(pdf.output())


def run_assam_unified_demo(db: Session) -> Dict[str, Any]:
    """Section 24: Combined Assam Severe Flood + Blocked Roads + Bangladesh Trade Disruption End-to-End Demo."""
    assam = db.query(State).filter(State.code == "AS").first()
    if not assam:
        raise ValueError("Assam state not initialized")

    sim_res = run_disaster_simulation(
        db,
        assam.id,
        disaster_type="Flood",
        intensity=4.4,
        duration_hours=48.0,
        scenario_name="Unified Assam Severe Flood + Trade Disruption Demo",
        center_lat=27.38,
        center_lng=94.55,
        radius_km=38.0,
    )
    blockade_res = simulate_country_blockade(
        db,
        country_name="Bangladesh",
        scope="entire",
        disruption_mode="Full",
        partial_reduction_pct=100.0,
        duration_days=15.0,
        replenishment_delay_days=5.0,
    )
    calculate_dynamic_supply_allocation(db, assam.id, is_revised=True, persist=True)
    generate_recommendations_for_state(db, assam.id)
    intel = get_state_intelligence_bundle(
        db,
        "AS",
        damage_overrides={
            "disaster_type": "Flood",
            "intensity": 4.4,
            "affected_population": 48500,
            "hospital_disruption_pct": 42.0,
            "water_disruption_pct": 58.0,
            "road_damage_pct": 38.5,
            "electricity_disruption_pct": 44.0,
            "agriculture_loss_pct": 52.0,
            "duration_hours": 48.0,
        },
        persist_assessment=True,
    )
    plan = generate_advance_preparation_plan(db, "AS")
    return {
        "status": "Unified Assam Flood + Trade Disruption Demo Completed",
        "simulation": sim_res,
        "blockade": blockade_res,
        "intelligence": intel,
        "preparation_plan": plan,
    }
