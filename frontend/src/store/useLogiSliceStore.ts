import { create } from 'zustand';
import { api } from '../api/client';
import {
  BasemapType,
  MapLayersVisibility,
  MapToolMode,
  NavPage,
  StateWorkspaceData,
  SupplyMapMode,
} from '../types/logislice';

export type InspectedObject =
  | { kind: 'slice'; id: string }
  | { kind: 'segment'; id: string }
  | { kind: 'depot'; id: string }
  | { kind: 'destination'; id: string }
  | { kind: 'shipment'; id: string }
  | null;

interface LogiSliceStore {
  activePage: NavPage;
  sidebarCollapsed: boolean;
  selectedStateCode: string;
  overview: any | null;
  workspace: StateWorkspaceData | null;
  crossBorderData: any | null;
  disasterCatalog: any[];
  loading: boolean;
  error: string | null;
  toast: string | null;

  basemap: BasemapType;
  toolMode: MapToolMode;
  supplyMapMode: SupplyMapMode;
  showSupplyMovement: boolean;
  sliceShortageFilter: boolean;
  routeSegmentationMode: boolean;
  selectedSegmentForSplit: string | null;
  highlightedShipmentId: string | null;
  inspected: InspectedObject;
  layers: MapLayersVisibility;
  mapFocusCoords: { lat: number; lng: number; zoom?: number } | null;
  showOnboarding: boolean;
  simAnimProgress: number;

  setActivePage: (page: NavPage) => void;
  toggleSidebar: () => void;
  setBasemap: (bm: BasemapType) => void;
  setToolMode: (mode: MapToolMode) => void;
  setSupplyMapMode: (mode: SupplyMapMode) => void;
  setShowSupplyMovement: (show: boolean) => void;
  setSliceShortageFilter: (onlyShortages: boolean) => void;
  setRouteSegmentationMode: (enabled: boolean) => void;
  setSelectedSegmentForSplit: (id: string | null) => void;
  setHighlightedShipmentId: (id: string | null) => void;
  setInspected: (obj: InspectedObject) => void;
  toggleLayer: (key: keyof MapLayersVisibility) => void;
  setAllLayers: (visible: boolean) => void;
  setMapFocusCoords: (coords: { lat: number; lng: number; zoom?: number } | null) => void;
  setShowOnboarding: (show: boolean) => void;
  setSimAnimProgress: (p: number) => void;
  clearToast: () => void;
  clearError: () => void;
  notify: (msg: string) => void;

  loadOverview: () => Promise<void>;
  loadCrossBorder: () => Promise<void>;
  selectState: (stateCode: string, navigateTo?: NavPage) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  loadCatalog: () => Promise<void>;
}

const DEFAULT_LAYERS: MapLayersVisibility = {
  stateBoundaries: true,
  districtBoundaries: false,
  geographicalSlices: false,
  disasterZones: true,
  riskZones: false,
  roadNetworks: true,
  roadSegments: true,
  bridges: true,
  railways: true,
  waterways: true,
  warehouses: true,
  regionalDepots: true,
  airports: true,
  remotePosts: true,
  supplyDestinations: true,
  originalRoutes: false,
  alternativeRoutes: false,
  shipmentMovement: false,
};

export const useLogiSliceStore = create<LogiSliceStore>((set, get) => ({
  activePage: 'overview',
  sidebarCollapsed: false,
  selectedStateCode: 'AS',
  overview: null,
  workspace: null,
  crossBorderData: null,
  disasterCatalog: [],
  loading: false,
  error: null,
  toast: null,

  basemap: 'satellite',
  toolMode: 'inspect',
  supplyMapMode: 'default',
  showSupplyMovement: false,
  sliceShortageFilter: false,
  routeSegmentationMode: false,
  selectedSegmentForSplit: null,
  highlightedShipmentId: null,
  inspected: null,
  layers: DEFAULT_LAYERS,
  mapFocusCoords: null,
  showOnboarding: false,
  simAnimProgress: 1,

  setActivePage: (activePage) => set({ activePage }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setBasemap: (basemap) => set({ basemap }),
  setToolMode: (toolMode) => set({ toolMode }),
  setSupplyMapMode: (supplyMapMode) => set({ supplyMapMode }),
  setShowSupplyMovement: (showSupplyMovement) => set({ showSupplyMovement }),
  setSliceShortageFilter: (sliceShortageFilter) => set({ sliceShortageFilter }),
  setRouteSegmentationMode: (routeSegmentationMode) => set({ routeSegmentationMode }),
  setSelectedSegmentForSplit: (selectedSegmentForSplit) => set({ selectedSegmentForSplit }),
  setHighlightedShipmentId: (highlightedShipmentId) => set({ highlightedShipmentId }),
  setInspected: (inspected) => set({ inspected }),
  toggleLayer: (key) =>
    set((s) => ({ layers: { ...s.layers, [key]: !s.layers[key] } })),
  setAllLayers: (visible) =>
    set((s) => {
      const next = { ...s.layers };
      (Object.keys(next) as (keyof MapLayersVisibility)[]).forEach((k) => {
        next[k] = visible;
      });
      return { layers: next };
    }),
  setMapFocusCoords: (mapFocusCoords) => set({ mapFocusCoords }),
  setShowOnboarding: (showOnboarding) => set({ showOnboarding }),
  setSimAnimProgress: (simAnimProgress) => set({ simAnimProgress }),
  clearToast: () => set({ toast: null }),
  clearError: () => set({ error: null }),
  notify: (toast) => set({ toast }),

  loadOverview: async () => {
    set({ loading: true, error: null });
    try {
      const overview = await api.getOverview();
      set({ overview, loading: false });
    } catch (e: any) {
      set({ error: e.message || 'Failed to load overview', loading: false });
    }
  },

  loadCrossBorder: async () => {
    try {
      const crossBorderData = await api.crossBorder.getOverview();
      set({ crossBorderData });
    } catch (e: any) {
      set({ error: e.message || 'Failed to load cross-border intelligence' });
    }
  },

  loadCatalog: async () => {
    try {
      const catalog = await api.getDisasterCatalog();
      set({ disasterCatalog: catalog });
    } catch {
      // ignore
    }
  },

  selectState: async (stateCode: string, navigateTo?: NavPage) => {
    set({
      loading: true,
      error: null,
      selectedStateCode: stateCode,
      inspected: null,
      highlightedShipmentId: null,
      ...(navigateTo ? { activePage: navigateTo } : {}),
    });
    try {
      const workspace = await api.getWorkspace(stateCode);
      set({
        workspace,
        loading: false,
        mapFocusCoords: {
          lat: workspace.state.center_lat,
          lng: workspace.state.center_lng,
          zoom: workspace.state.default_zoom,
        },
      });
    } catch (e: any) {
      set({ error: e.message || 'Failed to load state workspace', loading: false });
    }
  },

  refreshWorkspace: async () => {
    const code = get().selectedStateCode;
    try {
      // Sequential requests preserve warm serverless container affinity
      const workspace = await api.getWorkspace(code);
      const overview = await api.getOverview();
      const crossBorderData = await api.crossBorder.getOverview();
      set({ workspace, overview, crossBorderData });
    } catch (e: any) {
      set({ error: e.message || 'Refresh failed' });
    }
  },
}));
