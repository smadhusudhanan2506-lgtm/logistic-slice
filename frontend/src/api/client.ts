const API_BASE = '/api';

// Serverless cold-start state continuity (preserves active simulations/blockades if Vercel spins up a fresh /tmp Lambda)
const SIM_STORE_KEY = 'logislice_active_sims_v1';
const BLK_STORE_KEY = 'logislice_active_blockades_v1';

const readMap = (key: string): Record<string, any> => {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};
const writeMap = (key: string, val: Record<string, any>) => {
  try {
    sessionStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage errors
  }
};

const _inlineCache: {
  workspaceByState: Record<string, any>;
  overview?: any;
  crossBorder?: any;
} = { workspaceByState: {} };

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    let errText = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      errText = body.detail || JSON.stringify(body);
    } catch {
      errText = await res.text();
    }
    throw new Error(errText);
  }
  return res.json();
}

export const api = {
  getOverview: async () => {
    if (_inlineCache.overview) {
      const cached = _inlineCache.overview;
      delete _inlineCache.overview;
      return cached;
    }
    let ov = await request<any>('/overview');
    const sims = readMap(SIM_STORE_KEY);
    const blks = readMap(BLK_STORE_KEY);
    let rehydrated = false;

    for (const [stCode, payload] of Object.entries(sims)) {
      const card = (ov?.state_cards || []).find((c: any) => c.code === stCode);
      if (card && card.active_disaster_count === 0) {
        await request<any>(`/states/${stCode}/simulate`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        rehydrated = true;
      }
    }
    if (Object.keys(blks).length > 0) {
      const cb = await request<any>('/cross-border/overview');
      for (const [cName, payload] of Object.entries(blks)) {
        const cObj = (cb?.countries || []).find((c: any) => c.name === cName);
        if (cObj && !cObj.is_blocked) {
          await request<any>('/cross-border/simulate', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          rehydrated = true;
        }
      }
    }
    if (rehydrated) {
      ov = await request<any>('/overview');
    }
    return ov;
  },
  getStates: () => request<any[]>('/states'),
  getDisasterCatalog: () => request<any[]>('/disasters/catalog'),
  getWorkspace: async (stateCode: string) => {
    const upper = stateCode.toUpperCase();
    if (_inlineCache.workspaceByState[upper]) {
      const cached = _inlineCache.workspaceByState[upper];
      delete _inlineCache.workspaceByState[upper];
      return cached;
    }
    let ws = await request<any>(`/states/${stateCode}/workspace`);
    const sims = readMap(SIM_STORE_KEY);
    const activePayload = sims[upper];
    if (
      activePayload &&
      (!ws?.active_scenarios?.length ||
        !ws.active_scenarios.some(
          (s: any) =>
            s.name === activePayload.scenario_name ||
            s.disaster_type === activePayload.disaster_type
        ))
    ) {
      const simRes = await request<any>(`/states/${stateCode}/simulate`, {
        method: 'POST',
        body: JSON.stringify(activePayload),
      });
      if (simRes?.workspace) {
        ws = simRes.workspace;
      } else {
        ws = await request<any>(`/states/${stateCode}/workspace`);
      }
    }
    return ws;
  },
  searchState: (stateCode: string, q: string) =>
    request<{ results: any[] }>(`/states/${stateCode}/search?q=${encodeURIComponent(q)}`),

  generateSlices: (stateCode: string, method: string, resolution: number) =>
    request<any>(`/states/${stateCode}/slices/generate`, {
      method: 'POST',
      body: JSON.stringify({ method, resolution }),
    }),
  compareHexResolutions: (stateCode: string) =>
    request<{ comparison: any[] }>(`/states/${stateCode}/slices/compare-resolutions`),
  createCustomSlice: (stateCode: string, name: string, geometry_geojson: any) =>
    request<any>(`/states/${stateCode}/slices/custom`, {
      method: 'POST',
      body: JSON.stringify({ name, geometry_geojson }),
    }),

  splitSegment: (segmentId: string, parts: number) =>
    request<any>(`/segments/${segmentId}/split`, {
      method: 'POST',
      body: JSON.stringify({ parts }),
    }),
  overrideSegmentStatus: (segmentId: string, status: string, reason: string) =>
    request<any>(`/segments/${segmentId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, reason }),
    }),

  simulateDisaster: async (stateCode: string, payload: any) => {
    const res = await request<any>(`/states/${stateCode}/simulate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!payload?.save_only) {
      const upper = stateCode.toUpperCase();
      const sims = readMap(SIM_STORE_KEY);
      sims[upper] = payload;
      writeMap(SIM_STORE_KEY, sims);
      if (res?.workspace) _inlineCache.workspaceByState[upper] = res.workspace;
      if (res?.overview) _inlineCache.overview = res.overview;
    }
    return res;
  },
  pauseSimulation: async (stateCode: string) => {
    const res = await request<any>(`/states/${stateCode}/simulate/pause`, { method: 'POST' });
    if (res?.workspace) _inlineCache.workspaceByState[stateCode.toUpperCase()] = res.workspace;
    return res;
  },
  resumeSimulation: async (stateCode: string) => {
    const res = await request<any>(`/states/${stateCode}/simulate/resume`, { method: 'POST' });
    if (res?.workspace) _inlineCache.workspaceByState[stateCode.toUpperCase()] = res.workspace;
    return res;
  },
  resetSimulation: async (stateCode: string) => {
    const upper = stateCode.toUpperCase();
    const sims = readMap(SIM_STORE_KEY);
    delete sims[upper];
    writeMap(SIM_STORE_KEY, sims);
    const res = await request<any>(`/states/${stateCode}/simulate/reset`, { method: 'POST' });
    if (res?.workspace) _inlineCache.workspaceByState[upper] = res.workspace;
    if (res?.overview) _inlineCache.overview = res.overview;
    return res;
  },
  compareScenarios: (stateCode: string) =>
    request<{ runs: any[] }>(`/states/${stateCode}/scenarios/compare`),

  recalculateSupplyChain: (stateCode: string) =>
    request<any>(`/states/${stateCode}/supply-chain/recalculate`, { method: 'POST' }),
  getSupplyChainStages: (stateCode: string) =>
    request<any>(`/states/${stateCode}/supply-chain/stages`),
  getMultimodalRoutes: (stateCode: string, destinationId: string, urgency = 'High') =>
    request<any>(
      `/states/${stateCode}/routes/multimodal?destination_id=${encodeURIComponent(destinationId)}&urgency=${encodeURIComponent(urgency)}`
    ),

  getInventory: (stateCode?: string) =>
    request<{ depots: any[] }>(stateCode ? `/inventory?state_code=${stateCode}` : '/inventory'),
  adjustInventory: (payload: {
    depot_id: string;
    category: string;
    channel: string;
    delta_qty: number;
    action: string;
  }) =>
    request<any>('/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getShipments: (stateCode?: string) =>
    request<{ shipments: any[] }>(stateCode ? `/shipments?state_code=${stateCode}` : '/shipments'),
  createShipment: (stateCode: string, payload: any) =>
    request<any>(`/states/${stateCode}/shipments/create`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateShipmentStatus: (shipmentId: string, status: string, advance_progress_pct?: number) =>
    request<any>(`/shipments/${shipmentId}/status`, {
      method: 'POST',
      body: JSON.stringify(
        advance_progress_pct !== undefined ? { status, advance_progress_pct } : { status }
      ),
    }),
  advanceShipments: (stateCode: string) =>
    request<any>(`/states/${stateCode}/shipments/advance`, { method: 'POST' }),

  recalculateAI: (stateCode: string) =>
    request<any>(`/states/${stateCode}/ai/recalculate`, { method: 'POST' }),
  actOnRecommendation: (
    recCode: string,
    payload: { status: string; operator_note?: string; modified_depot?: string; modified_mode?: string }
  ) =>
    request<any>(`/ai/recommendations/${recCode}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAnalytics: async (stateCode?: string) => {
    const sims = readMap(SIM_STORE_KEY);
    const blks = readMap(BLK_STORE_KEY);
    let data = await request<any>(stateCode ? `/analytics?state_code=${stateCode}` : '/analytics');
    let needsRefresh = false;
    for (const [stCode, payload] of Object.entries(sims)) {
      const card = (data?.states_detailed || []).find((c: any) => c.state_code === stCode);
      if (card && card.operational_status === 'Normal') {
        await request<any>(`/states/${stCode}/simulate`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        needsRefresh = true;
      }
    }
    if (Object.keys(blks).length > 0) {
      const cb = await request<any>('/cross-border/overview');
      for (const [cName, payload] of Object.entries(blks)) {
        const cObj = (cb?.countries || []).find((c: any) => c.name === cName);
        if (cObj && !cObj.is_blocked) {
          await request<any>('/cross-border/simulate', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          needsRefresh = true;
        }
      }
    }
    if (needsRefresh) {
      data = await request<any>(stateCode ? `/analytics?state_code=${stateCode}` : '/analytics');
    }
    return data;
  },
  getDataSources: () => request<{ sources: any[] }>('/data-sources'),

  uploadDataset: async (stateCode: string, datasetKind: string, file: File) => {
    const fd = new FormData();
    fd.append('dataset_kind', datasetKind);
    fd.append('file', file);
    const res = await fetch(`${API_BASE}/states/${stateCode}/upload`, {
      method: 'POST',
      body: fd,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ detail: 'Upload failed' }));
      throw new Error(body.detail || 'Upload failed');
    }
    return res.json();
  },

  crossBorder: {
    getOverview: async () => {
      if (_inlineCache.crossBorder) {
        const cached = _inlineCache.crossBorder;
        delete _inlineCache.crossBorder;
        return cached;
      }
      let cb = await request<any>('/cross-border/overview');
      const blks = readMap(BLK_STORE_KEY);
      let rehydrated = false;
      for (const [cName, payload] of Object.entries(blks)) {
        const cObj = (cb?.countries || []).find((c: any) => c.name === cName);
        if (cObj && !cObj.is_blocked) {
          await request<any>('/cross-border/simulate', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          rehydrated = true;
        }
      }
      if (rehydrated) {
        cb = await request<any>('/cross-border/overview');
      }
      return cb;
    },
    getHazards: () => request<any>('/cross-border/hazards'),
    simulateBlockade: async (payload: {
      country_name: string;
      scope: string;
      target_filter: string;
      disruption_mode: string;
      partial_reduction_pct: number;
      duration_days: number;
      replenishment_delay_days: number;
    }) => {
      const res = await request<any>('/cross-border/simulate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const blks = readMap(BLK_STORE_KEY);
      blks[payload.country_name] = payload;
      writeMap(BLK_STORE_KEY, blks);
      if (res?.cross_border) _inlineCache.crossBorder = res.cross_border;
      if (res?.overview) _inlineCache.overview = res.overview;
      return res;
    },
    resetBlockade: async (country_name?: string) => {
      const blks = readMap(BLK_STORE_KEY);
      if (country_name) {
        delete blks[country_name];
        writeMap(BLK_STORE_KEY, blks);
      } else {
        writeMap(BLK_STORE_KEY, {});
      }
      const res = await request<any>('/cross-border/reset', {
        method: 'POST',
        body: JSON.stringify(country_name ? { country_name } : {}),
      });
      if (res?.cross_border) _inlineCache.crossBorder = res.cross_border;
      if (res?.overview) _inlineCache.overview = res.overview;
      return res;
    },
    getCombinedComparison: (stateCode: string) =>
      request<any>(`/cross-border/combined-comparison/${stateCode}`),
    createDependency: (payload: any) =>
      request<any>('/cross-border/dependencies', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateDependency: (dependencyId: string, payload: any) =>
      request<any>(`/cross-border/dependencies/${dependencyId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    deleteDependency: (dependencyId: string) =>
      request<any>(`/cross-border/dependencies/${dependencyId}`, {
        method: 'DELETE',
      }),
    elevateDependency: (dependencyId: string, elevate: boolean) =>
      request<any>(`/cross-border/dependencies/${dependencyId}/elevate`, {
        method: 'POST',
        body: JSON.stringify({ elevate }),
      }),
    uploadDependencies: async (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`${API_BASE}/cross-border/dependencies/upload`, {
        method: 'POST',
        body: fd,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ detail: 'Upload failed' }));
        throw new Error(body.detail || 'Upload failed');
      }
      return res.json();
    },
    actOnPreemptivePlan: (
      planCode: string,
      payload: { status: string; operator_note?: string; modified_qty?: number; modified_depot?: string }
    ) =>
      request<any>(`/cross-border/preemptive-plans/${planCode}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  supplySlicing: {
    getRegional: () => request<{ states: any[] }>('/supply-slicing/regional'),
    getState: (stateCode: string) => request<any>(`/supply-slicing/state/${stateCode}`),
    getSlice: (sliceId: string) => request<any>(`/supply-slicing/slice/${sliceId}`),
    recalculate: (stateCode: string) =>
      request<any>(`/supply-slicing/state/${stateCode}/recalculate`, { method: 'POST' }),
    allocate: (sliceId: string, payload: { channel: string; depot_id: string; quantity: number }) =>
      request<any>(`/supply-slicing/slice/${sliceId}/allocate`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    findAltDepot: (sliceId: string, channel: string) =>
      request<any>(`/supply-slicing/slice/${sliceId}/alternative-depot`, {
        method: 'POST',
        body: JSON.stringify({ channel }),
      }),
    setPriority: (sliceId: string, channel: string, priority: string) =>
      request<any>(`/supply-slicing/slice/${sliceId}/priority`, {
        method: 'POST',
        body: JSON.stringify({ channel, priority }),
      }),
  },

  intelligence: {
    getState: (stateCode: string) => request<any>(`/intelligence/states/${stateCode}`),
    updateDamage: (stateCode: string, overrides: Record<string, any>) =>
      request<any>(`/intelligence/states/${stateCode}/damage-update`, {
        method: 'POST',
        body: JSON.stringify(overrides),
      }),
    classifyProduct: (payload: {
      state_code: string;
      product_name: string;
      channel: string;
      urgency: string;
      reason?: string;
    }) =>
      request<any>('/intelligence/products/classify', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getTradeProfiles: () => request<{ countries: any[]; states: Record<string, any> }>('/intelligence/trade-profiles'),
    generatePrepPlan: (stateCode: string) =>
      request<any>(`/intelligence/states/${stateCode}/prep-plan`, { method: 'POST' }),
    listPrepPlans: (stateCode: string) => request<{ plans: any[] }>(`/intelligence/states/${stateCode}/prep-plans`),
    actOnPrepPlan: (
      planCode: string,
      payload: { status: string; operator_note?: string; updated_products?: any[] }
    ) =>
      request<any>(`/intelligence/prep-plan/${planCode}/action`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    prepPlanPdfUrl: (planCode: string) => `${API_BASE}/intelligence/prep-plan/${planCode}/pdf`,
    runAssamUnifiedDemo: () => request<any>('/intelligence/demo/assam-unified', { method: 'POST' }),
  },
};
