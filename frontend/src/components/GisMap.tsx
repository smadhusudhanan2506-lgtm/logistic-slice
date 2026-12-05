import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  Popup,
  ScaleControl,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import * as turf from '@turf/turf';
import {
  Check,
  Compass,
  Flame,
  Layers,
  Maximize2,
  Minimize2,
  MousePointer,
  PenTool,
  RotateCcw,
  Ruler,
  Scissors,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';
import { BasemapType, MapLayersVisibility } from '../types/logislice';
import { buildFloodGeometry } from '../utils/hazardGeometry';
import {
  DIGITAL_TWIN_HUBS,
  DIGITAL_TWIN_RAILWAYS,
  DIGITAL_TWIN_RIVERS,
  DIGITAL_TWIN_ROADS,
  MID_INDIA_ROADS,
} from '../data/digitalTwinRoads';
import {
  buildTightHazardPolygons,
  computeSafeAvoidanceRoutes,
  splitRoadByHazards,
} from '../utils/hazardRoadClipper';
import { HazardCanvasOverlay } from './HazardCanvasOverlay';

// Fix default Leaflet marker icon paths in Vite
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const createDotIcon = (color: string, label: string, size = 14) =>
  L.divIcon({
    className: 'custom-gis-marker',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2px solid #0B1120;box-shadow:0 0 8px ${color};color:#fff;font-size:8px;font-weight:700;">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });

const BASEMAP_URLS: Record<BasemapType, { url: string; attribution: string; label: string }> = {
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri World Imagery',
    label: 'Satellite',
  },
  terrain: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenTopoMap',
    label: 'Terrain',
  },
  street: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    label: 'Street',
  },
};

const LAYER_META: { key: keyof MapLayersVisibility; label: string }[] = [
  { key: 'stateBoundaries', label: '1. State Boundaries' },
  { key: 'districtBoundaries', label: '2. District Boundaries' },
  { key: 'geographicalSlices', label: '3. Geographical Slices' },
  { key: 'disasterZones', label: '4. Disaster Zones' },
  { key: 'riskZones', label: '5. Risk Zones' },
  { key: 'roadNetworks', label: '6. Road Networks' },
  { key: 'roadSegments', label: '7. Road Segments' },
  { key: 'bridges', label: '8. Bridges' },
  { key: 'railways', label: '9. Railways' },
  { key: 'waterways', label: '10. Waterways' },
  { key: 'warehouses', label: '11. Warehouses' },
  { key: 'regionalDepots', label: '12. Regional Depots' },
  { key: 'airports', label: '13. Airports & Airstrips' },
  { key: 'remotePosts', label: '14. Remote Posts' },
  { key: 'supplyDestinations', label: '15. Supply Destinations' },
  { key: 'originalRoutes', label: '16. Original Supply Routes' },
  { key: 'alternativeRoutes', label: '17. Alternative Routes' },
  { key: 'shipmentMovement', label: '18. Shipment Movement' },
];

const toLatLngRing = (coords: number[][]): [number, number][] =>
  coords.map((c) => [c[1], c[0]]);

const toLatLngLine = (coords: number[][]): [number, number][] =>
  coords.map((c) => [c[1], c[0]]);

const MapController: React.FC<{
  onMapReady: (map: L.Map) => void;
  onMapClick: (lat: number, lng: number) => void;
}> = ({ onMapReady, onMapClick }) => {
  const map = useMap();
  const { mapFocusCoords } = useLogiSliceStore();

  useEffect(() => {
    onMapReady(map);
  }, [map, onMapReady]);

  useEffect(() => {
    if (mapFocusCoords) {
      map.flyTo([mapFocusCoords.lat, mapFocusCoords.lng], mapFocusCoords.zoom ?? map.getZoom(), {
        duration: 0.7,
      });
    }
  }, [mapFocusCoords, map]);

  useMapEvents({
    click(e) {
      onMapClick(e.latlng.lat, e.latlng.lng);
    },
  });

  return null;
};

export const GisMap: React.FC<{
  heightClass?: string;
  compact?: boolean;
  hideLegend?: boolean;
  hideMiniMap?: boolean;
  simulatorHudMode?: 'flood' | 'landslide' | 'earthquake';
}> = ({
  heightClass = 'h-full',
  compact = false,
  hideLegend = false,
  hideMiniMap = false,
  simulatorHudMode,
}) => {
  const {
    workspace,
    selectedStateCode,
    basemap,
    setBasemap,
    toolMode,
    setToolMode,
    supplyMapMode,
    setSupplyMapMode,
    showSupplyMovement,
    setShowSupplyMovement,
    sliceShortageFilter,
    setSliceShortageFilter,
    layers,
    toggleLayer,
    setAllLayers,
    inspected,
    setInspected,
    routeSegmentationMode,
    setRouteSegmentationMode,
    highlightedShipmentId,
    simAnimProgress,
    refreshWorkspace,
    notify,
  } = useLogiSliceStore();

  const mapRef = useRef<L.Map | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [showLayers, setShowLayers] = useState(false);
  const [showLegend, setShowLegend] = useState(!compact);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Interactive drawing & measurement state
  const [drawPoints, setDrawPoints] = useState<[number, number][]>([]);
  const [drawDisasterType, setDrawDisasterType] = useState<string>('Flood');
  const [drawRadiusKm, setDrawRadiusKm] = useState<number>(30);
  const [drawIntensity, setDrawIntensity] = useState<number>(4.0);
  const [customSliceName, setCustomSliceName] = useState<string>('Custom Relief Sector');

  useEffect(() => {
    if (workspace?.state?.default_scenario_type) {
      setDrawDisasterType(workspace.state.default_scenario_type);
    }
  }, [workspace?.state?.code]);

  const measureStats = useMemo(() => {
    if (toolMode !== 'measure' || drawPoints.length < 2) return null;
    const line = turf.lineString(drawPoints.map((p) => [p[1], p[0]]));
    const distKm = turf.length(line, { units: 'kilometers' });
    let areaKm2 = 0;
    if (drawPoints.length >= 3) {
      const poly = turf.polygon([[...drawPoints.map((p) => [p[1], p[0]]), [drawPoints[0][1], drawPoints[0][0]]]]);
      areaKm2 = turf.area(poly) / 1_000_000;
    }
    return { distKm: distKm.toFixed(2), areaKm2: areaKm2.toFixed(2) };
  }, [toolMode, drawPoints]);

  const handleMapClick = async (lat: number, lng: number) => {
    if (toolMode === 'measure' || toolMode === 'draw_disaster' || toolMode === 'draw_slice') {
      setDrawPoints((prev) => [...prev, [lat, lng]]);
    }
  };

  const handleApplyDrawnDisaster = async () => {
    if (drawPoints.length === 0) return;
    try {
      let payload: any = {
        disaster_type: drawDisasterType,
        intensity: drawIntensity,
        radius_km: drawRadiusKm,
        scenario_name: `Map-Drawn ${drawDisasterType} (${selectedStateCode})`,
      };
      if (drawPoints.length >= 3) {
        const ring = [...drawPoints.map((p) => [p[1], p[0]]), [drawPoints[0][1], drawPoints[0][0]]];
        payload.polygon_geojson = { type: 'Polygon', coordinates: [ring] };
      } else {
        payload.center_lat = drawPoints[0][0];
        payload.center_lng = drawPoints[0][1];
      }
      const res = await api.simulateDisaster(selectedStateCode, payload);
      setDrawPoints([]);
      setToolMode('inspect');
      await refreshWorkspace();
      notify(
        `Simulated ${drawDisasterType}: ${res.affected_slices_count} slices & ${res.blocked_segments_count} segments impacted.`
      );
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleCreateDrawnSlice = async () => {
    if (drawPoints.length < 3) {
      notify('Click at least 3 points on the map to form a custom slice polygon.');
      return;
    }
    try {
      const ring = [...drawPoints.map((p) => [p[1], p[0]]), [drawPoints[0][1], drawPoints[0][0]]];
      const res = await api.createCustomSlice(selectedStateCode, customSliceName, {
        type: 'Polygon',
        coordinates: [ring],
      });
      setDrawPoints([]);
      setToolMode('inspect');
      await refreshWorkspace();
      setInspected({ kind: 'slice', id: res.slice_id });
      notify(`Created custom slice ${res.slice_id} (${res.area_sq_km} km²).`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  const resetView = () => {
    if (mapRef.current && workspace) {
      mapRef.current.flyTo(
        [workspace.state.center_lat, workspace.state.center_lng],
        workspace.state.default_zoom,
        { duration: 0.6 }
      );
    }
  };

  const activeRoadFilterRegion = workspace?.state?.code;

  const tightHazardPolys = useMemo(
    () => buildTightHazardPolygons(workspace?.active_scenarios || []),
    [workspace?.active_scenarios]
  );

  const safeAvoidanceRoutes = useMemo(() => {
    if (!workspace?.active_scenarios?.length || !activeRoadFilterRegion) return [];
    const stRoads = DIGITAL_TWIN_ROADS.filter((rd) => rd.region === activeRoadFilterRegion);
    const stHubs = DIGITAL_TWIN_HUBS.filter((h) => h.region === activeRoadFilterRegion);
    return computeSafeAvoidanceRoutes(
      stRoads,
      stHubs,
      workspace.active_scenarios,
      workspace.depots || [],
      workspace.destinations || []
    );
  }, [activeRoadFilterRegion, workspace?.active_scenarios, workspace?.depots, workspace?.destinations]);

  if (!workspace) {
    return (
      <div className="flex items-center justify-center h-full bg-[#090E1A] text-slate-400 text-xs">
        Loading GIS workspace...
      </div>
    );
  }

  const sliceSupplyMap = useMemo(() => {
    const map: Record<string, any> = {};
    (workspace?.slice_supply?.slices || []).forEach((item: any) => {
      map[item.slice_id] = item;
    });
    return map;
  }, [workspace?.slice_supply]);

  const getSliceStyle = (sl: any) => {
    const isSelected = inspected?.kind === 'slice' && inspected.id === sl.slice_id;

    // Supply Slicing Map Modes (Mode 1-4)
    if (supplyMapMode !== 'default') {
      const sInfo = sliceSupplyMap[sl.slice_id];
      if (!sInfo) {
        return { color: '#64748B', weight: 1, fillColor: '#64748B', fillOpacity: 0.14 };
      }
      if (supplyMapMode === 'combined') {
        const hasShortage = ['CRITICAL', 'REGULAR', 'BULK'].some(
          (ch) => sInfo.channels?.[ch]?.delivery_status === 'Shortage'
        );
        const borderCol = isSelected ? '#FFFFFF' : hasShortage ? '#EF4444' : '#6366F1';
        return {
          color: borderCol,
          weight: isSelected ? 2.8 : 1.4,
          fillColor: hasShortage ? '#F97316' : '#3B82F6',
          fillOpacity: hasShortage ? 0.22 : 0.12,
        };
      }
      const chKey = supplyMapMode.toUpperCase();
      const chData = sInfo.channels?.[chKey];
      if (!chData) {
        return {
          color: isSelected ? '#FFFFFF' : '#475569',
          weight: isSelected ? 2.2 : 0.9,
          fillColor: '#64748B',
          fillOpacity: 0.12,
        };
      }
      const st = chData.delivery_status;
      const color =
        st === 'Shortage' ? '#EF4444' : st === 'High Demand' ? '#F97316' : '#10B981';
      return {
        color: isSelected ? '#FFFFFF' : color,
        weight: isSelected ? 2.8 : 1.4,
        fillColor: color,
        fillOpacity: st === 'Shortage' ? 0.36 : st === 'High Demand' ? 0.26 : 0.2,
      };
    }

    let color = '#3B82F6';
    let fillOpacity = 0.08;
    if (sl.impact_status === 'Fully Affected') {
      color = '#EF4444';
      fillOpacity = 0.32;
    } else if (sl.impact_status === 'Partially Affected') {
      color = '#F97316';
      fillOpacity = 0.24;
    } else if (sl.is_custom) {
      color = '#8B5CF6';
      fillOpacity = 0.2;
    } else if (sl.risk_level === 'Moderate') {
      color = '#EAB308';
      fillOpacity = 0.16;
    }
    return {
      color: isSelected ? '#FFFFFF' : color,
      weight: isSelected ? 2.5 : 1.1,
      fillColor: color,
      fillOpacity: isSelected ? Math.min(0.45, fillOpacity + 0.12) : fillOpacity,
    };
  };

  const getSegmentColor = (sg: any) => {
    if (sg.current_status === 'Blocked') return '#EF4444'; // Critical hazard disruption
    if (sg.transport_mode === 'rail') return '#60A5FA';
    if (sg.transport_mode === 'water') return '#06B6D4';
    if (sg.transport_mode === 'air' || sg.transport_mode === 'helicopter') return '#7DD3FC';
    return '#38BDF8'; // Electric Digital Twin Blue for ALL normal/open roads
  };

  const getDisasterColor = (dtype: string) => {
    if (dtype === 'Flood') return '#0EA5E9';
    if (dtype === 'Landslide') return '#F97316';
    if (dtype === 'Earthquake') return '#EF4444';
    if (dtype === 'Heavy Rainfall') return '#38BDF8';
    if (dtype === 'Cyclone') return '#8B5CF6';
    if (dtype === 'Snowfall or Severe Weather') return '#93C5FD';
    if (dtype === 'Riot / Civil Unrest') return '#F59E0B';
    return '#EAB308';
  };

  return (
    <div ref={containerRef} className={`relative w-full ${heightClass} bg-[#090E1A] overflow-hidden`}>
      {/* Top-Left Live Satellite / Basemap & Simulation HUD Strip (Hidden inside Disaster Simulator where top bar owns header) */}
      {!simulatorHudMode && (
        <div className="absolute top-3 left-3 z-[450] flex flex-wrap items-center gap-2 pointer-events-none">
          <div className="px-3 py-1.5 rounded-full bg-[#0B1120]/80 backdrop-blur-md border border-white/15 text-xs font-semibold text-white shadow-xl pointer-events-auto flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_#34D399]" />
            <span>Live {BASEMAP_URLS[basemap].label} View</span>
            <span className="text-slate-400 font-normal">·</span>
            <span className="text-sky-300 font-bold">
              {workspace.state.name} ({workspace.state.code})
            </span>
          </div>
          <div className="hidden sm:flex px-2.5 py-1.5 rounded-full bg-[#0B1120]/75 backdrop-blur-md border border-amber-400/35 text-amber-300 text-[11px] font-semibold pointer-events-auto shadow-lg">
            SIMULATION MODE · SYNTHETIC SAMPLE GIS
          </div>
        </div>
      )}

      {/* Vertical Tactical Zoom & Navigation Stack (Adapts position smoothly inside Simulator modes) */}
      <div
        className={`absolute z-[470] flex flex-col gap-1 bg-[#0B1120]/85 backdrop-blur-md border border-white/15 rounded-xl p-1 shadow-2xl ${
          simulatorHudMode === 'landslide'
            ? 'left-3 top-3'
            : simulatorHudMode === 'earthquake'
            ? 'left-[308px] top-3'
            : simulatorHudMode === 'flood'
            ? 'right-3 bottom-3'
            : 'left-3 top-14'
        }`}
      >
        <button
          onClick={() => mapRef.current?.zoomIn()}
          title="Zoom In"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          onClick={() => mapRef.current?.zoomOut()}
          title="Zoom Out"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <div className="h-px bg-white/10 mx-1" />
        <button
          onClick={resetView}
          title="Recenter on State"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-sky-300 hover:bg-white/10 hover:text-white transition-colors"
        >
          <Compass className="w-4 h-4" />
        </button>
        {!simulatorHudMode && (
          <button
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Top-Right Basemap & Tool Controls (Hidden in simulatorHudMode so Simulation Controls sit cleanly) */}
      {!simulatorHudMode && (
        <div className="absolute top-3 right-3 z-[450] flex flex-col items-end gap-2">
          <div className="flex items-center gap-1 bg-[#0B1120]/82 backdrop-blur-md border border-white/15 rounded-xl p-1 shadow-2xl">
            {(['satellite', 'terrain', 'street'] as BasemapType[]).map((bm) => (
              <button
                key={bm}
                onClick={() => setBasemap(bm)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  basemap === bm
                    ? 'bg-blue-600 text-white shadow-[0_0_12px_rgba(37,99,235,0.5)]'
                    : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                {BASEMAP_URLS[bm].label}
              </button>
            ))}
          </div>

          {/* GIS Tool Bar */}
          <div className="flex items-center gap-1 bg-[#0B1120]/82 backdrop-blur-md border border-white/15 rounded-xl p-1 shadow-2xl">
          <ToolBtn
            active={toolMode === 'inspect'}
            onClick={() => {
              setToolMode('inspect');
              setDrawPoints([]);
            }}
            title="Inspect & Select Slices / Segments"
            icon={<MousePointer className="w-3.5 h-3.5" />}
          />
          <ToolBtn
            active={toolMode === 'draw_disaster'}
            onClick={() => {
              setToolMode('draw_disaster');
              setDrawPoints([]);
            }}
            title="Draw Disaster Zone on Map"
            icon={<Flame className="w-3.5 h-3.5 text-orange-400" />}
          />
          <ToolBtn
            active={toolMode === 'draw_slice'}
            onClick={() => {
              setToolMode('draw_slice');
              setDrawPoints([]);
            }}
            title="Draw Custom Operational Slice"
            icon={<PenTool className="w-3.5 h-3.5 text-violet-400" />}
          />
          <ToolBtn
            active={toolMode === 'measure'}
            onClick={() => {
              setToolMode('measure');
              setDrawPoints([]);
            }}
            title="Measure Distance & Area"
            icon={<Ruler className="w-3.5 h-3.5 text-cyan-400" />}
          />
          <ToolBtn
            active={routeSegmentationMode}
            onClick={() => setRouteSegmentationMode(!routeSegmentationMode)}
            title="Toggle Route-Segmentation Visual Mode"
            icon={<Scissors className="w-3.5 h-3.5 text-emerald-400" />}
          />
          <div className="w-px h-4 bg-white/15 mx-0.5" />
          <ToolBtn
            active={showLayers}
            onClick={() => setShowLayers((v) => !v)}
            title="Toggle Map Layers (18 Layers)"
            icon={<Layers className="w-3.5 h-3.5" />}
          />
          <ToolBtn
            active={false}
            onClick={resetView}
            title="Reset Map View"
            icon={<RotateCcw className="w-3.5 h-3.5" />}
          />
        </div>

        {/* 18-Layer Control Popover */}
        {showLayers && (
          <div className="w-64 bg-[#0B1120]/90 backdrop-blur-md border border-white/15 rounded-xl p-3 shadow-2xl text-xs">
            <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-white/10">
              <span className="font-semibold text-white">Map Layers (18)</span>
              <div className="flex gap-2 text-[10px]">
                <button onClick={() => setAllLayers(true)} className="text-blue-400 hover:underline">
                  All On
                </button>
                <button onClick={() => setAllLayers(false)} className="text-slate-400 hover:underline">
                  Clear
                </button>
              </div>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1 pr-1">
              {LAYER_META.map((lm) => (
                <label
                  key={lm.key}
                  className="flex items-center justify-between py-1 px-1.5 rounded hover:bg-white/5 cursor-pointer"
                >
                  <span className="text-slate-200 text-[11px]">{lm.label}</span>
                  <input
                    type="checkbox"
                    checked={layers[lm.key]}
                    onChange={() => toggleLayer(lm.key)}
                    className="accent-violet-500 rounded"
                  />
                </label>
              ))}
            </div>
          </div>
        )}
        </div>
      )}

      {/* Interactive Tool Floating Bar (Measure / Draw Disaster / Draw Slice) */}
      {(toolMode === 'measure' || toolMode === 'draw_disaster' || toolMode === 'draw_slice') && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[450] bg-[#111827]/95 border border-violet-500/50 rounded-xl px-4 py-2.5 shadow-2xl flex flex-wrap items-center gap-3 text-xs">
          {toolMode === 'measure' && (
            <>
              <span className="text-cyan-300 font-semibold">Measurement Tool:</span>
              <span className="text-slate-300">
                Click points on map ({drawPoints.length} pts)
                {measureStats && ` · Length: ${measureStats.distKm} km · Area: ${measureStats.areaKm2} km²`}
              </span>
              <button
                onClick={() => setDrawPoints([])}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                Clear
              </button>
            </>
          )}

          {toolMode === 'draw_disaster' && (
            <>
              <span className="text-orange-300 font-semibold">Disaster Draw Mode:</span>
              <select
                value={drawDisasterType}
                onChange={(e) => setDrawDisasterType(e.target.value)}
                className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white"
              >
                {(workspace.state.primary_hazards || ['Flood', 'Landslide', 'Earthquake']).map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-slate-300">
                Radius km:
                <input
                  type="number"
                  min={10}
                  max={80}
                  value={drawRadiusKm}
                  onChange={(e) => setDrawRadiusKm(Number(e.target.value))}
                  className="w-14 bg-[#182235] border border-[#263248] rounded px-1.5 py-0.5 text-white"
                />
              </label>
              <label className="flex items-center gap-1 text-slate-300">
                Intensity:
                <input
                  type="number"
                  min={1}
                  max={5}
                  step={0.5}
                  value={drawIntensity}
                  onChange={(e) => setDrawIntensity(Number(e.target.value))}
                  className="w-12 bg-[#182235] border border-[#263248] rounded px-1.5 py-0.5 text-white"
                />
              </label>
              <span className="text-slate-400">
                {drawPoints.length === 0
                  ? 'Click map (1 pt = circle, 3+ pts = polygon)'
                  : `${drawPoints.length} point(s) placed`}
              </span>
              <button
                disabled={drawPoints.length === 0}
                onClick={handleApplyDrawnDisaster}
                className="px-3 py-1 rounded bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white font-semibold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" /> Simulate Zone
              </button>
              <button
                onClick={() => setDrawPoints([])}
                className="px-2 py-1 rounded bg-slate-800 text-slate-300"
              >
                Clear
              </button>
            </>
          )}

          {toolMode === 'draw_slice' && (
            <>
              <span className="text-violet-300 font-semibold">Custom Slice Tool:</span>
              <input
                type="text"
                value={customSliceName}
                onChange={(e) => setCustomSliceName(e.target.value)}
                className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white w-40"
                placeholder="Zone name"
              />
              <span className="text-slate-400">{drawPoints.length} vertices (min 3)</span>
              <button
                disabled={drawPoints.length < 3}
                onClick={handleCreateDrawnSlice}
                className="px-3 py-1 rounded bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-semibold"
              >
                Save Slice
              </button>
              <button
                onClick={() => setDrawPoints([])}
                className="px-2 py-1 rounded bg-slate-800 text-slate-300"
              >
                Clear
              </button>
            </>
          )}
        </div>
      )}

      {/* Bottom-Left Frosted Risk Level & Corridor Legend */}
      {!compact && !hideLegend && (
        <div className="absolute bottom-6 left-3 z-[450]">
          <button
            onClick={() => setShowLegend((v) => !v)}
            className="mb-1.5 px-3 py-1.5 rounded-full bg-[#0B1120]/82 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-slate-100 flex items-center gap-1.5 shadow-xl hover:bg-[#111827]"
          >
            <Compass className="w-3.5 h-3.5 text-amber-400" />
            <span>{showLegend ? 'Hide Risk Legend' : 'Risk Legend'}</span>
          </button>
          {showLegend && (
            <div className="bg-[#0B1120]/85 backdrop-blur-md border border-white/15 rounded-xl p-3 text-[11px] text-slate-200 space-y-1.5 shadow-2xl w-60">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 pb-1 border-b border-white/10">
                Digital Twin Roadways &amp; Hazard Legend
              </div>
              <LegendRow color="#38BDF8" label="Normal Digital Twin Roadway (Open / Alternate Way)" />
              <LegendRow color="#F97316" label="Disaster-Blocked Roadway (Do Not Use · Take Alternate)" />
              <LegendRow color="#BAE6FD" label="Railway Corridor (Hatched)" />
              <LegendRow color="#0EA5E9" label="Translucent Flood Basin" />
              <LegendRow color="#EF4444" label="Landslide / Seismic Zone" />
              <LegendRow color="#22C55E" label="Operational Supply Depot / Bulk Route" />
            </div>
          )}
        </div>
      )}

      {/* Bottom-Right Regional NE India Context Locator Inset Mini-Map */}
      {!compact && !hideMiniMap && (
        <button
          type="button"
          onClick={resetView}
          title={`Recenter ${workspace.state.name} (${workspace.state.code})`}
          className="hidden md:block absolute bottom-7 right-3 z-[450] w-40 rounded-xl bg-[#0B1120]/85 backdrop-blur-md border border-white/20 p-2 shadow-2xl text-left hover:border-sky-400/50 transition-colors"
        >
          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-300 mb-1">
            <span>NE India Locator</span>
            <span className="text-sky-300 font-bold">{workspace.state.code}</span>
          </div>
          <div className="relative h-20 w-full rounded-lg bg-gradient-to-br from-[#0F2438] via-[#0B1A2B] to-[#08121E] border border-white/10 overflow-hidden">
            <svg viewBox="0 0 100 70" className="w-full h-full">
              {/* Subtle regional outline grid */}
              <path
                d="M12,26 L22,22 L38,16 L58,12 L84,18 L92,30 L80,45 L66,62 L50,58 L38,44 L18,40 Z"
                fill="rgba(56, 189, 248, 0.12)"
                stroke="rgba(148, 163, 184, 0.45)"
                strokeWidth="1"
              />
              {(() => {
                const px = Math.max(8, Math.min(92, ((workspace.state.center_lng - 87.8) / 9.8) * 84 + 8));
                const py = Math.max(8, Math.min(62, (1 - (workspace.state.center_lat - 21.8) / 7.8) * 54 + 8));
                return (
                  <g>
                    <rect
                      x={px - 9}
                      y={py - 7}
                      width="18"
                      height="14"
                      rx="2"
                      fill="rgba(59, 130, 246, 0.25)"
                      stroke="#38BDF8"
                      strokeWidth="1.2"
                    />
                    <circle cx={px} cy={py} r="2.8" fill="#EF4444" stroke="#FFFFFF" strokeWidth="1" />
                  </g>
                );
              })()}
            </svg>
          </div>
        </button>
      )}

      {/* Leaflet Map */}
      <MapContainer
        key={workspace.state.code}
        center={[workspace.state.center_lat, workspace.state.center_lng]}
        zoom={workspace.state.default_zoom}
        zoomControl={false}
        className="w-full h-full"
      >
        <TileLayer url={BASEMAP_URLS[basemap].url} attribution={BASEMAP_URLS[basemap].attribution} />
        {!simulatorHudMode && <ScaleControl position="bottomright" />}
        <MapController
          onMapReady={(m) => {
            mapRef.current = m;
          }}
          onMapClick={handleMapClick}
        />

        {/* Layer 1: 3-Layer Glowing Dark-Cased High-Contrast State Boundary Outline */}
        {layers.stateBoundaries && workspace.state.boundary_geojson?.coordinates?.[0] && (
          <>
            {/* Wide Neon Blue-Cyan Outer Glow */}
            <Polygon
              positions={toLatLngRing(workspace.state.boundary_geojson.coordinates[0])}
              pathOptions={{ color: '#0EA5E9', weight: 13, opacity: 0.36, fillOpacity: 0, interactive: false }}
            />
            {/* Thick Dark Contrast Casing */}
            <Polygon
              positions={toLatLngRing(workspace.state.boundary_geojson.coordinates[0])}
              pathOptions={{ color: '#020617', weight: 6.5, opacity: 0.92, fillColor: '#0EA5E9', fillOpacity: 0.04 }}
            />
            {/* Bright Glowing Core Outline */}
            <Polygon
              positions={toLatLngRing(workspace.state.boundary_geojson.coordinates[0])}
              pathOptions={{ color: '#BAE6FD', weight: 2.5, opacity: 0.98, fillOpacity: 0, interactive: false }}
            />
          </>
        )}

        {/* Layer 2: District Boundaries */}
        {layers.districtBoundaries &&
          workspace.districts.map((dist) => (
            <Polygon
              key={dist.code}
              positions={toLatLngRing(dist.boundary_geojson.coordinates[0])}
              pathOptions={{ color: '#64748B', weight: 1, fillOpacity: 0.02, dashArray: '3 3' }}
            >
              <Tooltip sticky>{dist.name} District ({dist.terrain_type})</Tooltip>
            </Polygon>
          ))}

        {/* Layer 3 & 5: Geographical Slices & Risk Zones (kept subtle during Simulator mode so hazard graphics shine cleanly) */}
        {!simulatorHudMode &&
          (layers.geographicalSlices || layers.riskZones) &&
          workspace.slices.map((sl) => {
            if (!layers.geographicalSlices && sl.affected_percentage === 0) return null;
            return (
              <Polygon
                key={sl.slice_id}
                positions={toLatLngRing(sl.geometry_geojson.coordinates[0])}
                pathOptions={getSliceStyle(sl)}
                eventHandlers={{
                  click: () => setInspected({ kind: 'slice', id: sl.slice_id }),
                }}
              >
                <Tooltip sticky>
                  <div className="text-xs">
                    <strong>{sl.slice_id}</strong> ({sl.district_name})<br />
                    Status: {sl.impact_status} ({sl.affected_percentage}%)<br />
                    Conn: {sl.transport_connectivity} · Crit: {sl.critical_demand}
                  </div>
                </Tooltip>
              </Polygon>
            );
          })}

        {/* High-DPI Canvas Shader Overlay for Flood, Landslide & Earthquake Graphics */}
        <HazardCanvasOverlay
          scenarios={workspace.active_scenarios}
          visible={layers.disasterZones}
          animProgress={simAnimProgress}
        />

        {/* Layer 4 Interactive Badges, Leader Callouts & Popups */}
        {layers.disasterZones &&
          workspace.active_scenarios.map((sc: any) => {
            if (!sc.polygon_geojson?.coordinates?.[0]) return null;
            const basePoly = turf.polygon(sc.polygon_geojson.coordinates);
            const ctr = turf.centroid(basePoly).geometry.coordinates; // [lng, lat]
            const areaKm2 = Math.max(1.2, turf.area(basePoly) / 1_000_000);
            const radiusKm = Math.max(8, Math.sqrt(areaKm2 / Math.PI));

            const dtype = sc.disaster_type;
            const isFlood = dtype === 'Flood' || dtype === 'Heavy Rainfall';
            const isLandslide = dtype === 'Landslide';
            const isQuake = dtype === 'Earthquake';
            const animP = simAnimProgress;

            if (isLandslide) {
              const lsAreaKm2 = Math.max(12, Math.round(areaKm2 * 0.045));
              const probPct = Math.min(96, Math.max(68, Math.round(62 + sc.intensity * 6.2)));
              const riskLabel = sc.intensity >= 3.8 ? 'High' : 'Moderate';

              const warningTriangleIcon = L.divIcon({
                className: 'hazard-callout',
                html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;">
                         <svg viewBox="0 0 48 44" width="24" height="22" style="filter:drop-shadow(0 0 10px rgba(239,68,68,0.95));">
                           <path d="M24 3 L45 40 L3 40 Z" fill="#EF4444" stroke="#FFFFFF" stroke-width="2.8" stroke-linejoin="round"/>
                           <rect x="22.3" y="15" width="3.4" height="13" rx="1.6" fill="#FFFFFF"/>
                           <circle cx="24" cy="33" r="2.2" fill="#FFFFFF"/>
                         </svg>
                       </div>`,
                iconSize: [28, 28],
                iconAnchor: [14, 14],
              });

              return (
                <React.Fragment key={sc.scenario_code}>
                  <Marker position={[ctr[1], ctr[0]]} icon={warningTriangleIcon}>
                    <Tooltip sticky>
                      Landslide Risk ({riskLabel}) · ~{lsAreaKm2} km² · Prob {probPct}%
                    </Tooltip>
                    <Popup>
                      <div className="text-xs space-y-1">
                        <div className="font-bold text-red-400">LANDSLIDE RISK ZONE ({riskLabel.toUpperCase()})</div>
                        <div>{sc.name}</div>
                        <div>Affected Area: ~{lsAreaKm2} km² · Probability: {probPct}%</div>
                      </div>
                    </Popup>
                  </Marker>
                </React.Fragment>
              );
            }

            if (isFlood) {
              const surgeM = (sc.intensity * 0.85).toFixed(1);
              const fl = buildFloodGeometry(ctr[1], ctr[0], radiusKm * 1.25, animP);

              const cleanFloodPinIcon = L.divIcon({
                className: 'hazard-callout',
                html: `<div style="width:20px;height:20px;border-radius:9999px;background:rgba(14,165,233,0.92);border:2px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 0 12px #38BDF8;">
                         <span style="width:6px;height:6px;border-radius:9999px;background:#FFFFFF;"></span>
                       </div>`,
                iconSize: [20, 20],
                iconAnchor: [10, 10],
              });

              return (
                <React.Fragment key={sc.scenario_code}>
                  <Marker position={fl.alertPoint} icon={cleanFloodPinIcon}>
                    <Tooltip sticky>
                      Simulated {dtype} · +{surgeM}m Rise · {(areaKm2 * 0.24).toFixed(1)} km²
                    </Tooltip>
                    <Popup>
                      <div className="text-xs space-y-1">
                        <div className="font-bold text-sky-300">SIMULATED {dtype.toUpperCase()} · +{surgeM}m RIVER RISE</div>
                        <div>{sc.name}</div>
                        <div>Inundated Basin Area: {(areaKm2 * 0.24).toFixed(1)} km²</div>
                      </div>
                    </Popup>
                  </Marker>
                </React.Fragment>
              );
            }

            if (isQuake) {
              const mag = (4.6 + sc.intensity * 0.55).toFixed(1);
              const epicenterCoords: [number, number] = [ctr[1], ctr[0]];

              const epicenterIcon = L.divIcon({
                className: 'hazard-callout',
                html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:28px;height:28px;">
                         <div style="width:24px;height:24px;border-radius:9999px;background:rgba(220,38,38,0.92);border:2px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 0 14px #EF4444;">
                           <svg viewBox="0 0 28 20" width="14" height="10">
                             <polyline fill="none" stroke="#FFFFFF" stroke-width="2.4" points="1,10 6,10 9,4 12,17 15,2 18,16 21,8 27,10"/>
                           </svg>
                         </div>
                       </div>`,
                iconSize: [28, 28],
                iconAnchor: [14, 14],
              });

              return (
                <React.Fragment key={sc.scenario_code}>
                  <Marker position={epicenterCoords} icon={epicenterIcon}>
                    <Tooltip sticky>
                      Simulated Earthquake · M{mag} · {areaKm2.toFixed(0)} km²
                    </Tooltip>
                    <Popup>
                      <div className="text-xs space-y-1">
                        <div className="font-bold text-red-400">SIMULATED EARTHQUAKE · M{mag}</div>
                        <div>{sc.name}</div>
                        <div>
                          Epicenter: {ctr[1].toFixed(2)}°N, {ctr[0].toFixed(2)}°E · Area: {areaKm2.toFixed(0)} km²
                        </div>
                      </div>
                    </Popup>
                  </Marker>
                </React.Fragment>
              );
            }

            // All other disasters (Cyclone, Snowfall, Road/Bridge Failure, Riot / Civil Unrest):
            // Clean shader in HazardCanvasOverlay + compact clickable pinpoint (no obstructing alert banners)
            const beaconCol = getDisasterColor(dtype);
            const compactHazardPin = L.divIcon({
              className: 'hazard-callout',
              html: `<div style="width:22px;height:22px;border-radius:9999px;background:${beaconCol};border:2px solid #FFFFFF;display:flex;align-items:center;justify-content:center;color:#0B1120;font-weight:900;font-size:11px;box-shadow:0 0 12px ${beaconCol};">!</div>`,
              iconSize: [22, 22],
              iconAnchor: [11, 11],
            });

            return (
              <React.Fragment key={sc.scenario_code}>
                <Marker position={[ctr[1], ctr[0]]} icon={compactHazardPin}>
                  <Tooltip sticky>
                    Simulated {dtype} · Intensity {sc.intensity}/5 · {areaKm2.toFixed(0)} km²
                  </Tooltip>
                  <Popup>
                    <div className="text-xs space-y-1">
                      <div className="font-bold" style={{ color: beaconCol }}>SIMULATED {dtype.toUpperCase()}</div>
                      <div>{sc.name}</div>
                      <div>Intensity: {sc.intensity}/5 · Area: {areaKm2.toFixed(0)} km²</div>
                    </div>
                  </Popup>
                </Marker>
              </React.Fragment>
            );
          })}

        {/* Mid-India & Neighboring NE States Real Curved Highways in Subtle Glowy Blue */}
        {(layers.roadNetworks || layers.roadSegments) &&
          MID_INDIA_ROADS.map((rd) => (
            <Polyline
              key={`gis-mid-${rd.id}`}
              positions={rd.coords}
              pathOptions={{ color: '#38BDF8', weight: rd.tier === 'nh' ? 2.2 : 1.3, opacity: 0.34 }}
            >
              <Tooltip sticky>{rd.name} (Mid-India Corridor)</Tooltip>
            </Polyline>
          ))}
        {(layers.roadNetworks || layers.roadSegments) &&
          DIGITAL_TWIN_ROADS.filter(
            (rd) =>
              rd.region !== activeRoadFilterRegion &&
              ['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].includes(rd.region)
          ).map((rd) => (
            <Polyline
              key={`gis-nb-${rd.id}`}
              positions={rd.coords}
              pathOptions={{ color: '#38BDF8', weight: rd.tier === 'nh' ? 2.0 : 1.1, opacity: 0.32 }}
            >
              <Tooltip sticky>{rd.name} ({rd.region})</Tooltip>
            </Polyline>
          ))}

        {/* Active State ONLY: Real Curved OpenStreetMap Roadways in Glowy Blue (ONLY localized Disaster/Riot slice turns RED) */}
        {(layers.roadNetworks || layers.roadSegments) &&
          DIGITAL_TWIN_ROADS.filter((rd) => rd.region === activeRoadFilterRegion).map((rd) => {
            const { safeSegments, hazardSegments } = splitRoadByHazards(rd.coords, tightHazardPolys);
            const wOuter = rd.tier === 'nh' ? 11 : rd.tier === 'sh' ? 8 : 5.6;
            const wMid = rd.tier === 'nh' ? 5.8 : rd.tier === 'sh' ? 4.2 : 3.0;
            const wCore = rd.tier === 'nh' ? 2.4 : rd.tier === 'sh' ? 1.7 : 1.3;
            return (
              <React.Fragment key={rd.id}>
                {safeSegments.map((segCoords, sIdx) => (
                  <React.Fragment key={`${rd.id}-safe-${sIdx}`}>
                    <Polyline
                      positions={segCoords}
                      pathOptions={{ color: '#1D4ED8', weight: wOuter, opacity: 0.22 }}
                    />
                    <Polyline
                      positions={segCoords}
                      pathOptions={{ color: '#0EA5E9', weight: wMid, opacity: 0.45 }}
                    />
                    <Polyline
                      positions={segCoords}
                      pathOptions={{ color: '#7DD3FC', weight: wCore, opacity: 0.98 }}
                    >
                      <Tooltip sticky>
                        <div className="text-xs">
                          <strong>{rd.name}</strong> ({rd.region})<br />
                          Status: <b style={{ color: '#38BDF8' }}>Open Highway (Glowy Blue)</b>
                        </div>
                      </Tooltip>
                    </Polyline>
                  </React.Fragment>
                ))}
                {hazardSegments.map((hazCoords, hIdx) => (
                  <React.Fragment key={`${rd.id}-haz-${hIdx}`}>
                    <Polyline
                      positions={hazCoords}
                      pathOptions={{ color: '#991B1B', weight: wOuter + 2, opacity: 0.42 }}
                    />
                    <Polyline
                      positions={hazCoords}
                      pathOptions={{ color: '#EF4444', weight: wMid + 1.2, opacity: 0.78 }}
                    />
                    <Polyline
                      positions={hazCoords}
                      pathOptions={{ color: '#FCA5A5', weight: wCore, dashArray: '7 5', opacity: 0.98 }}
                    >
                      <Tooltip sticky>
                        <div className="text-xs">
                          <strong>{rd.name}</strong> ({rd.region})<br />
                          Status:{' '}
                          <b style={{ color: '#FCA5A5' }}>
                            Disrupted Section (Disaster / Riot Zone) — Use Green Safe Bypass
                          </b>
                        </div>
                      </Tooltip>
                    </Polyline>
                  </React.Fragment>
                ))}
              </React.Fragment>
            );
          })}

        {/* Glowing GREEN Traffic-Free & Safe Avoidance Routes Bypassing Active Disasters / Riots */}
        {(layers.roadNetworks || layers.roadSegments) &&
          safeAvoidanceRoutes.map((sr) => (
            <React.Fragment key={sr.id}>
              <Polyline
                positions={sr.coords}
                pathOptions={{ color: '#15803D', weight: 10, opacity: 0.30, interactive: false }}
              />
              <Polyline
                positions={sr.coords}
                pathOptions={{ color: '#22C55E', weight: 5.5, opacity: 0.68, interactive: false }}
              />
              <Polyline
                positions={sr.coords}
                pathOptions={{ color: '#86EFAC', weight: 2.4, dashArray: '9 5', opacity: 0.98 }}
              >
                <Tooltip sticky>
                  <div className="text-xs">
                    <strong style={{ color: '#4ADE80' }}>Green Safe &amp; Traffic-Free Bypass Route</strong>
                    <br />
                    {sr.originName} → {sr.destName} ({sr.distanceKm} km)
                    <br />
                    <span>{sr.reason}</span>
                  </div>
                </Tooltip>
              </Polyline>
            </React.Fragment>
          ))}

        {/* Active State ONLY: Glowy Blue Hatched Railway Tracks */}
        {layers.railways &&
          DIGITAL_TWIN_RAILWAYS.filter((rw) => rw.region === activeRoadFilterRegion).map((rw) => (
            <React.Fragment key={rw.id}>
              <Polyline
                positions={rw.coords}
                pathOptions={{ color: '#0284C7', weight: 7.5, opacity: 0.30 }}
              />
              <Polyline
                positions={rw.coords}
                pathOptions={{ color: '#0F172A', weight: 4.0, opacity: 0.92 }}
              />
              <Polyline
                positions={rw.coords}
                pathOptions={{ color: '#BAE6FD', weight: 2.2, dashArray: '5 6', opacity: 0.96 }}
              >
                <Tooltip sticky>Railway Track: {rw.name}</Tooltip>
              </Polyline>
            </React.Fragment>
          ))}

        {/* Active State ONLY: Rivers & Waterways */}
        {layers.waterways &&
          DIGITAL_TWIN_RIVERS.filter((rv) => rv.region === activeRoadFilterRegion).map((rv) => (
            <Polyline
              key={rv.id}
              positions={rv.coords}
              pathOptions={{ color: '#0284C7', weight: 3.5, opacity: 0.55 }}
            >
              <Tooltip sticky>Waterway: {rv.name}</Tooltip>
            </Polyline>
          ))}

        {/* Active State ONLY: Key City Hubs */}
        {DIGITAL_TWIN_HUBS.filter((h) => h.region === activeRoadFilterRegion).map((hub) => {
          const dotColor =
            hub.role === 'key_hub' ? '#38BDF8' : hub.role === 'dist_centre' ? '#F59E0B' : '#22C55E';
          return (
            <Marker
              key={`gis-hub-${hub.name}`}
              position={[hub.lat, hub.lng]}
              icon={L.divIcon({
                className: 'gis-state-hub',
                html: `<div style="display:flex;align-items:center;gap:4px;pointer-events:none;white-space:nowrap;">
                         <span style="width:10px;height:10px;border-radius:${hub.role === 'warehouse' ? '3px' : '9999px'};background:${dotColor};border:2px solid #FFFFFF;box-shadow:0 0 12px ${dotColor};"></span>
                         <span style="background:rgba(11,17,32,0.88);border:1px solid rgba(56,189,248,0.45);color:#FFFFFF;font-size:10px;font-weight:700;padding:1px 6px;border-radius:4px;">${hub.name}</span>
                       </div>`,
                iconSize: [120, 20],
                iconAnchor: [5, 10],
              })}
            />
          );
        })}

        {/* Layers 6-10: Transport Segments (Roads, Bridges, Railways, Waterways, Air/Heli) */}
        {workspace.segments.map((sg) => {
          const isRail = sg.transport_mode === 'rail';
          const isWater = sg.transport_mode === 'water';
          const isAir = sg.transport_mode === 'air' || sg.transport_mode === 'helicopter';
          const isRoad = sg.transport_mode === 'road';

          if (isRoad && !sg.is_bridge && !layers.roadNetworks && !layers.roadSegments) return null;
          if (sg.is_bridge && !layers.bridges) return null;
          if (isRail && !layers.railways) return null;
          if (isWater && !layers.waterways) return null;
          if (isAir && !layers.airports) return null;

          const color = getSegmentColor(sg);
          const isCriticalSeg = sg.current_status === 'Blocked';
          const isSyntheticStraightSeg =
            !isAir &&
            !routeSegmentationMode &&
            (sg.geometry_geojson?.coordinates?.length || 0) <= 2;

          // Route-segmentation visual mode draws granular sub-segments separated visually
          if (routeSegmentationMode && sg.sub_segments?.length) {
            return sg.sub_segments.map((sub, idx) => (
              <Polyline
                key={sub.sub_id}
                positions={toLatLngLine(sub.coords)}
                pathOptions={{
                  color: idx % 2 === 0 ? color : '#A855F7',
                  weight: isCriticalSeg ? 5 : 4,
                  dashArray: '8 6',
                }}
                eventHandlers={{
                  click: () => setInspected({ kind: 'segment', id: sg.segment_id }),
                }}
              >
                <Tooltip sticky>
                  {sub.sub_id}: {sub.label} ({sub.status})
                </Tooltip>
              </Polyline>
            ));
          }

          if (isSyntheticStraightSeg) {
            // Keep synthetic 2-point segments clickable without drawing straight red/orange ruler lines over real curved roadways
            return (
              <Polyline
                key={sg.segment_id}
                positions={toLatLngLine(sg.geometry_geojson.coordinates)}
                pathOptions={{ color: '#38BDF8', weight: 8, opacity: 0.01 }}
                eventHandlers={{
                  click: () => setInspected({ kind: 'segment', id: sg.segment_id }),
                }}
              >
                <Tooltip sticky>
                  <div className="text-xs">
                    <strong>{sg.segment_id}</strong>: {sg.name}<br />
                    Mode: {sg.road_type} · Status: <b>{sg.current_status}</b><br />
                    {sg.length_km} km · ~{sg.estimated_travel_time_min} min
                  </div>
                </Tooltip>
              </Polyline>
            );
          }

          return (
            <React.Fragment key={sg.segment_id}>
              {/* Digital Twin Glow Halo */}
              <Polyline
                positions={toLatLngLine(sg.geometry_geojson.coordinates)}
                pathOptions={{
                  color: isCriticalSeg ? '#EF4444' : '#0EA5E9',
                  weight: isCriticalSeg ? 9.5 : 7.5,
                  opacity: isCriticalSeg ? 0.34 : 0.28,
                }}
              />
              <Polyline
                positions={toLatLngLine(sg.geometry_geojson.coordinates)}
                pathOptions={{
                  color: isCriticalSeg ? '#FCA5A5' : isAir ? '#7DD3FC' : color,
                  weight: sg.is_bridge || isCriticalSeg ? 4 : 2.6,
                  dashArray: isAir ? '6 6' : isRail ? '8 4' : undefined,
                  opacity: 0.95,
                }}
                eventHandlers={{
                  click: () => setInspected({ kind: 'segment', id: sg.segment_id }),
                }}
              >
                <Tooltip sticky>
                  <div className="text-xs">
                    <strong>{sg.segment_id}</strong>: {sg.name}<br />
                    Mode: {sg.road_type} · Status: <b>{sg.current_status}</b><br />
                    {sg.length_km} km · ~{sg.estimated_travel_time_min} min
                  </div>
                </Tooltip>
              </Polyline>
            </React.Fragment>
          );
        })}

        {/* Layer 16 & 17: Original vs Alternative Supply Routes */}
        {layers.originalRoutes &&
          workspace.routes
            .filter((r) => r.route_type === 'original')
            .map((r) => (
              <Polyline
                key={r.route_code}
                positions={toLatLngLine(r.geometry_geojson.coordinates)}
                pathOptions={{ color: '#94A3B8', weight: 3, dashArray: '5 5', opacity: 0.7 }}
              >
                <Tooltip sticky>Original Route: {r.node_sequence.join(' → ')}</Tooltip>
              </Polyline>
            ))}

        {layers.alternativeRoutes &&
          workspace.routes
            .filter((r) => r.route_type === 'alternative')
            .map((r) => (
              <React.Fragment key={r.route_code}>
                <Polyline
                  positions={toLatLngLine(r.geometry_geojson.coordinates)}
                  pathOptions={{ color: '#15803D', weight: 7, opacity: 0.28, interactive: false }}
                />
                <Polyline
                  positions={toLatLngLine(r.geometry_geojson.coordinates)}
                  pathOptions={{ color: '#22C55E', weight: 3.6, dashArray: '7 5', opacity: 0.94 }}
                >
                  <Tooltip sticky>
                    Green Safe Alternative Route ({r.transport_modes.join('+')}): {r.total_distance_km} km ·{' '}
                    {r.estimated_time_min} min
                  </Tooltip>
                </Polyline>
              </React.Fragment>
            ))}

        {/* Highlighted Shipment Route */}
        {highlightedShipmentId &&
          workspace.shipments
            .filter((s) => s.shipment_id === highlightedShipmentId && s.active_route_geojson?.coordinates)
            .map((s) => (
              <Polyline
                key={`hl-${s.shipment_id}`}
                positions={toLatLngLine(s.active_route_geojson.coordinates)}
                pathOptions={{ color: '#06B6D4', weight: 6, opacity: 0.95 }}
              />
            ))}

        {/* Animated Simulated Supply Movement Flow (SOURCE DEPOT -> SLICE -> DESTINATION) */}
        {showSupplyMovement &&
          workspace.shipments
            .filter((s) => {
              if (s.status === 'Cancelled' || !s.active_route_geojson?.coordinates) return false;
              if (supplyMapMode === 'critical') return s.supply_channel === 'CRITICAL';
              if (supplyMapMode === 'regular') return s.supply_channel === 'REGULAR';
              if (supplyMapMode === 'bulk') return s.supply_channel === 'BULK';
              return true;
            })
            .map((s) => {
              // Simulated Goods Supply Channel Colors: Red = Critical, Blue = Normal/Regular, Green = Bulk
              const flowCol =
                s.supply_channel === 'CRITICAL'
                  ? '#EF4444'
                  : s.supply_channel === 'REGULAR'
                  ? '#3B82F6'
                  : '#22C55E';
              return (
                <Polyline
                  key={`flow-${s.shipment_id}`}
                  positions={toLatLngLine(s.active_route_geojson.coordinates)}
                  pathOptions={{
                    color: flowCol,
                    weight: 4.5,
                    dashArray: '10 8',
                    className: 'supply-movement-flow',
                    opacity: 0.95,
                  }}
                >
                  <Tooltip sticky>
                    <strong>SIMULATED MOVEMENT: {s.shipment_id}</strong> ({s.supply_channel})<br />
                    {s.origin_depot_id} → {s.assigned_slice_id} → {s.destination_id} ({s.quantity} units)
                  </Tooltip>
                </Polyline>
              );
            })}

        {/* Layers 11-13: Warehouses, Depots, Airports */}
        {workspace.depots.map((dep) => {
          const isWh = dep.facility_type === 'Regional Warehouse';
          const isAir = dep.facility_type === 'Airport';
          if (isWh && !layers.warehouses) return null;
          if (isAir && !layers.airports) return null;
          if (!isWh && !isAir && !layers.regionalDepots) return null;

          const color =
            dep.operational_status !== 'Operational'
              ? '#EF4444'
              : isWh
              ? '#8B5CF6'
              : isAir
              ? '#38BDF8'
              : '#10B981';
          const badge = isWh ? 'W' : isAir ? 'A' : 'D';

          return (
            <Marker
              key={dep.depot_id}
              position={[dep.lat, dep.lng]}
              icon={createDotIcon(color, badge, isWh ? 22 : 18)}
              eventHandlers={{
                click: () => setInspected({ kind: 'depot', id: dep.depot_id }),
              }}
            >
              <Tooltip>
                <strong>{dep.name}</strong> ({dep.facility_type})<br />
                Stock: {dep.available_stock} units · {dep.operational_status}
              </Tooltip>
            </Marker>
          );
        })}

        {/* Layers 14-15: Remote Posts & Supply Destinations */}
        {(layers.remotePosts || layers.supplyDestinations) &&
          workspace.destinations.map((dst) => {
            const color =
              dst.connectivity_status === 'Cut Off'
                ? '#EF4444'
                : dst.connectivity_status === 'Disrupted'
                ? '#F97316'
                : dst.connectivity_status === 'Partially Disrupted'
                ? '#EAB308'
                : '#3B82F6';
            return (
              <Marker
                key={dst.destination_id}
                position={[dst.lat, dst.lng]}
                icon={createDotIcon(color, 'P', 18)}
                eventHandlers={{
                  click: () => setInspected({ kind: 'destination', id: dst.destination_id }),
                }}
              >
                <Tooltip>
                  <strong>{dst.name}</strong> ({dst.connectivity_status})<br />
                  Fulfilment: {dst.fulfilment_pct}% · Slice: {dst.slice_id}
                </Tooltip>
              </Marker>
            );
          })}

        {/* Layer 18: Simulated Shipment Movement Markers */}
        {layers.shipmentMovement &&
          workspace.shipments
            .filter((s) => s.current_lat && s.current_lng && s.status !== 'Cancelled')
            .map((shp) => (
              <Marker
                key={shp.shipment_id}
                position={[shp.current_lat!, shp.current_lng!]}
                icon={createDotIcon('#06B6D4', 'S', 16)}
                eventHandlers={{
                  click: () => setInspected({ kind: 'shipment', id: shp.shipment_id }),
                }}
              >
                <Tooltip>
                  <strong>{shp.shipment_id}</strong> ({shp.status})<br />
                  Simulated Pos: {shp.simulated_progress_pct}% · {shp.supply_channel}
                </Tooltip>
              </Marker>
            ))}

        {/* Temporary Drawing Preview */}
        {drawPoints.length > 0 && toolMode === 'draw_disaster' && drawPoints.length < 3 && (
          <Circle
            center={drawPoints[0]}
            radius={drawRadiusKm * 1000}
            pathOptions={{ color: '#F97316', fillOpacity: 0.25, dashArray: '4 4' }}
          />
        )}
        {drawPoints.length >= 2 && (
          <Polyline positions={drawPoints} pathOptions={{ color: '#A855F7', weight: 2.5, dashArray: '4 4' }} />
        )}
        {drawPoints.length >= 3 && toolMode !== 'measure' && (
          <Polygon
            positions={drawPoints}
            pathOptions={{
              color: toolMode === 'draw_disaster' ? '#EF4444' : '#8B5CF6',
              fillOpacity: 0.22,
            }}
          />
        )}
      </MapContainer>
    </div>
  );
};

const ToolBtn: React.FC<{
  active: boolean;
  onClick: () => void;
  title: string;
  icon: React.ReactNode;
}> = ({ active, onClick, title, icon }) => (
  <button
    onClick={onClick}
    title={title}
    className={`p-1.5 rounded transition-colors ${
      active ? 'bg-violet-600 text-white' : 'text-slate-300 hover:bg-[#182235]'
    }`}
  >
    {icon}
  </button>
);

const LegendRow: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <div className="flex items-center gap-2">
    <span className="w-3 h-2 rounded-sm shrink-0" style={{ backgroundColor: color }} />
    <span className="truncate">{label}</span>
  </div>
);
