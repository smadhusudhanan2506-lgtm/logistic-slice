import React, { useState } from 'react';
import { BrainCircuit, CheckCircle2, Edit3, RefreshCw, XCircle } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';

export const AIDecisionPage: React.FC = () => {
  const { workspace, selectedStateCode, refreshWorkspace, notify } = useLogiSliceStore();
  const [busy, setBusy] = useState(false);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editDepot, setEditDepot] = useState('');
  const [editMode, setEditMode] = useState('');
  const [editNote, setEditNote] = useState('');

  if (!workspace) {
    return <div className="p-6 text-sm text-slate-400">Loading AI Decision Centre...</div>;
  }

  const handleRecalculate = async () => {
    setBusy(true);
    try {
      await api.recalculateAI(selectedStateCode);
      await refreshWorkspace();
      notify(`Recalculated transparent rule-based + NetworkX recommendations for ${workspace.state.name}.`);
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAction = async (recCode: string, status: string) => {
    try {
      await api.actOnRecommendation(recCode, {
        status,
        operator_note: editNote || `Operator marked ${status}`,
        ...(status === 'Modified' ? { modified_depot: editDepot, modified_mode: editMode } : {}),
      });
      setEditingCode(null);
      await refreshWorkspace();
      notify(`Recommendation ${recCode} marked as ${status}.`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-[#263248] rounded-xl p-4">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <BrainCircuit className="w-4 h-4 text-violet-400" />
            AI Decision Centre — {workspace.state.name}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Transparent rule-based + NetworkX graph analysis + SciPy linear optimisation. Does not fabricate trained ML claims.
          </p>
        </div>
        <button
          disabled={busy}
          onClick={handleRecalculate}
          className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          Recalculate Recommendations
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {workspace.recommendations.map((rec) => (
          <div
            key={rec.rec_code}
            className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3 flex flex-col justify-between"
          >
            <div className="space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-mono text-violet-300">{rec.rec_code}</span>
                  <h3 className="text-sm font-bold text-white">{rec.title}</h3>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 text-[10px] font-semibold">
                    {Math.round(rec.data_confidence * 100)}% Confidence
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      rec.status === 'Approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : rec.status === 'Rejected'
                        ? 'bg-red-500/20 text-red-300'
                        : rec.status === 'Modified'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-700 text-slate-200'
                    }`}
                  >
                    {rec.status}
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-[#182235] border border-[#263248] text-slate-100">
                {rec.recommendation}
              </div>

              <div className="space-y-1 text-[11px]">
                <div><span className="text-slate-400">Reason:</span> <span className="text-slate-200">{rec.reason}</span></div>
                <div><span className="text-slate-400">Affected Slices:</span> <span className="text-orange-300 font-mono">{rec.affected_slices.join(', ') || 'Baseline Monitoring'}</span></div>
                <div><span className="text-slate-400">Suggested Depot:</span> <span className="text-emerald-300 font-semibold">{rec.suggested_depot}</span></div>
                <div><span className="text-slate-400">Suggested Route:</span> <span className="text-blue-300">{rec.suggested_route}</span></div>
                <div><span className="text-slate-400">Transport Mode:</span> <span className="text-white">{rec.transport_mode}</span></div>
                <div><span className="text-slate-400">Expected Benefit:</span> <span className="text-emerald-200">{rec.expected_benefit}</span></div>
                <div className="p-2 rounded bg-amber-500/5 border border-amber-500/20 text-amber-200/90 mt-1">
                  <strong>Assumptions / Data Gaps:</strong> {rec.assumptions_or_gaps}
                </div>
              </div>

              {editingCode === rec.rec_code && (
                <div className="p-3 rounded-lg bg-[#0E1629] border border-violet-500/40 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={editDepot}
                      onChange={(e) => setEditDepot(e.target.value)}
                      placeholder="Override Depot ID"
                      className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white"
                    />
                    <input
                      value={editMode}
                      onChange={(e) => setEditMode(e.target.value)}
                      placeholder="Override Mode"
                      className="bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white"
                    />
                  </div>
                  <input
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="Operator justification note..."
                    className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1 text-white"
                  />
                  <button
                    onClick={() => handleAction(rec.rec_code, 'Modified')}
                    className="px-3 py-1 rounded bg-violet-600 text-white font-semibold"
                  >
                    Save Modification
                  </button>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-[#263248] flex items-center gap-2 text-xs">
              <button
                onClick={() => handleAction(rec.rec_code, 'Approved')}
                className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve
              </button>
              <button
                onClick={() => {
                  setEditingCode(editingCode === rec.rec_code ? null : rec.rec_code);
                  setEditDepot(rec.suggested_depot);
                  setEditMode(rec.transport_mode);
                }}
                className="flex-1 py-1.5 rounded-lg bg-[#182235] hover:bg-[#22304A] border border-[#263248] text-slate-200 flex items-center justify-center gap-1"
              >
                <Edit3 className="w-3.5 h-3.5" /> Modify
              </button>
              <button
                onClick={() => handleAction(rec.rec_code, 'Rejected')}
                className="flex-1 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 flex items-center justify-center gap-1"
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
