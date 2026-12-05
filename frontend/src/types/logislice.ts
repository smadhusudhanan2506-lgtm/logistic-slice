export type NavPage =
  | 'overview'
  | 'state_ops'
  | 'live_map'
  | 'slicing'
  | 'simulator'
  | 'supply_chain'
  | 'transportation'
  | 'inventory'
  | 'ai_centre'
  | 'shipments'
  | 'reports'
  | 'settings'
  | 'cross_border_intel'
  | 'intl_map'
  | 'dependency_analysis'
  | 'blockade_sim'
  | 'upcoming_shortages'
  | 'preemptive_positioning'
  | 'regional_supply'
  | 'capacity_slicing'
  | 'test_cases';

export type SupplyMapMode = 'default' | 'critical' | 'regular' | 'bulk' | 'combined';

export type BasemapType = 'satellite' | 'terrain' | 'street';

export type MapToolMode =
  | 'inspect'
  | 'measure'
  | 'draw_disaster'
  | 'draw_slice'
  | 'route_inspect';

export interface StateCard {
  id: number;
  code: string;
  name: string;
  capital: string;
  center_lat: number;
  center_lng: number;
  operational_status: string;
  active_disaster_count: number;
  total_slices: number;
  affected_slices: number;
  blocked_or_risky_segments: number;
  active_shipments: number;
  fulfilment_pct: number;
  affected_destinations: number;
  default_scenario_type: string;
  boundary_geojson: GeoJSONGeometry;
}

export interface GeoJSONGeometry {
  type: string;
  coordinates: any;
}

export interface DistrictItem {
  id: number;
  code: string;
  name: string;
  center_lat: number;
  center_lng: number;
  area_sq_km: number;
  population: number;
  terrain_type: string;
  boundary_geojson: GeoJSONGeometry;
}

export interface SliceItem {
  id: number;
  slice_id: string;
  district_id: number | null;
  district_name: string;
  slicing_method: string;
  resolution: number;
  operational_zone: string;
  geometry_geojson: GeoJSONGeometry;
  centroid_lat: number;
  centroid_lng: number;
  area_sq_km: number;
  neighbors: string[];
  risk_score: number;
  risk_level: string;
  affected_percentage: number;
  impact_status: string;
  population_demand: number;
  critical_demand: number;
  regular_demand: number;
  bulk_demand: number;
  available_stock: number;
  stock_coverage_days: number;
  primary_depot_id: string | null;
  primary_depot_name: string | null;
  alternative_depot_id: string | null;
  alternative_depot_name: string | null;
  transport_connectivity: string;
  delivery_status: string;
  accessibility_status: string;
  impact_reason: string;
  is_custom: boolean;
  data_classification: string;
}

export interface TransportNodeItem {
  id: number;
  node_code: string;
  name: string;
  node_type: string;
  lat: number;
  lng: number;
  elevation_m: number;
  air_drop_approved: boolean;
}

export interface SubSegment {
  sub_id: string;
  label: string;
  length_km: number;
  status: string;
  coords: number[][];
}

export interface TransportSegmentItem {
  segment_id: string;
  name: string;
  start_location: string;
  end_location: string;
  road_type: string;
  transport_mode: string;
  is_bridge: boolean;
  length_km: number;
  base_travel_time_min: number;
  estimated_travel_time_min: number;
  max_payload_tons: number;
  geometry_geojson: GeoJSONGeometry;
  accessibility: number;
  risk_level: string;
  disaster_intersection_status: string;
  current_status: string;
  status_reason: string;
  connected_slices: string[];
  connected_depots: string[];
  connected_destinations: string[];
  sub_segments: SubSegment[];
}

export interface DepotItem {
  id: number;
  depot_id: string;
  name: string;
  facility_type: string;
  lat: number;
  lng: number;
  storage_capacity: number;
  current_stock: number;
  reserved_stock: number;
  available_stock: number;
  goods_categories: string[];
  operational_status: string;
  replenishment_status: string;
  data_classification: string;
}

export interface DestinationItem {
  id: number;
  destination_id: string;
  name: string;
  destination_type: string;
  slice_id: string | null;
  lat: number;
  lng: number;
  population_served: number;
  priority_tier: string;
  primary_depot_id: string | null;
  alternative_depot_id: string | null;
  helipad_available: boolean;
  waterway_access: boolean;
  air_drop_approved: boolean;
  connectivity_status: string;
  fulfilment_pct: number;
  data_classification: string;
}

export interface ShipmentItem {
  shipment_id: string;
  origin_depot_id: string;
  destination_id: string;
  assigned_slice_id: string;
  goods_category: string;
  supply_channel: string;
  quantity: number;
  transport_mode: string;
  assigned_route_code?: string;
  original_route_geojson?: GeoJSONGeometry;
  active_route_geojson: GeoJSONGeometry;
  status: string;
  packing_status: string;
  dispatch_readiness: string;
  vehicle_assignment: string;
  priority_level?: string;
  estimated_delivery_hours: number;
  delay_reason: string;
  simulated_progress_pct: number;
  current_lat: number | null;
  current_lng: number | null;
  reverse_logistics_status: string;
  is_simulated_movement: boolean;
  created_at?: string;
}

export interface RouteItem {
  route_code: string;
  origin_depot_id: string;
  destination_id: string;
  route_type: string;
  transport_modes: string[];
  segment_ids: string[];
  node_sequence: string[];
  geometry_geojson: GeoJSONGeometry;
  total_distance_km: number;
  estimated_time_min: number;
  explanation: string;
}

export interface ChannelSummary {
  channel: string;
  required: number;
  available: number;
  allocated: number;
  shortage: number;
}

export interface AIRecommendationItem {
  rec_code: string;
  title: string;
  recommendation: string;
  reason: string;
  affected_slices: string[];
  suggested_depot: string;
  suggested_route: string;
  transport_mode: string;
  expected_benefit: string;
  data_confidence: number;
  assumptions_or_gaps: string;
  status: string;
  operator_note: string;
}

export interface StateWorkspaceData {
  state: {
    id: number;
    code: string;
    name: string;
    capital: string;
    center_lat: number;
    center_lng: number;
    default_zoom: number;
    area_sq_km: number;
    primary_hazards: string[];
    default_scenario_type: string;
    boundary_geojson: GeoJSONGeometry;
    operational_status: string;
  };
  districts: DistrictItem[];
  slices: SliceItem[];
  nodes: TransportNodeItem[];
  segments: TransportSegmentItem[];
  depots: DepotItem[];
  destinations: DestinationItem[];
  shipments: ShipmentItem[];
  routes: RouteItem[];
  active_scenarios: any[];
  saved_scenarios: any[];
  latest_simulation: any | null;
  channels: ChannelSummary[];
  allocations: any[];
  recommendations: AIRecommendationItem[];
  data_sources: any[];
  slice_supply?: any;
}

export interface MapLayersVisibility {
  stateBoundaries: boolean;
  districtBoundaries: boolean;
  geographicalSlices: boolean;
  disasterZones: boolean;
  riskZones: boolean;
  roadNetworks: boolean;
  roadSegments: boolean;
  bridges: boolean;
  railways: boolean;
  waterways: boolean;
  warehouses: boolean;
  regionalDepots: boolean;
  airports: boolean;
  remotePosts: boolean;
  supplyDestinations: boolean;
  originalRoutes: boolean;
  alternativeRoutes: boolean;
  shipmentMovement: boolean;
}
