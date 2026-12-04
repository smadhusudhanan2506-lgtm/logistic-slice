import React from 'react';
import { ArrowRight, CheckCircle2, Play, X } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';

const STEPS = [
  '1. Choose any of the 8 North-Eastern states (e.g. Assam, Arunachal Pradesh, Sikkim).',
  '2. Open its independent Satellite / Terrain / Street GIS map.',
  '3. Choose Dynamic Slicing method (Grid, Hexagonal H3-compatible, District, or Custom Polygon).',
  '4. Configure or draw a simulated disaster scenario on the map.',
  '5. Run Simulation to immediately compute affected slices & blocked transport segments.',
  '6. Click any slice or road segment to inspect details in the Slice / Segment Inspector.',
  '7. Review accessible depots & NetworkX multi-modal alternative routes (Road/Rail/Water/Heli).',
  '8. Recalculate dynamic CRITICAL, REGULAR & BULK channels via the SciPy optimiser.',
  '9. Compare Original vs Disaster-Adjusted logistics plans side by side.',
  '10. Approve recommendations in AI Decision Centre & export CSV/PDF reports.',
];

export const OnboardingModal: React.FC = () => {
  const { showOnboarding, setShowOnboarding, selectState, refreshWorkspace, notify } =
    useLogiSliceStore();

  if (!showOnboarding) return null;

  const launchDemo = async () => {
    setShowOnboarding(false);
    try {
      await api.simulateDisaster('AS', {
        disaster_type: 'Flood',
        intensity: 4.2,
        duration_hours: 36,
        scenario_name: 'Assam Guided Flood Demonstration',
        center_lat: 27.43,
        center_lng: 94.68,
        radius_km: 38,
      });
      await selectState('AS', 'state_ops');
      await refreshWorkspace();
      notify('Assam Guided Flood Demonstration started!');
    } catch (e: any) {
      notify(e.message);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#111827] border border-[#263248] rounded-2xl max-w-xl w-full p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-base font-bold text-white">
              Welcome to LogiSlice — Guided Operational Workflow
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Slice the Risk. Optimise the Route. Deliver Without Delay.
            </p>
          </div>
          <button
            onClick={() => setShowOnboarding(false)}
            className="p-1 rounded hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
          {STEPS.map((st, i) => (
            <div
              key={i}
              className="flex items-start gap-2 text-xs text-slate-200 bg-[#182235] border border-[#263248] rounded-lg px-3 py-2"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-violet-400 shrink-0 mt-0.5" />
              <span>{st}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#263248] text-xs">
          <button
            onClick={() => setShowOnboarding(false)}
            className="px-3 py-2 rounded-lg bg-[#182235] text-slate-300 hover:text-white"
          >
            Explore Manually
          </button>
          <button
            onClick={launchDemo}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 text-white font-semibold flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            Launch Assam Flood Demo
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
