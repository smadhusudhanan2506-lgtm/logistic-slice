import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, FileUp, Settings as SettingsIcon, ShieldAlert } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';

export const SettingsPage: React.FC = () => {
  const { selectedStateCode, workspace, refreshWorkspace, notify, setShowOnboarding } =
    useLogiSliceStore();

  const [sources, setSources] = useState<any[]>([]);
  const [datasetKind, setDatasetKind] = useState('slice_polygon');
  const [file, setFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const loadSources = async () => {
    try {
      const res = await api.getDataSources();
      setSources(res.sources || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSources();
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    setUploadSuccess(null);
    if (!file) {
      setUploadError('Please select a .geojson, .csv, or .kml file first.');
      return;
    }
    try {
      const res = await api.uploadDataset(selectedStateCode, datasetKind, file);
      setUploadSuccess(
        `Imported ${res.imported_count} ${datasetKind} feature(s) from ${res.filename} (marked as "${res.classification}").`
      );
      await loadSources();
      await refreshWorkspace();
      notify(`Uploaded ${res.imported_count} record(s) into ${selectedStateCode}.`);
    } catch (err: any) {
      setUploadError(err.message);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 overflow-y-auto h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-[#263248] rounded-xl p-4">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <SettingsIcon className="w-4 h-4 text-blue-400" />
            Data Sources, Custom GIS Uploads & Platform Settings
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Strict data provenance: distinguishes synthetic demonstration data from operator-imported datasets.
          </p>
        </div>
        <button
          onClick={() => setShowOnboarding(true)}
          className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
        >
          Open Guided Workflow Tour
        </button>
      </div>

      {/* Custom Data Upload */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <FileUp className="w-4 h-4 text-violet-400" />
            Upload Custom Operational Area or Facility Dataset ({selectedStateCode})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Supports GeoJSON (.geojson/.json), CSV (columns: name, lat, lng), and KML (.kml). Uploaded features are explicitly tagged as Imported Data.
          </p>
        </div>

        <form onSubmit={handleUpload} className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <select
            value={datasetKind}
            onChange={(e) => setDatasetKind(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-3 py-2 text-white"
          >
            <option value="slice_polygon">Custom Operational Slice Polygon (GeoJSON/KML)</option>
            <option value="disaster_polygon">Custom Disaster Polygon (GeoJSON/KML)</option>
            <option value="depot">Depot / Warehouse Locations (GeoJSON/CSV)</option>
            <option value="destination">Remote Post / Destination Locations (GeoJSON/CSV)</option>
          </select>

          <input
            type="file"
            accept=".geojson,.json,.csv,.kml"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-3 py-1.5 text-slate-200 file:mr-3 file:py-1 file:px-2 file:rounded file:border-0 file:bg-blue-600 file:text-white file:text-xs"
          />

          <button
            type="submit"
            className="py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
          >
            Validate & Import into {workspace?.state?.name || selectedStateCode}
          </button>
        </form>

        {uploadError && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-xs text-red-300">
            {uploadError}
          </div>
        )}
        {uploadSuccess && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{uploadSuccess}</span>
          </div>
        )}
      </div>

      {/* Data Source Transparency Table */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-400" />
            Data Source Transparency Registry
          </h2>
          <span className="text-[11px] text-amber-300 flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5" /> Live Govt APIs (IMD/CWC/NRSC) not connected unless API keys configured in backend .env
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#263248] text-slate-400">
                <th className="py-2 px-2">Source Name</th>
                <th className="py-2 px-2">Type</th>
                <th className="py-2 px-2">Classification</th>
                <th className="py-2 px-2">Confidence</th>
                <th className="py-2 px-2">Description</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((ds) => (
                <tr key={ds.code} className="border-b border-[#1E293B]">
                  <td className="py-2.5 px-2 font-semibold text-white">{ds.name}</td>
                  <td className="py-2.5 px-2 text-slate-300 capitalize">{ds.data_type}</td>
                  <td className="py-2.5 px-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        ds.classification === 'imported'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : ds.classification === 'estimated'
                          ? 'bg-blue-500/20 text-blue-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {ds.classification}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-slate-200">{Math.round(ds.confidence * 100)}%</td>
                  <td className="py-2.5 px-2 text-slate-400">{ds.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
