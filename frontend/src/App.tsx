import React, { useEffect } from 'react';
import { TopNav } from './components/TopNav';
import { Sidebar } from './components/Sidebar';
import { GisMap } from './components/GisMap';
import { InspectorPanel } from './components/InspectorPanel';
import { OnboardingModal } from './components/OnboardingModal';
import { OverviewPage } from './pages/OverviewPage';
import { StateWorkspacePage } from './pages/StateWorkspacePage';
import { DynamicSlicingPage } from './pages/DynamicSlicingPage';
import { DisasterSimulatorPage } from './pages/DisasterSimulatorPage';
import { SupplyChainPage } from './pages/SupplyChainPage';
import { TransportationPage } from './pages/TransportationPage';
import { InventoryPage } from './pages/InventoryPage';
import { AIDecisionPage } from './pages/AIDecisionPage';
import { ShipmentsPage } from './pages/ShipmentsPage';
import { ReportsAnalyticsPage } from './pages/ReportsAnalyticsPage';
import { SettingsPage } from './pages/SettingsPage';
import { TestCasesPage } from './pages/TestCasesPage';
import { RegionalSupplyPage } from './pages/RegionalSupplyPage';
import { CapacitySlicingPage } from './pages/CapacitySlicingPage';
import { CrossBorderIntelPage } from './pages/crossborder/CrossBorderIntelPage';
import { InternationalSupplyMapPage } from './pages/crossborder/InternationalSupplyMapPage';
import { DependencyAnalysisPage } from './pages/crossborder/DependencyAnalysisPage';
import { BlockadeSimulatorPage } from './pages/crossborder/BlockadeSimulatorPage';
import { UpcomingShortagesPage } from './pages/crossborder/UpcomingShortagesPage';
import { PreemptivePositioningPage } from './pages/crossborder/PreemptivePositioningPage';
import { useLogiSliceStore } from './store/useLogiSliceStore';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export function App() {
  const {
    activePage,
    selectedStateCode,
    loadOverview,
    selectState,
    loadCatalog,
    toast,
    clearToast,
    error,
    clearError,
  } = useLogiSliceStore();

  useEffect(() => {
    loadOverview();
    loadCatalog();
    selectState(selectedStateCode);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(clearToast, 5000);
    return () => clearTimeout(t);
  }, [toast, clearToast]);

  const renderMainContent = () => {
    switch (activePage) {
      case 'overview':
        return <OverviewPage />;
      case 'state_ops':
        return <StateWorkspacePage />;
      case 'live_map':
        return (
          <div className="flex-1 flex h-full overflow-hidden">
            <div className="flex-1 min-w-0 h-full">
              <GisMap />
            </div>
            <InspectorPanel />
          </div>
        );
      case 'slicing':
        return <DynamicSlicingPage />;
      case 'capacity_slicing':
        return <CapacitySlicingPage />;
      case 'simulator':
        return <DisasterSimulatorPage />;
      case 'supply_chain':
        return <SupplyChainPage />;
      case 'regional_supply':
        return <RegionalSupplyPage />;
      case 'transportation':
        return <TransportationPage />;
      case 'inventory':
        return <InventoryPage />;
      case 'ai_centre':
        return <AIDecisionPage />;
      case 'shipments':
        return <ShipmentsPage />;
      case 'reports':
        return <ReportsAnalyticsPage />;
      case 'test_cases':
        return <TestCasesPage />;
      case 'settings':
        return <SettingsPage />;
      case 'cross_border_intel':
        return <CrossBorderIntelPage />;
      case 'intl_map':
        return <InternationalSupplyMapPage />;
      case 'dependency_analysis':
        return <DependencyAnalysisPage />;
      case 'blockade_sim':
        return <BlockadeSimulatorPage />;
      case 'upcoming_shortages':
        return <UpcomingShortagesPage />;
      case 'preemptive_positioning':
        return <PreemptivePositioningPage />;
      default:
        return <OverviewPage />;
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0B1120] text-slate-100 overflow-hidden">
      <TopNav />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar />
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative">
          {error && (
            <div className="bg-red-950/90 border-b border-red-500/40 px-4 py-2 text-xs text-red-200 flex items-center justify-between shrink-0">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                {error}
              </span>
              <button onClick={clearError} className="text-red-300 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {renderMainContent()}

          {toast && (
            <div className="fixed bottom-4 right-4 z-[900] max-w-sm bg-[#111827] border border-emerald-500/50 text-emerald-200 px-3.5 py-2.5 rounded-xl shadow-2xl text-xs flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="flex-1">{toast}</span>
              <button onClick={clearToast} className="text-slate-400 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </main>
      </div>

      <OnboardingModal />
    </div>
  );
}

export default App;
