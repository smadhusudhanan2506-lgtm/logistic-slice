import React, { useState } from 'react';
import {
  Bell,
  ChevronDown,
  HelpCircle,
  MapPin,
  Radio,
  Search,
  ShieldAlert,
  User,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';

const NE_STATES = [
  { code: 'AS', name: 'Assam' },
  { code: 'AR', name: 'Arunachal Pradesh' },
  { code: 'SK', name: 'Sikkim' },
  { code: 'ML', name: 'Meghalaya' },
  { code: 'NL', name: 'Nagaland' },
  { code: 'MN', name: 'Manipur' },
  { code: 'MZ', name: 'Mizoram' },
  { code: 'TR', name: 'Tripura' },
];

export const TopNav: React.FC = () => {
  const {
    selectedStateCode,
    workspace,
    overview,
    selectState,
    setActivePage,
    setMapFocusCoords,
    setInspected,
    setShowOnboarding,
  } = useLogiSliceStore();

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);

  const activeSimCount =
    workspace?.active_scenarios?.length ??
    overview?.state_cards?.reduce((acc: number, s: any) => acc + s.active_disaster_count, 0) ??
    0;

  const hasImportedData = workspace?.data_sources?.some((d: any) => d.classification === 'imported');
  const recentAlerts = overview?.recent_alerts || [];

  const handleSearch = async (val: string) => {
    setQuery(val);
    if (val.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await api.searchState(selectedStateCode, val);
      setSearchResults(res.results || []);
    } catch {
      setSearchResults([]);
    }
  };

  const handlePickResult = (item: any) => {
    setSearchResults([]);
    setQuery(item.label);
    setMapFocusCoords({ lat: item.lat, lng: item.lng, zoom: 10 });
    if (item.type === 'slice' || item.type === 'depot' || item.type === 'destination') {
      setInspected({ kind: item.type, id: item.id });
    }
    setActivePage('live_map');
  };

  return (
    <header className="h-16 bg-[#0E1629] border-b border-[#263248] px-4 flex items-center justify-between gap-3 shrink-0 z-30">
      {/* Left: Brand & Operational Region + State Selector */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={() => setActivePage('overview')}
          className="flex items-center gap-2.5 text-left group"
        >
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-sm">
            <span className="text-white font-black text-sm tracking-tighter">LS</span>
          </div>
          <div className="hidden sm:block">
            <div className="text-base font-bold text-white leading-none tracking-tight">
              LogiSlice
            </div>
            <div className="text-xs text-slate-400 leading-tight mt-0.5">
              NE India Control Tower
            </div>
          </div>
        </button>

        <div className="h-6 w-px bg-[#263248] hidden md:block" />

        {/* State Selector */}
        <div className="relative flex items-center">
          <MapPin className="w-4 h-4 text-violet-400 absolute left-2.5 pointer-events-none" />
          <select
            aria-label="Select North-Eastern State"
            value={selectedStateCode}
            onChange={(e) => selectState(e.target.value, 'state_ops')}
            className="bg-[#182235] border border-[#263248] text-sm font-medium text-white rounded-lg pl-8 pr-8 py-1.5 appearance-none focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            {NE_STATES.map((st) => (
              <option key={st.code} value={st.code}>
                {st.name} ({st.code})
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
        </div>
      </div>

      {/* Center: Global Search */}
      <div className="relative flex-1 max-w-md hidden lg:block">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder={`Search slices, depots, destinations in ${selectedStateCode}...`}
          className="w-full bg-[#182235] border border-[#263248] rounded-lg pl-9 pr-3 py-1.5 text-sm text-slate-100 placeholder-slate-400 focus:outline-none focus:border-violet-500"
        />
        {searchResults.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-[#111827] border border-[#263248] rounded-lg shadow-xl max-h-60 overflow-y-auto z-50">
            {searchResults.map((r, i) => (
              <button
                key={i}
                onClick={() => handlePickResult(r)}
                className="w-full text-left px-3 py-2 text-xs hover:bg-[#1E293B] flex items-center justify-between border-b border-[#1E293B] last:border-0"
              >
                <span className="text-slate-200 truncate">{r.label}</span>
                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 ml-2">
                  {r.type}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Right: Simulation / Data Transparency Badges + Actions */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          title="Permanent indicator: All disaster zones and movements are simulated"
          className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/40 text-amber-300 text-[11px] font-semibold"
        >
          <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
          <span>SIMULATION MODE — NOT A LIVE DISASTER OBSERVATION</span>
        </div>

        <div
          className={`hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] border ${
            hasImportedData
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-blue-500/10 border-blue-500/30 text-blue-300'
          }`}
        >
          <Radio className="w-3 h-3" />
          <span>{hasImportedData ? 'Synthetic + Imported Data' : 'Synthetic Sample Data'}</span>
        </div>

        <div
          className={`px-2 py-1 rounded-md text-[11px] font-medium border ${
            activeSimCount > 0
              ? 'bg-red-500/15 border-red-500/40 text-red-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
          }`}
        >
          {activeSimCount > 0 ? `${activeSimCount} Sim Active` : 'Sim Idle'}
        </div>

        <button
          onClick={() => setShowOnboarding(true)}
          title="Guided Workflow & Onboarding"
          className="p-1.5 rounded-lg bg-[#182235] border border-[#263248] text-slate-300 hover:text-white hover:border-violet-500"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <div className="relative">
          <button
            onClick={() => setShowNotifs((v) => !v)}
            title="Notifications & Alerts"
            className="p-1.5 rounded-lg bg-[#182235] border border-[#263248] text-slate-300 hover:text-white relative"
          >
            <Bell className="w-4 h-4" />
            {recentAlerts.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-[9px] font-bold text-white flex items-center justify-center">
                {Math.min(9, recentAlerts.length)}
              </span>
            )}
          </button>
          {showNotifs && (
            <div className="absolute right-0 mt-2 w-80 bg-[#111827] border border-[#263248] rounded-xl shadow-2xl p-3 z-50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-white">Operational Alerts</span>
                <button
                  onClick={() => setShowNotifs(false)}
                  className="text-[11px] text-slate-400 hover:text-white"
                >
                  Close
                </button>
              </div>
              {recentAlerts.length === 0 ? (
                <p className="text-xs text-slate-400 py-3">
                  No simulated disruptions active. Run a state disaster simulation to test alerts.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {recentAlerts.map((a: any, idx: number) => (
                    <div
                      key={idx}
                      className="p-2 rounded-lg bg-[#182235] border border-[#263248] text-xs"
                    >
                      <div className="font-semibold text-amber-300">{a.title}</div>
                      <div className="text-slate-400 text-[11px] mt-0.5">{a.detail}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-1.5 pl-2 border-l border-[#263248]">
          <div className="w-7 h-7 rounded-full bg-violet-600/30 border border-violet-500/40 flex items-center justify-center">
            <User className="w-3.5 h-3.5 text-violet-300" />
          </div>
          <span className="text-xs text-slate-300 font-medium">Ops Lead</span>
        </div>
      </div>
    </header>
  );
};
