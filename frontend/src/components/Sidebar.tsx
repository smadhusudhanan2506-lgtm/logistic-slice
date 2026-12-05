import React from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Boxes,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Database,
  Flame,
  FlaskConical,
  Globe,
  Globe2,
  Grid,
  LayoutDashboard,
  Map as MapIcon,
  Network,
  Package,
  Settings,
  ShieldBan,
  Truck,
  Warehouse,
} from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { NavPage } from '../types/logislice';

const NAV_ITEMS: { id: NavPage; label: string; icon: React.ComponentType<any> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'state_ops', label: 'State Operations', icon: Globe },
  { id: 'live_map', label: 'Live GIS Map', icon: MapIcon },
  { id: 'slicing', label: 'Dynamic Slicing', icon: Grid },
  { id: 'capacity_slicing', label: 'Capacity Slicing (Demo)', icon: Boxes },
  { id: 'simulator', label: 'Disaster Simulator', icon: Flame },
  { id: 'supply_chain', label: 'Supply Chain', icon: Package },
  { id: 'transportation', label: 'Transportation', icon: Network },
  { id: 'inventory', label: 'Inventory & Warehouses', icon: Warehouse },
  { id: 'ai_centre', label: 'AI Decision Centre', icon: BrainCircuit },
  { id: 'shipments', label: 'Shipment Tracking', icon: Truck },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
  { id: 'test_cases', label: 'Test Cases (Demo)', icon: FlaskConical },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const CROSS_BORDER_ITEMS: { id: NavPage; label: string; icon: React.ComponentType<any> }[] = [
  { id: 'cross_border_intel', label: 'Cross-Border Supply Intelligence', icon: Globe2 },
  { id: 'intl_map', label: 'International Supply Map', icon: MapIcon },
  { id: 'dependency_analysis', label: 'Country Dependency Analysis', icon: Database },
  { id: 'blockade_sim', label: 'Corridor Blockade Simulator', icon: ShieldBan },
  { id: 'upcoming_shortages', label: 'Upcoming Shortages', icon: AlertTriangle },
  { id: 'preemptive_positioning', label: 'Pre-Emptive Stock Positioning', icon: Boxes },
];

export const Sidebar: React.FC = () => {
  const { activePage, setActivePage, sidebarCollapsed, toggleSidebar, selectedStateCode } =
    useLogiSliceStore();

  return (
    <aside
      className={`bg-[#0E1629] border-r border-[#263248] flex flex-col justify-between transition-all duration-200 shrink-0 ${
        sidebarCollapsed ? 'w-16' : 'w-64'
      }`}
    >
      <div className="p-3 space-y-1 overflow-y-auto">
        {!sidebarCollapsed && (
          <div className="px-2.5 py-1.5 mb-1 flex items-center justify-between text-xs uppercase tracking-wider text-slate-400 font-semibold">
            <span>Control Modules</span>
            <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
              {selectedStateCode}
            </span>
          </div>
        )}
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActivePage(item.id)}
              title={item.label}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors ${
                active
                  ? 'bg-gradient-to-r from-blue-600/25 to-violet-600/20 text-white border border-blue-500/40'
                  : 'text-slate-300 hover:text-white hover:bg-[#182235]'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`}
              />
              {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}

        {!sidebarCollapsed ? (
          <div className="px-2.5 pt-3 pb-1 text-xs uppercase tracking-wider text-violet-300 font-semibold border-t border-[#263248] mt-2">
            Cross-Border Intelligence
          </div>
        ) : (
          <div className="border-t border-[#263248] my-2" />
        )}
        {CROSS_BORDER_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActivePage(item.id)}
              title={item.label}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors ${
                active
                  ? 'bg-gradient-to-r from-violet-600/30 to-blue-600/20 text-white border border-violet-500/40'
                  : 'text-slate-300 hover:text-white hover:bg-[#182235]'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${active ? 'text-violet-400' : 'text-slate-400'}`}
              />
              {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </div>

      <div className="p-2.5 border-t border-[#263248] space-y-2">
        {!sidebarCollapsed && (
          <div className="px-2.5 py-2 rounded-lg bg-[#182235] border border-[#263248] text-[10px] text-slate-400">
            <div className="flex items-center gap-1.5 text-slate-200 font-semibold mb-0.5">
              <Activity className="w-3 h-3 text-emerald-400" />
              Slicing + NetworkX Active
            </div>
            <div>Slice the Risk. Optimise the Route.</div>
          </div>
        )}
        <button
          onClick={toggleSidebar}
          className="w-full flex items-center justify-center gap-2 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2D46] text-slate-300 text-xs border border-[#263248]"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <>
              <ChevronLeft className="w-4 h-4" />
              <span>Collapse Sidebar</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
