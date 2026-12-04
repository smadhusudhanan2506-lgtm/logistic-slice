import React, { useEffect, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { DonutChart, SimpleBarChart, SparkLineChart } from '../components/Charts';
import { api } from '../api/client';

export const ReportsAnalyticsPage: React.FC = () => {
  const { selectedStateCode, workspace } = useLogiSliceStore();
  const [scopeAll, setScopeAll] = useState(false);
  const [analytics, setAnalytics] = useState<any>(null);

  useEffect(() => {
    api
      .getAnalytics(scopeAll ? undefined : selectedStateCode)
      .then(setAnalytics)
      .catch(() => setAnalytics(null));
  }, [selectedStateCode, scopeAll, workspace?.latest_simulation?.run_code]);

  if (!analytics) {
    return <div className="p-6 text-sm text-slate-400">Loading analytics...</div>;
  }

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-[#263248] rounded-xl p-4">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-400" />
            Reports & Operational Analytics
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Calculated from live simulation database state (synthetic sample operations).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            onClick={() => setScopeAll(false)}
            className={`px-3 py-1.5 rounded-lg ${!scopeAll ? 'bg-blue-600 text-white' : 'bg-[#182235] text-slate-300'}`}
          >
            {selectedStateCode} Scope
          </button>
          <button
            onClick={() => setScopeAll(true)}
            className={`px-3 py-1.5 rounded-lg ${scopeAll ? 'bg-blue-600 text-white' : 'bg-[#182235] text-slate-300'}`}
          >
            All 8 NE States
          </button>
          <a
            href={`/api/states/${selectedStateCode}/reports/csv`}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Export CSV
          </a>
          <a
            href={`/api/states/${selectedStateCode}/reports/pdf`}
            className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" /> Export PDF
          </a>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            Channel-wise Allocation (Required vs Allocated)
          </h2>
          <SimpleBarChart
            primaryLabel="Required Units"
            secondaryLabel="Allocated Units"
            data={analytics.channel_allocation.map((c: any) => ({
              label: c.channel,
              value: c.required,
              secondaryValue: c.allocated,
            }))}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            District-wise Critical vs Regular Demand
          </h2>
          <SimpleBarChart
            primaryLabel="Critical Demand"
            secondaryLabel="Regular Demand"
            data={analytics.district_demand.slice(0, 7).map((d: any) => ({
              label: d.district.split(' ')[0],
              value: d.critical,
              secondaryValue: d.regular,
            }))}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            Geographical Slice Status Breakdown
          </h2>
          <DonutChart
            centerLabel="Slices"
            segments={[
              { name: 'Unaffected', value: analytics.slice_status[0]?.value ?? 0, color: '#10B981' },
              { name: 'Partially Affected', value: analytics.slice_status[1]?.value ?? 0, color: '#F97316' },
              { name: 'Fully Affected', value: analytics.slice_status[2]?.value ?? 0, color: '#EF4444' },
            ]}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            Transport Segment Accessibility
          </h2>
          <DonutChart
            centerLabel="Segments"
            segments={[
              { name: 'Open', value: analytics.transport_status[0]?.value ?? 0, color: '#10B981' },
              { name: 'Partially Accessible', value: analytics.transport_status[1]?.value ?? 0, color: '#EAB308' },
              { name: 'High Risk', value: analytics.transport_status[2]?.value ?? 0, color: '#F97316' },
              { name: 'Blocked', value: analytics.transport_status[3]?.value ?? 0, color: '#EF4444' },
            ]}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            Depot Storage Utilisation (%)
          </h2>
          <SimpleBarChart
            valueSuffix="%"
            data={analytics.depot_utilisation.slice(0, 8).map((d: any) => ({
              label: d.depot_id.replace(`${selectedStateCode}-`, ''),
              value: d.utilisation_pct,
              color: d.utilisation_pct > 80 ? '#F97316' : '#3B82F6',
            }))}
          />
        </div>

        <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
          <h2 className="text-xs font-bold uppercase text-white mb-3">
            State Risk Score Profile (%)
          </h2>
          <SparkLineChart
            points={analytics.state_risk.map((s: any) => ({
              label: s.state_code,
              value: Math.round(s.avg_risk_score * 100),
            }))}
          />
        </div>
      </div>
    </div>
  );
};
