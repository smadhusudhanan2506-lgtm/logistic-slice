from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    Boolean,
    DateTime,
    ForeignKey,
    Text,
    JSON,
)
from sqlalchemy.orm import relationship
from app.db import Base


def utc_now():
    return datetime.now(timezone.utc)


class DataSource(Base):
    __tablename__ = "data_sources"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(64), unique=True, nullable=False, index=True)
    name = Column(String(200), nullable=False)
    data_type = Column(String(64), nullable=False)  # boundary, transport, warehouse, inventory, disaster, weather
    classification = Column(String(32), nullable=False, default="synthetic")  # real, imported, estimated, synthetic
    is_real = Column(Boolean, default=False)
    confidence = Column(Float, default=0.75)
    description = Column(Text, default="")
    license_info = Column(String(200), default="")
    last_updated = Column(DateTime, default=utc_now)


class State(Base):
    __tablename__ = "states"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(8), unique=True, nullable=False, index=True)  # AS, AR, SK, ML, NL, MN, MZ, TR
    name = Column(String(100), nullable=False)
    capital = Column(String(100), nullable=False)
    center_lat = Column(Float, nullable=False)
    center_lng = Column(Float, nullable=False)
    default_zoom = Column(Integer, default=7)
    area_sq_km = Column(Float, default=0.0)
    primary_hazards = Column(JSON, default=list)  # hazards relevant to this state
    default_scenario_type = Column(String(64), default="Flood")
    boundary_geojson = Column(JSON, nullable=False)
    operational_status = Column(String(32), default="Normal")  # Normal, Elevated, High Risk, Critical
    data_source_code = Column(String(64), default="OSM-NE-SYNTH")

    districts = relationship("District", back_populates="state", cascade="all, delete-orphan")
    slices = relationship("GeographicalSlice", back_populates="state", cascade="all, delete-orphan")


class District(Base):
    __tablename__ = "districts"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(32), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    center_lat = Column(Float, nullable=False)
    center_lng = Column(Float, nullable=False)
    area_sq_km = Column(Float, default=0.0)
    population = Column(Integer, default=0)
    terrain_type = Column(String(64), default="Plains")  # Plains, Riverine, Foothills, High Altitude, Hilly
    boundary_geojson = Column(JSON, nullable=False)
    data_source_code = Column(String(64), default="OSM-NE-SYNTH")

    state = relationship("State", back_populates="districts")
    slices = relationship("GeographicalSlice", back_populates="district")


class GeographicalSlice(Base):
    __tablename__ = "geographical_slices"

    id = Column(Integer, primary_key=True, index=True)
    slice_id = Column(String(64), unique=True, nullable=False, index=True)  # e.g. AS-GRD-014, AS-HEX-008
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    district_id = Column(Integer, ForeignKey("districts.id"), nullable=True, index=True)
    slicing_method = Column(String(32), nullable=False, default="grid")  # grid, hexagonal, district, custom
    resolution = Column(Float, default=35.0)  # km for grid, H3 resolution level for hex
    operational_zone = Column(String(64), default="Zone-A")
    geometry_geojson = Column(JSON, nullable=False)
    centroid_lat = Column(Float, nullable=False)
    centroid_lng = Column(Float, nullable=False)
    area_sq_km = Column(Float, default=0.0)
    neighbors = Column(JSON, default=list)

    # Base vs Current dynamic status (preserved for reset & comparison)
    base_risk_score = Column(Float, default=0.15)
    risk_score = Column(Float, default=0.15)
    risk_level = Column(String(32), default="Low")  # Low, Moderate, High, Critical
    affected_percentage = Column(Float, default=0.0)
    impact_status = Column(String(32), default="Unaffected")  # Unaffected, Partially Affected, Fully Affected

    population_demand = Column(Integer, default=0)
    critical_demand = Column(Float, default=0.0)
    regular_demand = Column(Float, default=0.0)
    bulk_demand = Column(Float, default=0.0)
    available_stock = Column(Float, default=0.0)
    stock_coverage_days = Column(Float, default=7.0)

    nearest_warehouse_id = Column(Integer, ForeignKey("depots.id"), nullable=True)
    alternative_warehouse_id = Column(Integer, ForeignKey("depots.id"), nullable=True)
    base_connectivity = Column(String(32), default="Open")
    transport_connectivity = Column(String(32), default="Open")  # Open, Partially Disrupted, Disrupted, Cut Off
    delivery_status = Column(String(32), default="Scheduled")
    accessibility_status = Column(String(32), default="Accessible")
    impact_reason = Column(Text, default="")
    is_custom = Column(Boolean, default=False)
    data_classification = Column(String(32), default="synthetic")

    state = relationship("State", back_populates="slices")
    district = relationship("District", back_populates="slices")


class TransportNode(Base):
    __tablename__ = "transport_nodes"

    id = Column(Integer, primary_key=True, index=True)
    node_code = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    district_id = Column(Integer, ForeignKey("districts.id"), nullable=True)
    name = Column(String(150), nullable=False)
    node_type = Column(String(40), nullable=False)  # Junction, Bridge, Railhead, Airport, Helipad, RiverPort, Warehouse, Depot, RemotePost
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    elevation_m = Column(Float, default=100.0)
    weather_sensitive = Column(Boolean, default=False)
    air_drop_approved = Column(Boolean, default=False)
    data_classification = Column(String(32), default="synthetic")


class TransportSegment(Base):
    __tablename__ = "transport_segments"

    id = Column(Integer, primary_key=True, index=True)
    segment_id = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    start_node_id = Column(Integer, ForeignKey("transport_nodes.id"), nullable=False)
    end_node_id = Column(Integer, ForeignKey("transport_nodes.id"), nullable=False)
    start_location = Column(String(120), nullable=False)
    end_location = Column(String(120), nullable=False)
    road_type = Column(String(48), nullable=False)  # National Highway, State Highway, Border Road, Bridge, Railway, Waterway, Air Corridor, Helicopter Link
    transport_mode = Column(String(32), nullable=False)  # road, rail, water, air, helicopter
    is_bridge = Column(Boolean, default=False)
    length_km = Column(Float, nullable=False)
    base_travel_time_min = Column(Float, nullable=False)
    estimated_travel_time_min = Column(Float, nullable=False)
    max_payload_tons = Column(Float, default=20.0)
    geometry_geojson = Column(JSON, nullable=False)  # LineString

    base_accessibility = Column(Float, default=1.0)
    accessibility = Column(Float, default=1.0)  # 0.0 to 1.0
    base_risk_level = Column(String(32), default="Low")
    risk_level = Column(String(32), default="Low")
    disaster_intersection_status = Column(String(32), default="Clear")  # Clear, Intersected, Submerged, Landslide Risk
    base_status = Column(String(32), default="Open")
    current_status = Column(String(32), default="Open")  # Open, Partially Accessible, High Risk, Blocked, Unknown
    status_reason = Column(Text, default="")

    connected_slices = Column(JSON, default=list)
    connected_depots = Column(JSON, default=list)
    connected_destinations = Column(JSON, default=list)
    sub_segments = Column(JSON, default=list)  # granular sub-segments for route-segmentation inspection
    data_classification = Column(String(32), default="synthetic")


class Warehouse(Base):
    __tablename__ = "warehouses"

    id = Column(Integer, primary_key=True, index=True)
    warehouse_code = Column(String(64), unique=True, nullable=False)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    capacity_units = Column(Float, default=10000.0)
    operational_status = Column(String(32), default="Operational")
    data_classification = Column(String(32), default="synthetic")


class Depot(Base):
    __tablename__ = "depots"

    id = Column(Integer, primary_key=True, index=True)
    depot_id = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    district_id = Column(Integer, ForeignKey("districts.id"), nullable=True)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=True)
    node_id = Column(Integer, ForeignKey("transport_nodes.id"), nullable=True)
    name = Column(String(150), nullable=False)
    facility_type = Column(String(48), nullable=False)  # Regional Warehouse, Local Depot, Distribution Centre, Railhead, Airport, River Hub
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    storage_capacity = Column(Float, default=5000.0)
    current_stock = Column(Float, default=3000.0)
    reserved_stock = Column(Float, default=400.0)
    available_stock = Column(Float, default=2600.0)
    goods_categories = Column(JSON, default=list)
    operational_status = Column(String(32), default="Operational")  # Operational, Restricted, Disrupted, Offline
    base_status = Column(String(32), default="Operational")
    connected_routes = Column(JSON, default=list)
    serviceable_slices = Column(JSON, default=list)
    replenishment_status = Column(String(32), default="Adequate")
    data_classification = Column(String(32), default="synthetic")


class Destination(Base):
    __tablename__ = "destinations"

    id = Column(Integer, primary_key=True, index=True)
    destination_id = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    district_id = Column(Integer, ForeignKey("districts.id"), nullable=True)
    node_id = Column(Integer, ForeignKey("transport_nodes.id"), nullable=True)
    slice_id = Column(String(64), nullable=True, index=True)
    name = Column(String(150), nullable=False)
    destination_type = Column(String(48), default="Remote Post")  # Remote Post, Relief Camp, Civil Supply Hub, Medical Outpost
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    population_served = Column(Integer, default=2500)
    priority_tier = Column(String(32), default="High")  # Critical, High, Standard
    primary_depot_id = Column(String(64), nullable=True)
    alternative_depot_id = Column(String(64), nullable=True)
    helipad_available = Column(Boolean, default=False)
    waterway_access = Column(Boolean, default=False)
    air_drop_approved = Column(Boolean, default=False)
    connectivity_status = Column(String(32), default="Connected")  # Connected, Partially Disrupted, Disrupted, Cut Off
    fulfilment_pct = Column(Float, default=100.0)
    data_classification = Column(String(32), default="synthetic")


class Goods(Base):
    __tablename__ = "goods"

    id = Column(Integer, primary_key=True, index=True)
    sku = Column(String(64), unique=True, nullable=False)
    name = Column(String(120), nullable=False)
    category = Column(String(48), nullable=False)  # Food, Water, Medicine, Fuel, Equipment, Emergency Supplies, Other Essentials
    default_channel = Column(String(32), nullable=False)  # CRITICAL, REGULAR, BULK
    unit = Column(String(32), default="units")
    unit_weight_kg = Column(Float, default=1.0)
    unit_volume_m3 = Column(Float, default=0.01)


class Inventory(Base):
    __tablename__ = "inventory"

    id = Column(Integer, primary_key=True, index=True)
    depot_id = Column(Integer, ForeignKey("depots.id"), nullable=False, index=True)
    goods_id = Column(Integer, ForeignKey("goods.id"), nullable=True)
    category = Column(String(48), nullable=False)
    channel = Column(String(32), nullable=False)  # CRITICAL, REGULAR, BULK
    current_stock = Column(Float, default=0.0)
    reserved_stock = Column(Float, default=0.0)
    available_stock = Column(Float, default=0.0)
    incoming_qty = Column(Float, default=0.0)
    outgoing_qty = Column(Float, default=0.0)
    reorder_threshold = Column(Float, default=100.0)
    replenishment_status = Column(String(32), default="Adequate")
    last_updated = Column(DateTime, default=utc_now)


class Demand(Base):
    __tablename__ = "demands"

    id = Column(Integer, primary_key=True, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    district_id = Column(Integer, ForeignKey("districts.id"), nullable=True)
    slice_id = Column(String(64), nullable=False, index=True)
    destination_id = Column(String(64), nullable=False, index=True)
    category = Column(String(48), nullable=False)
    channel = Column(String(32), nullable=False)  # CRITICAL, REGULAR, BULK
    base_required_qty = Column(Float, default=0.0)
    required_qty = Column(Float, default=0.0)
    urgency_score = Column(Float, default=0.5)  # 0 to 1
    deadline_hours = Column(Float, default=24.0)
    weight_kg = Column(Float, default=100.0)
    volume_m3 = Column(Float, default=1.0)


class SupplyChannel(Base):
    __tablename__ = "supply_channels"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(32), unique=True, nullable=False)  # CRITICAL, REGULAR, BULK
    name = Column(String(64), nullable=False)
    description = Column(Text, default="")
    priority_weight = Column(Float, default=1.0)


class SupplyAllocation(Base):
    __tablename__ = "supply_allocations"

    id = Column(Integer, primary_key=True, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    simulation_run_id = Column(Integer, ForeignKey("simulation_runs.id"), nullable=True, index=True)
    destination_id = Column(String(64), nullable=False)
    slice_id = Column(String(64), nullable=False)
    depot_id = Column(String(64), nullable=False)
    channel = Column(String(32), nullable=False)  # CRITICAL, REGULAR, BULK
    category = Column(String(48), nullable=False)
    required_qty = Column(Float, default=0.0)
    available_qty = Column(Float, default=0.0)
    allocated_qty = Column(Float, default=0.0)
    shortage_qty = Column(Float, default=0.0)
    transport_mode = Column(String(32), default="road")
    is_revised = Column(Boolean, default=False)
    rationale = Column(Text, default="")


class Disaster(Base):
    __tablename__ = "disasters"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(48), unique=True, nullable=False)
    name = Column(String(100), nullable=False)
    applicable_states = Column(JSON, default=list)  # list of state codes where hazard is relevant
    default_radius_km = Column(Float, default=25.0)
    overlay_color = Column(String(32), default="#0EA5E9")
    description = Column(Text, default="")


class DisasterScenario(Base):
    __tablename__ = "disaster_scenarios"

    id = Column(Integer, primary_key=True, index=True)
    scenario_code = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    district_id = Column(Integer, ForeignKey("districts.id"), nullable=True)
    name = Column(String(160), nullable=False)
    disaster_type = Column(String(64), nullable=False)
    intensity = Column(Float, default=3.0)  # 1 to 5
    duration_hours = Column(Float, default=24.0)
    center_lat = Column(Float, nullable=True)
    center_lng = Column(Float, nullable=True)
    radius_km = Column(Float, default=25.0)
    polygon_geojson = Column(JSON, nullable=False)
    status = Column(String(32), default="Saved")  # Active, Paused, Reset, Saved
    is_synthetic = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utc_now)


class SimulationRun(Base):
    __tablename__ = "simulation_runs"

    id = Column(Integer, primary_key=True, index=True)
    run_code = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    scenario_id = Column(Integer, ForeignKey("disaster_scenarios.id"), nullable=True)
    scenario_name = Column(String(160), nullable=False)
    disaster_type = Column(String(64), nullable=False)
    intensity = Column(Float, default=3.0)
    status = Column(String(32), default="Running")  # Running, Paused, Completed, Reset
    progress_pct = Column(Float, default=100.0)
    affected_slices_count = Column(Integer, default=0)
    partially_affected_count = Column(Integer, default=0)
    fully_affected_count = Column(Integer, default=0)
    blocked_segments_count = Column(Integer, default=0)
    risky_segments_count = Column(Integer, default=0)
    affected_destinations_count = Column(Integer, default=0)
    before_metrics = Column(JSON, default=dict)
    after_metrics = Column(JSON, default=dict)
    impact_timeline = Column(JSON, default=list)
    created_at = Column(DateTime, default=utc_now)


class DisasterImpact(Base):
    __tablename__ = "disaster_impacts"

    id = Column(Integer, primary_key=True, index=True)
    simulation_run_id = Column(Integer, ForeignKey("simulation_runs.id"), nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    entity_type = Column(String(32), nullable=False)  # slice, segment, depot, destination
    entity_id = Column(String(64), nullable=False)
    impact_level = Column(String(32), nullable=False)  # Partially Affected, Fully Affected, Blocked, High Risk, Disrupted
    affected_pct = Column(Float, default=0.0)
    reason = Column(Text, default="")


class ShipmentRoute(Base):
    __tablename__ = "shipment_routes"

    id = Column(Integer, primary_key=True, index=True)
    route_code = Column(String(64), unique=True, nullable=False)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    simulation_run_id = Column(Integer, ForeignKey("simulation_runs.id"), nullable=True)
    origin_depot_id = Column(String(64), nullable=False)
    destination_id = Column(String(64), nullable=False)
    route_type = Column(String(32), default="original")  # original, alternative
    transport_modes = Column(JSON, default=list)
    segment_ids = Column(JSON, default=list)
    node_sequence = Column(JSON, default=list)
    geometry_geojson = Column(JSON, nullable=False)
    total_distance_km = Column(Float, default=0.0)
    estimated_time_min = Column(Float, default=0.0)
    feasible = Column(Boolean, default=True)
    explanation = Column(Text, default="")


class Shipment(Base):
    __tablename__ = "shipments"

    id = Column(Integer, primary_key=True, index=True)
    shipment_id = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    origin_depot_id = Column(String(64), nullable=False)
    destination_id = Column(String(64), nullable=False)
    assigned_slice_id = Column(String(64), nullable=False)
    goods_category = Column(String(48), nullable=False)
    supply_channel = Column(String(32), nullable=False)  # CRITICAL, REGULAR, BULK
    quantity = Column(Float, nullable=False)
    transport_mode = Column(String(48), nullable=False)
    assigned_route_code = Column(String(64), nullable=True)
    original_route_geojson = Column(JSON, default=dict)
    active_route_geojson = Column(JSON, default=dict)
    status = Column(String(32), default="Planned")  # Planned, Prepared, Dispatched, In transit, Delayed, Rerouted, Delivered, Cancelled
    packing_status = Column(String(32), default="Pending")  # Pending, Packed, Ready for Dispatch
    dispatch_readiness = Column(String(32), default="Awaiting Prep")
    vehicle_assignment = Column(String(64), default="4x4 Supply Truck")
    priority_level = Column(String(32), default="High")
    estimated_delivery_hours = Column(Float, default=6.0)
    delay_reason = Column(Text, default="")
    simulated_progress_pct = Column(Float, default=0.0)
    current_lat = Column(Float, nullable=True)
    current_lng = Column(Float, nullable=True)
    reverse_logistics_status = Column(String(48), default="None")  # None, Reusable Crates Pending, Empty Fleet Returning, Completed
    is_simulated_movement = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utc_now)


class AIRecommendation(Base):
    __tablename__ = "ai_recommendations"

    id = Column(Integer, primary_key=True, index=True)
    rec_code = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    simulation_run_id = Column(Integer, ForeignKey("simulation_runs.id"), nullable=True)
    title = Column(String(200), nullable=False)
    recommendation = Column(Text, nullable=False)
    reason = Column(Text, nullable=False)
    affected_slices = Column(JSON, default=list)
    suggested_depot = Column(String(100), nullable=False)
    suggested_route = Column(String(200), nullable=False)
    transport_mode = Column(String(64), nullable=False)
    expected_benefit = Column(Text, nullable=False)
    data_confidence = Column(Float, default=0.78)
    assumptions_or_gaps = Column(Text, default="")
    status = Column(String(32), default="Pending")  # Pending, Approved, Rejected, Modified
    operator_note = Column(Text, default="")
    created_at = Column(DateTime, default=utc_now)


class SupplierCountry(Base):
    __tablename__ = "supplier_countries"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(8), unique=True, nullable=False, index=True)  # BD, BT, CN, MM, NP
    name = Column(String(100), unique=True, nullable=False, index=True)
    center_lat = Column(Float, nullable=False)
    center_lng = Column(Float, nullable=False)
    bordering_states = Column(JSON, default=list)  # Verified bordering NE Indian state codes
    boundary_geojson = Column(JSON, nullable=False)
    normal_color = Column(String(32), default="#10B981")
    configured_status = Column(String(32), default="Normal")  # Normal, Simulated Interruption
    data_source = Column(String(160), default="Verified Border Topology (Synthetic Demo Supply)")
    last_updated = Column(DateTime, default=utc_now)


class BorderGateway(Base):
    __tablename__ = "border_gateways"

    id = Column(Integer, primary_key=True, index=True)
    gateway_code = Column(String(64), unique=True, nullable=False, index=True)
    name = Column(String(160), nullable=False)
    country_code = Column(String(8), nullable=False, index=True)
    country_name = Column(String(100), nullable=False)
    receiving_state_code = Column(String(8), nullable=False, index=True)
    corridor_name = Column(String(160), nullable=False)
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    geometry_geojson = Column(JSON, nullable=False)
    base_status = Column(String(32), default="Normal")
    current_status = Column(String(32), default="Normal")
    hazard_risk = Column(String(32), default="Low")
    hazard_notes = Column(Text, default="")
    data_source = Column(String(160), default="Synthetic Border Gateway Topology")
    last_updated = Column(DateTime, default=utc_now)


class CrossBorderSupplyDependency(Base):
    __tablename__ = "cross_border_dependencies"

    id = Column(Integer, primary_key=True, index=True)
    dependency_id = Column(String(64), unique=True, nullable=False, index=True)
    supplier_country = Column(String(100), nullable=False, index=True)
    receiving_state = Column(String(8), nullable=False, index=True)
    receiving_district = Column(String(120), nullable=False)
    receiving_slice = Column(String(64), nullable=True, index=True)
    product_name = Column(String(150), nullable=False, index=True)
    product_category = Column(String(64), nullable=False)
    supply_channel = Column(String(32), default="REGULAR")
    elevated_to_critical = Column(Boolean, default=False)

    supply_quantity = Column(Float, default=1000.0)
    supply_unit = Column(String(32), default="units")
    estimated_supply_share = Column(Float, default=50.0)
    replenishment_frequency_days = Column(Float, default=10.0)
    lead_time_days = Column(Float, default=4.0)

    current_stock = Column(Float, default=2000.0)
    reserved_stock = Column(Float, default=300.0)
    avg_daily_consumption = Column(Float, default=100.0)

    alternative_supplier = Column(String(150), default="Domestic Regional Buffer")
    domestic_alternative_depot = Column(String(64), default="AS-WH-GHY")
    import_gateway_or_corridor = Column(String(160), nullable=False)

    data_source = Column(String(160), default="DEMO DATA - Synthetic Sample Dependency")
    verification_status = Column(String(32), default="Synthetic Demo")
    is_synthetic = Column(Boolean, default=True)
    last_updated = Column(DateTime, default=utc_now)

    current_corridor_status = Column(String(32), default="Active")
    disruption_mode = Column(String(32), default="None")
    partial_reduction_pct = Column(Float, default=0.0)
    disruption_duration_days = Column(Float, default=0.0)
    replenishment_delay_days = Column(Float, default=0.0)


class CrossBorderBlockadeScenario(Base):
    __tablename__ = "cross_border_blockade_scenarios"

    id = Column(Integer, primary_key=True, index=True)
    scenario_code = Column(String(64), unique=True, nullable=False, index=True)
    country_name = Column(String(100), nullable=False, index=True)
    scope = Column(String(32), default="entire")
    target_filter = Column(String(160), default="")
    disruption_mode = Column(String(32), default="Full")
    partial_reduction_pct = Column(Float, default=100.0)
    duration_days = Column(Float, default=20.0)
    replenishment_delay_days = Column(Float, default=5.0)
    status = Column(String(32), default="Active")
    notes = Column(Text, default="")
    created_at = Column(DateTime, default=utc_now)


class PreemptiveProcurementPlan(Base):
    __tablename__ = "preemptive_procurement_plans"

    id = Column(Integer, primary_key=True, index=True)
    plan_code = Column(String(64), unique=True, nullable=False, index=True)
    dependency_id = Column(String(64), nullable=False, index=True)
    product_name = Column(String(150), nullable=False)
    receiving_state = Column(String(8), nullable=False)
    receiving_slice = Column(String(64), nullable=True)
    required_qty = Column(Float, default=0.0)
    available_alt_stock = Column(Float, default=0.0)
    recommended_source_depot = Column(String(100), nullable=False)
    transport_mode = Column(String(64), default="road")
    route_summary = Column(String(240), default="")
    expected_arrival_hours = Column(Float, default=12.0)
    remaining_shortage_risk = Column(String(32), default="Low")
    recommended_dispatch_window = Column(String(80), default="Immediate (within 24h)")
    priority_destinations = Column(JSON, default=list)
    status = Column(String(32), default="Pending")
    operator_note = Column(Text, default="")
    created_at = Column(DateTime, default=utc_now)


class SliceDemand(Base):
    __tablename__ = "slice_demands"

    id = Column(Integer, primary_key=True, index=True)
    slice_id = Column(String(64), nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    district_id = Column(Integer, ForeignKey("districts.id"), nullable=True)
    product_id = Column(Integer, ForeignKey("goods.id"), nullable=True)
    product_name = Column(String(150), nullable=False)
    channel = Column(String(32), nullable=False, index=True)  # CRITICAL, REGULAR, BULK
    base_required_qty = Column(Float, default=0.0)
    required_qty = Column(Float, default=0.0)
    forecast_daily_demand = Column(Float, default=10.0)
    urgency_score = Column(Float, default=0.5)
    deadline_hours = Column(Float, default=24.0)
    weight_kg = Column(Float, default=100.0)
    volume_m3 = Column(Float, default=1.0)
    priority = Column(String(32), default="Standard")  # Critical, High, Standard, Low
    scenario_id = Column(Integer, nullable=True)


class SliceInventory(Base):
    __tablename__ = "slice_inventories"

    id = Column(Integer, primary_key=True, index=True)
    slice_id = Column(String(64), nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    channel = Column(String(32), nullable=False, index=True)  # CRITICAL, REGULAR, BULK
    base_available_qty = Column(Float, default=0.0)
    available_qty = Column(Float, default=0.0)
    reserved_qty = Column(Float, default=0.0)
    allocated_qty = Column(Float, default=0.0)
    shortage_qty = Column(Float, default=0.0)
    stock_coverage_days = Column(Float, default=5.0)
    storage_capacity = Column(Float, default=1500.0)
    transport_capacity = Column(Float, default=800.0)
    priority = Column(String(32), default="Standard")
    source_depot_id = Column(String(64), nullable=True)
    alternative_depot_id = Column(String(64), nullable=True)
    original_route = Column(String(240), default="")
    revised_route = Column(String(240), default="")
    estimated_delivery_min = Column(Float, default=120.0)
    delivery_status = Column(String(32), default="Scheduled")  # Scheduled, Sufficient, High Demand, Shortage, Rerouted, Allocated
    recommended_action = Column(Text, default="")
    rationale = Column(Text, default="")
    scenario_id = Column(Integer, nullable=True)


class StateSupplySummary(Base):
    __tablename__ = "state_supply_summaries"

    id = Column(Integer, primary_key=True, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    channel = Column(String(32), nullable=False)  # CRITICAL, REGULAR, BULK
    required_slices = Column(Integer, default=0)
    shortage_slices = Column(Integer, default=0)
    sufficient_slices = Column(Integer, default=0)
    total_demand = Column(Float, default=0.0)
    total_available = Column(Float, default=0.0)
    total_allocated = Column(Float, default=0.0)
    total_shortage = Column(Float, default=0.0)
    active_deliveries = Column(Integer, default=0)
    status = Column(String(32), default="Normal")  # Normal, Watch, Shortage
    updated_at = Column(DateTime, default=utc_now)


class PostStockReport(Base):
    __tablename__ = "post_stock_reports"

    id = Column(Integer, primary_key=True, index=True)
    report_id = Column(String(64), unique=True, nullable=False, index=True)
    state_code = Column(String(8), nullable=False, index=True)
    post_id = Column(String(64), nullable=False, index=True)
    post_name = Column(String(150), nullable=False)
    category = Column(String(32), default="critical")  # critical, bulk, routine
    reported_stock = Column(Float, nullable=False)
    daily_consumption = Column(Float, default=35.0)
    reported_at = Column(DateTime, default=utc_now)
    synced = Column(Boolean, default=True)


class DisasterDamageAssessment(Base):
    __tablename__ = "disaster_damage_assessments"

    id = Column(Integer, primary_key=True, index=True)
    assessment_code = Column(String(64), unique=True, nullable=False, index=True)
    state_id = Column(Integer, ForeignKey("states.id"), nullable=False, index=True)
    scenario_code = Column(String(64), nullable=True, index=True)
    disaster_type = Column(String(64), nullable=False)
    data_mode = Column(String(32), default="Simulated")  # Simulated, User-Entered, Observed

    total_area_sq_km = Column(Float, default=0.0)
    infrastructure_damage_pct = Column(Float, default=0.0)
    affected_population = Column(Integer, default=0)
    damaged_buildings = Column(Integer, default=0)
    road_damage_pct = Column(Float, default=0.0)
    bridge_damage_count = Column(Integer, default=0)
    hospital_disruption_pct = Column(Float, default=0.0)
    healthcare_damage_pct = Column(Float, default=0.0)
    electricity_disruption_pct = Column(Float, default=0.0)
    water_disruption_pct = Column(Float, default=0.0)
    agriculture_loss_pct = Column(Float, default=0.0)
    food_disruption_pct = Column(Float, default=0.0)
    transport_accessibility_pct = Column(Float, default=100.0)
    affected_remote_posts = Column(Integer, default=0)
    duration_hours = Column(Float, default=24.0)

    weighted_score = Column(Float, default=0.0)
    overall_impact_tier = Column(String(24), default="Low")  # Low, Moderate, High, Severe, Extreme
    weights_config = Column(JSON, default=dict)
    missing_fields = Column(JSON, default=list)
    previous_allocation = Column(JSON, default=dict)
    current_allocation = Column(JSON, default=dict)
    allocation_change_reason = Column(Text, default="")
    created_at = Column(DateTime, default=utc_now)


class ProductClassificationOverride(Base):
    __tablename__ = "product_classification_overrides"

    id = Column(Integer, primary_key=True, index=True)
    state_code = Column(String(8), nullable=False, index=True)
    product_name = Column(String(120), nullable=False, index=True)
    channel = Column(String(32), nullable=False, default="CRITICAL")  # CRITICAL, REGULAR, BULK
    urgency = Column(String(32), nullable=False, default="HIGH")  # EMERGENCY, HIGH, STANDARD, LOW
    updated_by = Column(String(64), default="Ops Administrator")
    reason = Column(Text, default="Operator classification override")
    updated_at = Column(DateTime, default=utc_now)


class AdvancePreparationPlan(Base):
    __tablename__ = "advance_preparation_plans"

    id = Column(Integer, primary_key=True, index=True)
    plan_code = Column(String(64), unique=True, nullable=False, index=True)
    state_code = Column(String(8), nullable=False, index=True)
    scenario_summary = Column(String(240), nullable=False)
    status = Column(String(32), default="Draft")  # Draft, Approved, Modified
    payload_json = Column(JSON, default=dict)
    operator_note = Column(Text, default="")
    created_at = Column(DateTime, default=utc_now)
