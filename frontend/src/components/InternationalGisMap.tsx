import React, { useEffect, useRef, useState } from 'react';
import {
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  ScaleControl,
  TileLayer,
  Tooltip,
  useMap,
} from 'react-leaflet';
import L from 'leaflet';
import {
  AlertTriangle,
  Compass,
  Globe2,
  Layers,
  MapPin,
  RotateCcw,
  ShieldBan,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';
import {
  DIGITAL_TWIN_HUBS,
  DIGITAL_TWIN_RAILWAYS,
  DIGITAL_TWIN_RIVERS,
  DIGITAL_TWIN_ROADS,
  DIGITAL_TWIN_SPINE,
} from '../data/digitalTwinRoads';

const STATE_GLOW_PALETTE: Record<string, { glow: string; core: string }> = {
  AS: { glow: '#0EA5E9', core: '#7DD3FC' },
  AR: { glow: '#10B981', core: '#6EE7B7' },
  SK: { glow: '#A855F7', core: '#D8B4FE' },
  ML: { glow: '#F59E0B', core: '#FDE68A' },
  NL: { glow: '#EC4899', core: '#F9A8D4' },
  MN: { glow: '#06B6D4', core: '#A5F3FC' },
  MZ: { glow: '#84CC16', core: '#BEF264' },
  TR: { glow: '#F97316', core: '#FDBA74' },
};

type IntlInspected =
  | { kind: 'country'; name: string }
  | { kind: 'gateway'; code: string }
  | { kind: 'state'; code: string }
  | null;

const toRing = (coords: number[][]): [number, number][] => coords.map((c) => [c[1], c[0]]);
const toLine = (coords: number[][]): [number, number][] => coords.map((c) => [c[1], c[0]]);

const makeGatewayIcon = (status: string) => {
  const color =
    status === 'Disrupted'
      ? '#EF4444'
      : status === 'Delayed'
      ? '#F97316'
      : status === 'Unconfigured'
      ? '#64748B'
      : '#10B981';
  return L.divIcon({
    className: 'gw-icon',
    html: `<div style="width:14px;height:14px;border-radius:3px;transform:rotate(45deg);background:${color};border:2px solid #0B1120;box-shadow:0 0 8px ${color};"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
};

const COUNTRY_ICONS_META: Record<string, { flag: string; icons: string; imports: string[]; exports: string[] }> = {
  Bangladesh: {
    flag: '🇧🇩',
    icons: '🧱🐟🪨🍍',
    imports: ['Cement & Clinker', 'Marine Products & Fish', 'Processed Foods & Snacks', 'Garments & Plastic Goods', 'Cereal Preparations'],
    exports: ['Coal', 'Limestone', 'Natural Stones', 'Citrus, Pineapple, Jackfruit', 'Ginger, Spices, Tea', 'Petroleum, Iron & Steel'],
  },
  Myanmar: {
    flag: '🇲🇲',
    icons: '🥜🪵🌶️',
    imports: ['Betel Nut / Areca Nut', 'Timber & Forest Products', 'Pulses', 'Agricultural Goods & Consumer Items'],
    exports: ['Spices', 'Agricultural Produce', 'Moreh Transit Goods'],
  },
  Bhutan: {
    flag: '🇧🇹',
    icons: '⚡🪨🪵🌾',
    imports: ['Hydropower', 'Minerals', 'Forest Products', 'Horticultural & Regional Produce'],
    exports: ['Agricultural Goods', 'Industrial Supplies', 'Consumer Items'],
  },
  China: {
    flag: '🇨🇳',
    icons: '🧶🌾',
    imports: ['Wool & Crafts (Limited Highland)', 'Highland Goods', 'Processed Items (Unverified Volume)'],
    exports: ['Wool & Crafts (Seasonal)', 'Highland Tea & Spices'],
  },
  Nepal: {
    flag: '🇳🇵',
    icons: '🌾🧶',
    imports: ['Highland Goods', 'Wool & Crafts', 'Agricultural & Processed Products'],
    exports: ['Processed Regional Produce', 'Agricultural Products'],
  },
};

const makeCountryBadge = (name: string, isBlocked: boolean) => {
  const meta = COUNTRY_ICONS_META[name] || { flag: '', icons: '' };
  return L.divIcon({
    className: 'country-label-icon',
    html: isBlocked
      ? `<div style="display:inline-flex;align-items:center;gap:6px;background:#000000;border:3px solid #FFFFFF;color:#FFFFFF;padding:3px 10px;border-radius:7px;font-size:11px;font-weight:900;letter-spacing:0.4px;white-space:nowrap;box-shadow:0 0 18px rgba(0,0,0,0.95), 0 0 10px rgba(255,255,255,0.45);">
           <span>⛔</span><span>${meta.flag} ${name.toUpperCase()} · BLOCKED</span>
         </div>`
      : `<div style="display:inline-flex;align-items:center;gap:4px;background:rgba(11,17,32,0.9);border:1px solid rgba(56,189,248,0.45);color:#E2E8F0;padding:1px 7px;border-radius:5px;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.6);">${meta.flag} ${name}</div>`,
    iconSize: isBlocked ? [190, 26] : [115, 20],
    iconAnchor: isBlocked ? [95, 13] : [57, 10],
  });
};

export const InternationalGisMap: React.FC<{
  highlightProduct?: string;
  heightClass?: string;
}> = ({ highlightProduct = '', heightClass = 'h-full' }) => {
  const {
    crossBorderData,
    overview,
    loadCrossBorder,
    loadOverview,
    refreshWorkspace,
    notify,
  } = useLogiSliceStore();

  const [inspected, setInspected] = useState<IntlInspected>(null);
  const [showLayers, setShowLayers] = useState(false);
  const [showLegend, setShowLegend] = useState(true);
  const [basemap, setBasemap] = useState<'satellite' | 'street'>('satellite');
  const mapRef = useRef<L.Map | null>(null);
  const [layers, setLayers] = useState({
    internationalBoundaries: true,
    indianStates: true,
    roadNetworks: true,
    supplyCorridors: false,
    borderGateways: true,
    hazardZones: false,
  });

  useEffect(() => {
    if (!crossBorderData) loadCrossBorder();
    if (!overview) loadOverview();
  }, [crossBorderData, overview, loadCrossBorder, loadOverview]);

  if (!crossBorderData || !overview) {
    return (
      <div className="flex items-center justify-center h-full bg-[#090E1A] text-slate-400 text-xs">
        Loading International Supply Network GIS...
      </div>
    );
  }

  const getCorridorStyle = (gw: any) => {
    const isProductHighlighted =
      highlightProduct &&
      crossBorderData.dependencies.some(
        (d: any) =>
          d.product_name === highlightProduct &&
          d.import_gateway_or_corridor === gw.corridor_name
      );

    if (gw.current_status === 'Disrupted') {
      return { color: '#EF4444', weight: isProductHighlighted ? 5.5 : 3.5, dashArray: '8 6', opacity: 0.95 };
    }
    if (gw.current_status === 'Delayed') {
      return { color: '#F97316', weight: isProductHighlighted ? 5.5 : 3.5, dashArray: '5 4', opacity: 0.95 };
    }
    if (gw.current_status === 'Unconfigured') {
      return { color: '#64748B', weight: 2.2, dashArray: '3 5', opacity: 0.7 };
    }
    if (gw.current_status === 'Active') {
      return { color: '#10B981', weight: isProductHighlighted ? 5.5 : 3.2, opacity: 0.92 };
    }
    return { color: '#3B82F6', weight: isProductHighlighted ? 5.5 : 3.0, opacity: 0.9 };
  };

  const handleQuickCountryBlock = async (countryName: string) => {
    try {
      const res = await api.crossBorder.simulateBlockade({
        country_name: countryName,
        scope: 'entire',
        target_filter: '',
        disruption_mode: 'Full',
        partial_reduction_pct: 100,
        duration_days: 20,
        replenishment_delay_days: 5,
      });
      await refreshWorkspace();
      notify(`Simulated interruption from ${countryName}: ${res.matched_dependencies} dependency(ies) impacted.`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const handleQuickCountryReset = async (countryName?: string) => {
    try {
      await api.crossBorder.resetBlockade(countryName);
      await refreshWorkspace();
      notify(countryName ? `Restored ${countryName} normal supply corridors.` : 'All cross-border corridors restored.');
    } catch (e: any) {
      notify(e.message);
    }
  };

  return (
    <div className={`relative w-full ${heightClass} flex overflow-hidden bg-[#090E1A]`}>
      <div className="relative flex-1 h-full">
        {/* Top Status Pill */}
        <div className="absolute top-3 left-3 z-[450] flex flex-wrap items-center gap-2">
          <div
            className={`px-3 py-1.5 rounded-full backdrop-blur-md border text-[11px] font-bold shadow-xl flex items-center gap-2 ${
              crossBorderData.is_normal_mode
                ? 'bg-[#0B1120]/82 border-emerald-500/40 text-emerald-300'
                : 'bg-red-950/85 border-red-500/50 text-red-200'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${crossBorderData.is_normal_mode ? 'bg-emerald-400 animate-pulse' : 'bg-red-400 animate-pulse'}`} />
            <span>{crossBorderData.scenario_mode}</span>
          </div>
          <div className="px-2.5 py-1.5 rounded-full bg-[#0B1120]/75 backdrop-blur-md border border-amber-400/35 text-[11px] text-amber-300 font-semibold shadow-lg">
            SIMULATED DEMO LOGISTICS · NOT ACTUAL BORDER CLOSURE
          </div>
        </div>

        {/* Left Vertical Tactical Zoom & Navigation Stack */}
        <div className="absolute left-3 top-14 z-[450] flex flex-col gap-1.5 bg-[#0B1120]/82 backdrop-blur-md border border-white/15 rounded-xl p-1 shadow-2xl">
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
            onClick={() => mapRef.current?.flyTo([26.2, 91.8], 6, { duration: 0.6 })}
            title="Recenter Regional View"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-sky-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Compass className="w-4 h-4" />
          </button>
        </div>

        {/* Top-Right Controls */}
        <div className="absolute top-3 right-3 z-[450] flex items-center gap-1.5">
          {inspected && (
            <button
              onClick={() => setInspected(null)}
              className="px-3 py-1.5 rounded-xl bg-sky-600/85 hover:bg-sky-500 border border-sky-300/50 text-xs font-semibold text-white flex items-center gap-1 shadow-2xl"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Zoom
            </button>
          )}
          <div className="flex bg-[#0B1120]/82 backdrop-blur-md border border-white/15 rounded-xl p-1 text-[11px] shadow-2xl">
            <button
              onClick={() => setBasemap('satellite')}
              className={`px-2.5 py-1 rounded-lg font-semibold ${basemap === 'satellite' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-white/10'}`}
            >
              Satellite
            </button>
            <button
              onClick={() => setBasemap('street')}
              className={`px-2.5 py-1 rounded-lg font-semibold ${basemap === 'street' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-white/10'}`}
            >
              Street
            </button>
          </div>
          <button
            onClick={() => setShowLayers((v) => !v)}
            className="px-3 py-1.5 rounded-xl bg-[#0B1120]/82 backdrop-blur-md border border-white/15 text-xs text-slate-100 flex items-center gap-1.5 shadow-2xl hover:bg-white/10"
          >
            <Layers className="w-3.5 h-3.5 text-violet-400" />
            Layers
          </button>
        </div>

        {showLayers && (
          <div className="absolute top-14 right-3 z-[460] w-60 bg-[#0B1120]/90 backdrop-blur-md border border-white/15 rounded-xl p-3 text-xs space-y-1.5 shadow-2xl">
            <div className="font-bold text-white border-b border-white/10 pb-1">
              International GIS Layers
            </div>
            {(
              [
                ['internationalBoundaries', 'Neighbouring Countries (BD, BT, CN, MM, NP)'],
                ['indianStates', '8 North-Eastern Indian States'],
                ['roadNetworks', 'Digital Twin Regional & Country Roads (Blue)'],
                ['supplyCorridors', 'International Supply Corridors'],
                ['borderGateways', 'Verified Border Gateways'],
                ['hazardZones', 'Geographical Hazard Exposure'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                <span className="text-[11px] text-slate-200">{label}</span>
                <input
                  type="checkbox"
                  checked={layers[k]}
                  onChange={() => setLayers((prev) => ({ ...prev, [k]: !prev[k] }))}
                  className="accent-violet-500"
                />
              </label>
            ))}
          </div>
        )}

        {/* Bottom-Left Legend */}
        <div className="absolute bottom-6 left-3 z-[450]">
          <button
            onClick={() => setShowLegend((v) => !v)}
            className="mb-1.5 px-3 py-1.5 rounded-full bg-[#0B1120]/82 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-slate-100 flex items-center gap-1.5 shadow-xl"
          >
            <Compass className="w-3.5 h-3.5 text-violet-400" />
            {showLegend ? 'Hide Map Legend' : 'Legend'}
          </button>
          {showLegend && (
            <div className="bg-[#0B1120]/85 backdrop-blur-md border border-white/15 rounded-xl p-3 text-[11px] text-slate-200 space-y-1.5 w-64 shadow-2xl">
              <div className="font-semibold text-white pb-1 border-b border-white/10">Digital Twin &amp; Blockade Legend</div>
              <LRow color="#38BDF8" label="Glowy Blue Digital Twin Roadways" />
              <LRow color="#BAE6FD" dashed label="Hatched State Railway Track" />
              <LRow color="#FFFFFF" label="Thick Black & White = Blocked Country" />
              <LRow color="#10B981" label="Open Border Gateway / Active Link" />
              <LRow color="#F97316" label="Delayed / Disaster-Impacted Link" />
              <div className="text-[10px] text-slate-400 pt-1 border-t border-white/10">
                Click any state or country to zoom in &amp; reveal all real roadways.
              </div>
            </div>
          )}
        </div>

        <MapContainer center={[26.2, 91.8]} zoom={6} zoomControl={false} className="w-full h-full">
          <IntlMapBinder onReady={(m) => { mapRef.current = m; }} />
          <IntlMapZoomController
            inspected={inspected}
            countries={crossBorderData.countries}
            states={overview.state_cards}
          />
          <TileLayer
            url={
              basemap === 'satellite'
                ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
                : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
            }
          />
          <ScaleControl position="bottomright" />

          {/* Neighbouring Countries — 3-Layer Glowing Normal Borders OR Ultra-Thick Black & White when Blocked */}
          {layers.internationalBoundaries &&
            crossBorderData.countries.map((c: any) => {
              const blocked = c.is_blocked;
              const isFocused = inspected?.kind === 'country' && inspected.name === c.name;
              const ring = c.boundary_geojson?.coordinates?.[0] || [];
              return (
                <React.Fragment key={c.code}>
                  {blocked ? (
                    <>
                      {/* Thick Black Outer Border + Dark B&W Monochrome Mask */}
                      <Polygon
                        positions={toRing(ring)}
                        pathOptions={{
                          color: '#000000',
                          weight: 12,
                          opacity: 0.98,
                          fillColor: '#09090B',
                          fillOpacity: 0.72,
                        }}
                        eventHandlers={{
                          click: () => setInspected({ kind: 'country', name: c.name }),
                        }}
                      >
                        <Tooltip sticky>
                          <strong>{c.name} — BLOCKED (SIMULATED B&amp;W)</strong><br />
                          Borders NE States: {c.bordering_states.join(', ')}
                        </Tooltip>
                      </Polygon>
                      {/* Thick Pure-White Contrast Border */}
                      <Polygon
                        positions={toRing(ring)}
                        pathOptions={{
                          color: '#FFFFFF',
                          weight: 4.8,
                          opacity: 1.0,
                          fillOpacity: 0,
                          interactive: false,
                        }}
                      />
                      {/* Stark Black-and-White Dashed Checker Rim + White Veil */}
                      <Polygon
                        positions={toRing(ring)}
                        pathOptions={{
                          color: '#000000',
                          weight: 2.6,
                          dashArray: '10 6',
                          opacity: 1.0,
                          fillColor: '#FFFFFF',
                          fillOpacity: 0.16,
                          interactive: false,
                        }}
                      />
                    </>
                  ) : (
                    <>
                      {/* 3-Layer Luminous Glow Matching NE States Map */}
                      <Polygon
                        positions={toRing(ring)}
                        pathOptions={{
                          color: c.normal_color || '#38BDF8',
                          weight: isFocused ? 12 : 7.5,
                          opacity: isFocused ? 0.42 : 0.28,
                          fillOpacity: 0,
                          interactive: false,
                        }}
                      />
                      <Polygon
                        positions={toRing(ring)}
                        pathOptions={{
                          color: '#020617',
                          weight: isFocused ? 6.0 : 3.5,
                          opacity: 0.9,
                          fillColor: c.normal_color || '#38BDF8',
                          fillOpacity: isFocused ? 0.10 : 0.08,
                        }}
                        eventHandlers={{
                          click: () => setInspected({ kind: 'country', name: c.name }),
                        }}
                      >
                        <Tooltip sticky>
                          <strong>{c.name}</strong> · {c.configured_status}<br />
                          Borders NE States: {c.bordering_states.join(', ')} · Click to Zoom In
                        </Tooltip>
                      </Polygon>
                      <Polygon
                        positions={toRing(ring)}
                        pathOptions={{
                          color: isFocused ? '#FFFFFF' : '#E2E8F0',
                          weight: isFocused ? 2.4 : 1.4,
                          opacity: 0.92,
                          fillOpacity: 0,
                          interactive: false,
                        }}
                      />
                    </>
                  )}
                  <Marker
                    position={[c.center_lat, c.center_lng]}
                    icon={makeCountryBadge(c.name, blocked)}
                    eventHandlers={{
                      click: () => setInspected({ kind: 'country', name: c.name }),
                    }}
                  />
                </React.Fragment>
              );
            })}

          {/* 8 NE Indian States — Exact Same 3-Layer Glowing Outlines as Overview Map */}
          {layers.indianStates &&
            overview.state_cards.map((st: any) => {
              const ring = st.boundary_geojson?.coordinates?.[0] || [];
              const hasBlockedDep = crossBorderData.dependencies.some(
                (d: any) => d.receiving_state === st.code && d.current_corridor_status === 'Disrupted'
              );
              const isFocused = inspected?.kind === 'state' && inspected.code === st.code;
              const pal = STATE_GLOW_PALETTE[st.code] || { glow: '#38BDF8', core: '#BAE6FD' };
              const glowCol = isFocused ? '#38BDF8' : hasBlockedDep ? '#F97316' : pal.glow;
              const coreCol = isFocused ? '#E0F2FE' : hasBlockedDep ? '#FED7AA' : pal.core;
              return (
                <React.Fragment key={st.code}>
                  <Polygon
                    positions={toRing(ring)}
                    pathOptions={{
                      color: glowCol,
                      weight: isFocused ? 13 : 8.5,
                      opacity: isFocused ? 0.44 : 0.34,
                      fillOpacity: 0,
                      interactive: false,
                    }}
                  />
                  <Polygon
                    positions={toRing(ring)}
                    pathOptions={{
                      color: '#020617',
                      weight: isFocused ? 6.5 : 3.8,
                      opacity: 0.9,
                      fillColor: glowCol,
                      fillOpacity: isFocused ? 0.12 : 0.10,
                    }}
                    eventHandlers={{
                      click: () => setInspected({ kind: 'state', code: st.code }),
                    }}
                  >
                    <Tooltip sticky>
                      <strong>{st.name} ({st.code})</strong> · {hasBlockedDep ? 'Inbound Supply Disrupted' : st.operational_status} · Click to Zoom In
                    </Tooltip>
                  </Polygon>
                  <Polygon
                    positions={toRing(ring)}
                    pathOptions={{
                      color: coreCol,
                      weight: isFocused ? 2.6 : 1.7,
                      opacity: 0.96,
                      fillOpacity: 0,
                      interactive: false,
                    }}
                  />
                </React.Fragment>
              );
            })}

          {/* Geographical Hazard Layer */}
          {layers.hazardZones &&
            crossBorderData.hazards?.susceptibility_zones?.map((hz: any) => (
              <Polygon
                key={hz.hazard_id}
                positions={toRing(hz.geometry_geojson.coordinates[0])}
                pathOptions={{
                  color: hz.hazard_type === 'Flood' ? '#0EA5E9' : '#F97316',
                  weight: 1.5,
                  fillOpacity: 0.18,
                  dashArray: '4 4',
                }}
              >
                <Tooltip sticky>
                  {hz.name} ({hz.hazard_type} · {hz.classification})
                </Tooltip>
              </Polygon>
            ))}

          {/* DEFAULT VIEW (Nothing zoomed in): Clean 3-Layer Glowy Digital Twin Spine */}
          {layers.roadNetworks &&
            !(inspected && (inspected.kind === 'state' || inspected.kind === 'country')) &&
            DIGITAL_TWIN_SPINE.map((sp) => (
              <React.Fragment key={`intl-sp-${sp.id}`}>
                <Polyline positions={sp.coords} pathOptions={{ color: '#1D4ED8', weight: 10, opacity: 0.24 }} />
                <Polyline positions={sp.coords} pathOptions={{ color: '#0EA5E9', weight: 5.2, opacity: 0.48 }} />
                <Polyline positions={sp.coords} pathOptions={{ color: '#7DD3FC', weight: 2.2, opacity: 0.98 }}>
                  <Tooltip sticky>{sp.name}</Tooltip>
                </Polyline>
              </React.Fragment>
            ))}

          {/* Clean State Capitals in Regional View (zero overlapping label clutter) */}
          {layers.roadNetworks &&
            !(inspected && (inspected.kind === 'state' || inspected.kind === 'country')) &&
            DIGITAL_TWIN_HUBS.filter(
              (h) => h.role === 'key_hub' && ['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].includes(h.region)
            ).map((hub) => (
              <Marker
                key={`intl-cap-${hub.name}`}
                position={[hub.lat, hub.lng]}
                icon={L.divIcon({
                  className: 'dt-hub-dot',
                  html: `<div style="display:flex;align-items:center;gap:4px;white-space:nowrap;pointer-events:none;">
                           <span style="width:8px;height:8px;border-radius:9999px;background:#38BDF8;border:2px solid #FFFFFF;box-shadow:0 0 10px #38BDF8;"></span>
                           <span style="background:rgba(11,17,32,0.88);border:1px solid rgba(56,189,248,0.45);color:#E0F2FE;font-size:9px;font-weight:700;padding:1px 5px;border-radius:4px;">${hub.name.replace(' (Hub)', '')}</span>
                         </div>`,
                  iconSize: [96, 18],
                  iconAnchor: [4, 9],
                })}
              />
            ))}

          {/* ZOOMED-IN STATE OR COUNTRY VIEW: Reveal ALL Real Curved Roadways, Railways, Rivers & Hubs */}
          {layers.roadNetworks &&
            inspected &&
            (inspected.kind === 'state' || inspected.kind === 'country') &&
            (() => {
              const regionCode =
                inspected.kind === 'state'
                  ? inspected.code
                  : crossBorderData.countries.find((c: any) => c.name === inspected.name)?.code || '';
              const matchedCountry = crossBorderData.countries.find((c: any) => c.code === regionCode);
              const isCountryBlocked = Boolean(matchedCountry?.is_blocked);
              return (
                <>
                  {/* 1. Rivers inside zoomed NE State */}
                  {DIGITAL_TWIN_RIVERS.filter((rv) => rv.region === regionCode).map((rv) => (
                    <Polyline
                      key={`intl-rv-${rv.id}`}
                      positions={rv.coords}
                      pathOptions={{ color: '#0284C7', weight: 3.5, opacity: 0.55 }}
                    >
                      <Tooltip sticky>{rv.name}</Tooltip>
                    </Polyline>
                  ))}

                  {/* 2. Real Curved Roadways (Glowy Blue OR Thick Black & White if Country Blocked) */}
                  {DIGITAL_TWIN_ROADS.filter((rd) => rd.region === regionCode).map((rd) => {
                    const wOuter = rd.tier === 'nh' ? 9.5 : rd.tier === 'sh' ? 7 : 5.2;
                    const wMid = rd.tier === 'nh' ? 5.2 : rd.tier === 'sh' ? 3.8 : 2.8;
                    const wCore = rd.tier === 'nh' ? 2.2 : rd.tier === 'sh' ? 1.6 : 1.25;
                    return (
                      <React.Fragment key={`intl-zoom-${rd.id}`}>
                        <Polyline
                          positions={rd.coords}
                          pathOptions={{
                            color: isCountryBlocked ? '#000000' : '#1D4ED8',
                            weight: isCountryBlocked ? 8 : wOuter,
                            opacity: isCountryBlocked ? 0.92 : 0.22,
                          }}
                        />
                        {!isCountryBlocked && (
                          <Polyline
                            positions={rd.coords}
                            pathOptions={{ color: '#0EA5E9', weight: wMid, opacity: 0.48 }}
                          />
                        )}
                        <Polyline
                          positions={rd.coords}
                          pathOptions={{
                            color: isCountryBlocked ? '#FFFFFF' : '#7DD3FC',
                            weight: isCountryBlocked ? 2.8 : wCore,
                            dashArray: isCountryBlocked ? '8 5' : undefined,
                            opacity: 0.98,
                          }}
                        >
                          <Tooltip sticky>
                            <strong>{rd.name}</strong> ({rd.region}) ·{' '}
                            {isCountryBlocked ? '⛔ Suspended (Black & White Blockade)' : 'Glowy Blue Real Highway'}
                          </Tooltip>
                        </Polyline>
                      </React.Fragment>
                    );
                  })}

                  {/* 3. Hatched Railway Tracks for NE States */}
                  {DIGITAL_TWIN_RAILWAYS.filter((rw) => rw.region === regionCode).map((rw) => (
                    <React.Fragment key={`intl-rw-${rw.id}`}>
                      <Polyline positions={rw.coords} pathOptions={{ color: '#0284C7', weight: 6.5, opacity: 0.28 }} />
                      <Polyline positions={rw.coords} pathOptions={{ color: '#0F172A', weight: 3.8, opacity: 0.9 }} />
                      <Polyline
                        positions={rw.coords}
                        pathOptions={{ color: '#BAE6FD', weight: 2.0, dashArray: '5 6', opacity: 0.96 }}
                      >
                        <Tooltip sticky>Railway: {rw.name}</Tooltip>
                      </Polyline>
                    </React.Fragment>
                  ))}

                  {/* 4. Hubs inside zoomed region */}
                  {DIGITAL_TWIN_HUBS.filter((h) => h.region === regionCode).map((hub) => {
                    const dotColor = isCountryBlocked
                      ? '#FFFFFF'
                      : hub.role === 'key_hub'
                      ? '#38BDF8'
                      : hub.role === 'dist_centre'
                      ? '#F59E0B'
                      : '#22C55E';
                    return (
                      <Marker
                        key={`intl-zhub-${hub.name}`}
                        position={[hub.lat, hub.lng]}
                        icon={L.divIcon({
                          className: 'dt-hub-dot',
                          html: `<div style="display:flex;align-items:center;gap:4px;white-space:nowrap;pointer-events:none;">
                                   <span style="width:9px;height:9px;border-radius:9999px;background:${dotColor};border:2px solid #000000;box-shadow:0 0 10px ${dotColor};"></span>
                                   <span style="background:rgba(11,17,32,0.9);border:1px solid rgba(255,255,255,0.3);color:#FFFFFF;font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;">${hub.name}</span>
                                 </div>`,
                          iconSize: [110, 18],
                          iconAnchor: [4, 9],
                        })}
                      />
                    );
                  })}
                </>
              );
            })()}

          {/* International Supply Corridors */}
          {layers.supplyCorridors &&
            crossBorderData.gateways.map((gw: any) => (
              <Polyline
                key={`cor-${gw.gateway_code}`}
                positions={toLine(gw.geometry_geojson.coordinates)}
                pathOptions={getCorridorStyle(gw)}
                eventHandlers={{
                  click: () => setInspected({ kind: 'gateway', code: gw.gateway_code }),
                }}
              >
                <Tooltip sticky>
                  <strong>{gw.corridor_name}</strong> ({gw.current_status})
                </Tooltip>
              </Polyline>
            ))}

          {/* Border Gateways */}
          {layers.borderGateways &&
            crossBorderData.gateways.map((gw: any) => (
              <Marker
                key={gw.gateway_code}
                position={[gw.lat, gw.lng]}
                icon={makeGatewayIcon(gw.current_status)}
                eventHandlers={{
                  click: () => setInspected({ kind: 'gateway', code: gw.gateway_code }),
                }}
              >
                <Tooltip>
                  <strong>{gw.name}</strong> ({gw.country_name} → {gw.receiving_state_code})<br />
                  Status: {gw.current_status} · Hazard: {gw.hazard_risk}
                </Tooltip>
              </Marker>
            ))}
        </MapContainer>
      </div>

      {/* Right Side Inspector (Country / Gateway / State) */}
      {inspected && (
        <div className="w-80 lg:w-96 bg-[#111827] border-l border-[#263248] flex flex-col h-full overflow-hidden shrink-0">
          {inspected.kind === 'country' && (() => {
            const c = crossBorderData.countries.find((x: any) => x.name === inspected.name);
            if (!c) return null;
            const cDeps = crossBorderData.dependencies.filter((d: any) => d.supplier_country === c.name);
            const cGws = crossBorderData.gateways.filter((g: any) => g.country_name === c.name);
            return (
              <>
                <div className="p-3.5 border-b border-[#263248] bg-[#0E1629] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Globe2 className="w-4 h-4 text-violet-400" />
                    <div>
                      <div className="text-xs font-bold text-white">Country Supply Inspector</div>
                      <div className="text-[11px] text-violet-300">{c.name} ({c.code})</div>
                    </div>
                  </div>
                  <button onClick={() => setInspected(null)} className="p-1 text-slate-400 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-3.5 overflow-y-auto space-y-3 text-xs">
                  <div className={`p-2.5 rounded-lg border ${c.is_blocked ? 'bg-red-500/10 border-red-500/40 text-red-200' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'}`}>
                    <div className="font-bold">Status: {c.configured_status}</div>
                    <div className="text-[11px] mt-0.5">Verified NE Border States: {c.bordering_states.join(', ')}</div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={() => handleQuickCountryBlock(c.name)}
                      className="flex-1 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white font-semibold flex items-center justify-center gap-1"
                    >
                      <ShieldBan className="w-3.5 h-3.5" /> Simulate Interruption
                    </button>
                    {c.is_blocked && (
                      <button
                        onClick={() => handleQuickCountryReset(c.name)}
                        className="px-3 py-1.5 rounded bg-[#182235] border border-[#263248] text-slate-200 flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Reset
                      </button>
                    )}
                  </div>

                  {/* Separated Import vs Export Trade Goods */}
                  {(() => {
                    const meta = COUNTRY_ICONS_META[c.name];
                    if (!meta) return null;
                    return (
                      <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-2 text-[11px]">
                        <div>
                          <div className="font-bold text-orange-300 uppercase text-[10px] mb-1">
                            Goods Imported to NE India ({meta.icons})
                          </div>
                          <div className="text-slate-200">{meta.imports.join(' · ')}</div>
                        </div>
                        <div className="pt-1.5 border-t border-[#263248]">
                          <div className="font-bold text-emerald-300 uppercase text-[10px] mb-1">
                            Goods Exported from NE India (Not Shortage Risk)
                          </div>
                          <div className="text-slate-300">{meta.exports.join(' · ')}</div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
                    <div className="font-semibold text-slate-300 uppercase text-[10px]">
                      Configured Products Supplied ({cDeps.length})
                    </div>
                    {cDeps.length === 0 ? (
                      <div className="text-slate-400 text-[11px]">No active product dependencies configured for {c.name}.</div>
                    ) : (
                      cDeps.map((d: any) => (
                        <div key={d.dependency_id} className="p-2 rounded bg-[#0E1629] border border-[#263248] space-y-0.5">
                          <div className="font-semibold text-white">{d.product_name}</div>
                          <div className="text-[11px] text-slate-300">
                            To: <b>{d.receiving_state_name}</b> · Share: {d.estimated_supply_share}% · Freq: {d.replenishment_frequency_days}d
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Status: {d.current_corridor_status} · {d.verification_status}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1">
                    <div className="font-semibold text-slate-300 uppercase text-[10px]">
                      Associated Trade Corridors ({cGws.length})
                    </div>
                    {cGws.map((g: any) => (
                      <div key={g.gateway_code} className="text-[11px] text-slate-200 py-1 border-b border-[#263248] last:border-0">
                        {g.corridor_name} — <b>{g.current_status}</b>
                      </div>
                    ))}
                  </div>

                  <div className="text-[10px] text-slate-400">
                    Source: {c.data_source} · Updated: {c.last_updated?.slice(0, 10)}
                  </div>
                </div>
              </>
            );
          })()}

          {inspected.kind === 'gateway' && (() => {
            const gw = crossBorderData.gateways.find((g: any) => g.gateway_code === inspected.code);
            if (!gw) return null;
            const gDeps = crossBorderData.dependencies.filter(
              (d: any) => d.import_gateway_or_corridor === gw.corridor_name
            );
            return (
              <>
                <div className="p-3.5 border-b border-[#263248] bg-[#0E1629] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-emerald-400" />
                    <div>
                      <div className="text-xs font-bold text-white">Gateway & Corridor Inspector</div>
                      <div className="text-[11px] text-emerald-300 font-mono">{gw.gateway_code}</div>
                    </div>
                  </div>
                  <button onClick={() => setInspected(null)} className="p-1 text-slate-400 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-3.5 overflow-y-auto space-y-3 text-xs">
                  <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
                    <div className="font-bold text-white">{gw.name}</div>
                    <div className="text-slate-300">Corridor: {gw.corridor_name}</div>
                    <div className="text-slate-300">Link: {gw.country_name} → {gw.receiving_state_code}</div>
                    <div className="text-slate-300">Status: <b>{gw.current_status}</b></div>
                    <div className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>Hazard Risk ({gw.hazard_risk}): {gw.hazard_notes}</span>
                    </div>
                  </div>
                  <div className="bg-[#182235] border border-[#263248] rounded-lg p-3 space-y-1.5">
                    <div className="font-semibold text-slate-300 uppercase text-[10px]">
                      Dependencies Using Corridor ({gDeps.length})
                    </div>
                    {gDeps.map((d: any) => (
                      <div key={d.dependency_id} className="p-2 rounded bg-[#0E1629] border border-[#263248]">
                        <div className="font-semibold text-white">{d.product_name}</div>
                        <div className="text-[11px] text-slate-400">
                          Remaining: {d.forecast.days_remaining}d · Risk: {d.forecast.risk_status}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            );
          })()}

          {inspected.kind === 'state' && (() => {
            const stDeps = crossBorderData.dependencies.filter((d: any) => d.receiving_state === inspected.code);
            return (
              <>
                <div className="p-3.5 border-b border-[#263248] bg-[#0E1629] flex items-center justify-between">
                  <div className="text-xs font-bold text-white">
                    Inbound Dependencies — {inspected.code}
                  </div>
                  <button onClick={() => setInspected(null)} className="p-1 text-slate-400 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-3.5 overflow-y-auto space-y-2 text-xs">
                  {stDeps.length === 0 ? (
                    <div className="text-slate-400">No cross-border dependencies configured for {inspected.code}.</div>
                  ) : (
                    stDeps.map((d: any) => (
                      <div key={d.dependency_id} className="p-2.5 rounded-lg bg-[#182235] border border-[#263248] space-y-1">
                        <div className="font-bold text-white">{d.product_name}</div>
                        <div className="text-slate-300">Supplier: {d.supplier_country} ({d.current_corridor_status})</div>
                        <div className="text-slate-400 text-[11px]">
                          Usable Stock: {d.forecast.usable_stock} · Days Left: <b>{d.forecast.days_remaining}d</b> · Risk: <b>{d.forecast.risk_status}</b>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};

const IntlMapBinder: React.FC<{ onReady: (m: L.Map) => void }> = ({ onReady }) => {
  const map = useMap();
  useEffect(() => {
    onReady(map);
  }, [map, onReady]);
  return null;
};

const IntlMapZoomController: React.FC<{
  inspected: IntlInspected;
  countries: any[];
  states: any[];
}> = ({ inspected, countries, states }) => {
  const map = useMap();
  useEffect(() => {
    if (!inspected || inspected.kind === 'gateway') {
      if (!inspected) map.flyTo([26.2, 91.8], 6, { duration: 0.7 });
      return;
    }
    const targetObj =
      inspected.kind === 'state'
        ? states.find((s) => s.code === inspected.code)
        : countries.find((c) => c.name === inspected.name);
    if (!targetObj) return;
    const ring: number[][] = targetObj.boundary_geojson?.coordinates?.[0] || [];
    if (ring.length >= 3) {
      const bounds = L.latLngBounds(ring.map((c: number[]) => [c[1], c[0]] as [number, number]));
      map.flyToBounds(bounds, { padding: [24, 24], maxZoom: 8, duration: 0.75 });
    } else if (targetObj.center_lat && targetObj.center_lng) {
      map.flyTo([targetObj.center_lat, targetObj.center_lng], 7, { duration: 0.75 });
    }
  }, [inspected, countries, states, map]);
  return null;
};

const LRow: React.FC<{ color: string; label: string; dashed?: boolean }> = ({ color, label, dashed }) => (
  <div className="flex items-center gap-2">
    <span
      className="w-4 h-1.5 rounded-sm shrink-0"
      style={{
        backgroundColor: dashed ? 'transparent' : color,
        borderTop: dashed ? `2px dashed ${color}` : undefined,
      }}
    />
    <span className="truncate">{label}</span>
  </div>
);
