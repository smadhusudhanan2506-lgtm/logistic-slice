import React, { useEffect, useState } from 'react';
import { Database, Download, Edit3, FileUp, Plus, Trash2 } from 'lucide-react';
import { useLogiSliceStore } from '../../store/useLogiSliceStore';
import { api } from '../../api/client';

const EMPTY_FORM = {
  supplier_country: 'Bangladesh',
  receiving_state: 'TR',
  receiving_district: 'West Tripura (Agartala)',
  receiving_slice: '',
  product_name: '',
  product_category: 'Medicine',
  supply_channel: 'CRITICAL',
  supply_quantity: 1000,
  supply_unit: 'units',
  estimated_supply_share: 50,
  replenishment_frequency_days: 10,
  lead_time_days: 3,
  current_stock: 2000,
  reserved_stock: 200,
  avg_daily_consumption: 100,
  alternative_supplier: 'Domestic Regional Hub',
  domestic_alternative_depot: 'AS-WH-GHY',
  import_gateway_or_corridor: 'Dhaka - Akhaura - Agartala Corridor',
  data_source: 'Operator Manual Entry',
  verification_status: 'Verified',
  is_synthetic: false,
};

export const DependencyAnalysisPage: React.FC = () => {
  const { crossBorderData, loadCrossBorder, refreshWorkspace, notify } = useLogiSliceStore();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<any>(EMPTY_FORM);
  const [filterCountry, setFilterCountry] = useState('All');
  const [filterState, setFilterState] = useState('All');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  useEffect(() => {
    if (!crossBorderData) loadCrossBorder();
  }, [crossBorderData, loadCrossBorder]);

  const deps = (crossBorderData?.dependencies || []).filter((d: any) => {
    if (filterCountry !== 'All' && d.supplier_country !== filterCountry) return false;
    if (filterState !== 'All' && d.receiving_state !== filterState) return false;
    return true;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingId) {
        await api.crossBorder.updateDependency(editingId, form);
        notify(`Updated dependency ${editingId}.`);
      } else {
        const res = await api.crossBorder.createDependency(form);
        notify(`Added dependency ${res.dependency_id}.`);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await refreshWorkspace();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const handleEdit = (d: any) => {
    setEditingId(d.dependency_id);
    setForm({
      supplier_country: d.supplier_country,
      receiving_state: d.receiving_state,
      receiving_district: d.receiving_district,
      receiving_slice: d.receiving_slice || '',
      product_name: d.product_name,
      product_category: d.product_category,
      supply_channel: d.base_channel || d.supply_channel,
      supply_quantity: d.supply_quantity,
      supply_unit: d.supply_unit,
      estimated_supply_share: d.estimated_supply_share,
      replenishment_frequency_days: d.replenishment_frequency_days,
      lead_time_days: d.lead_time_days,
      current_stock: d.current_stock,
      reserved_stock: d.reserved_stock,
      avg_daily_consumption: d.avg_daily_consumption,
      alternative_supplier: d.alternative_supplier,
      domestic_alternative_depot: d.domestic_alternative_depot,
      import_gateway_or_corridor: d.import_gateway_or_corridor,
      data_source: d.data_source,
      verification_status: d.verification_status,
      is_synthetic: d.is_synthetic,
    });
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm(`Delete cross-border dependency ${id}?`)) return;
    try {
      await api.crossBorder.deleteDependency(id);
      await refreshWorkspace();
      notify(`Deleted dependency ${id}.`);
    } catch (err: any) {
      notify(err.message);
    }
  };

  const handleCsvUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;
    try {
      const res = await api.crossBorder.uploadDependencies(uploadFile);
      setUploadFile(null);
      await refreshWorkspace();
      notify(`Imported ${res.imported_count} cross-border dependencies from ${res.filename}.`);
    } catch (err: any) {
      notify(err.message);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-400" />
            Configurable Country-State-Product Dependency Database
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Sample rows are clearly marked DEMO DATA. Add, edit, delete, or upload your verified CSV datasets without code changes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <a
            href="/api/cross-border/dependencies/template"
            className="px-3 py-1.5 rounded-lg bg-[#182235] border border-[#263248] text-slate-200 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            CSV Template
          </a>
          <button
            onClick={() => {
              setEditingId(null);
              setForm(EMPTY_FORM);
              setShowForm((v) => !v);
            }}
            className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Dependency
          </button>
        </div>
      </div>

      {/* CSV Upload Bar */}
      <form
        onSubmit={handleCsvUpload}
        className="bg-[#111827] border border-[#263248] rounded-xl p-3 flex flex-wrap items-center gap-3 text-xs"
      >
        <FileUp className="w-4 h-4 text-violet-400 shrink-0" />
        <span className="text-slate-300 font-medium">Import Structured CSV Dataset:</span>
        <input
          type="file"
          accept=".csv"
          onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
          className="text-slate-300 file:mr-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:bg-[#182235] file:text-blue-300"
        />
        <button
          disabled={!uploadFile}
          type="submit"
          className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-semibold"
        >
          Validate & Import CSV
        </button>
      </form>

      {/* Manual Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#111827] border border-violet-500/40 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs"
        >
          <Field label="Supplier Country">
            <input
              required
              value={form.supplier_country}
              onChange={(e) => setForm({ ...form, supplier_country: e.target.value })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
              placeholder="e.g. Bangladesh or future country"
            />
          </Field>
          <Field label="Receiving State">
            <select
              value={form.receiving_state}
              onChange={(e) => setForm({ ...form, receiving_state: e.target.value })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            >
              {['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Receiving District">
            <input
              required
              value={form.receiving_district}
              onChange={(e) => setForm({ ...form, receiving_district: e.target.value })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            />
          </Field>
          <Field label="Product Name">
            <input
              required
              value={form.product_name}
              onChange={(e) => setForm({ ...form, product_name: e.target.value })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            />
          </Field>
          <Field label="Product Category">
            <select
              value={form.product_category}
              onChange={(e) => setForm({ ...form, product_category: e.target.value })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            >
              {['Medicine', 'Food', 'Water', 'Fuel', 'Equipment', 'Emergency Supplies', 'Other Essentials'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Supply Channel">
            <select
              value={form.supply_channel}
              onChange={(e) => setForm({ ...form, supply_channel: e.target.value })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            >
              <option value="CRITICAL">CRITICAL</option>
              <option value="REGULAR">REGULAR</option>
              <option value="BULK">BULK</option>
            </select>
          </Field>
          <Field label="Current Stock">
            <input
              type="number"
              value={form.current_stock}
              onChange={(e) => setForm({ ...form, current_stock: Number(e.target.value) })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            />
          </Field>
          <Field label="Reserved Stock">
            <input
              type="number"
              value={form.reserved_stock}
              onChange={(e) => setForm({ ...form, reserved_stock: Number(e.target.value) })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            />
          </Field>
          <Field label="Avg Daily Demand">
            <input
              type="number"
              value={form.avg_daily_consumption}
              onChange={(e) => setForm({ ...form, avg_daily_consumption: Number(e.target.value) })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            />
          </Field>
          <Field label="Incoming Batch Qty / Freq (d)">
            <div className="flex gap-1.5">
              <input
                type="number"
                value={form.supply_quantity}
                onChange={(e) => setForm({ ...form, supply_quantity: Number(e.target.value) })}
                className="w-1/2 bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
              />
              <input
                type="number"
                value={form.replenishment_frequency_days}
                onChange={(e) => setForm({ ...form, replenishment_frequency_days: Number(e.target.value) })}
                className="w-1/2 bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
              />
            </div>
          </Field>
          <Field label="Import Gateway / Corridor">
            <input
              value={form.import_gateway_or_corridor}
              onChange={(e) => setForm({ ...form, import_gateway_or_corridor: e.target.value })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            />
          </Field>
          <Field label="Domestic Alt Depot">
            <input
              value={form.domestic_alternative_depot}
              onChange={(e) => setForm({ ...form, domestic_alternative_depot: e.target.value })}
              className="w-full bg-[#182235] border border-[#263248] rounded px-2 py-1.5 text-white"
            />
          </Field>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3 py-1.5 rounded bg-[#182235] text-slate-300"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 rounded bg-emerald-600 text-white font-semibold">
              {editingId ? 'Save Changes' : 'Create Dependency'}
            </button>
          </div>
        </form>
      )}

      {/* Dependencies Table */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-white">Configured Dependencies ({deps.length})</div>
          <div className="flex gap-2">
            <select
              value={filterCountry}
              onChange={(e) => setFilterCountry(e.target.value)}
              className="bg-[#182235] border border-[#263248] rounded px-2.5 py-1 text-white"
            >
              <option value="All">All Supplier Countries</option>
              {(crossBorderData?.countries || []).map((c: any) => (
                <option key={c.code} value={c.name}>{c.name}</option>
              ))}
            </select>
            <select
              value={filterState}
              onChange={(e) => setFilterState(e.target.value)}
              className="bg-[#182235] border border-[#263248] rounded px-2.5 py-1 text-white"
            >
              <option value="All">All Receiving States</option>
              {['AS', 'AR', 'SK', 'ML', 'NL', 'MN', 'MZ', 'TR'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#263248] text-slate-400">
                <th className="py-2 px-2">ID / Verification</th>
                <th className="py-2 px-2">Supplier → State</th>
                <th className="py-2 px-2">Product (Category)</th>
                <th className="py-2 px-2">Corridor</th>
                <th className="py-2 px-2">Stock / Reserved</th>
                <th className="py-2 px-2">Daily / Incoming</th>
                <th className="py-2 px-2">Alt Depot</th>
                <th className="py-2 px-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {deps.map((d: any) => (
                <tr key={d.dependency_id} className="border-b border-[#1E293B]">
                  <td className="py-2 px-2">
                    <div className="font-mono text-blue-300">{d.dependency_id}</div>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded ${
                        d.is_synthetic ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {d.is_synthetic ? 'DEMO DATA' : d.verification_status}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-white font-medium">
                    {d.supplier_country} → <b>{d.receiving_state}</b>
                    <div className="text-[10px] text-slate-400">{d.receiving_district}</div>
                  </td>
                  <td className="py-2 px-2 text-slate-200">
                    {d.product_name}
                    <div className="text-[10px] text-slate-400">{d.product_category} · {d.supply_channel}</div>
                  </td>
                  <td className="py-2 px-2 text-slate-300 max-w-[180px] truncate">{d.import_gateway_or_corridor}</td>
                  <td className="py-2 px-2 text-slate-200">
                    {d.current_stock} / <span className="text-amber-300">{d.reserved_stock}</span>
                  </td>
                  <td className="py-2 px-2 text-slate-300">
                    {d.avg_daily_consumption}/d · +{d.supply_quantity} q{d.replenishment_frequency_days}d
                  </td>
                  <td className="py-2 px-2 text-emerald-300 font-mono">{d.domestic_alternative_depot}</td>
                  <td className="py-2 px-2">
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => handleEdit(d)}
                        className="p-1 rounded bg-[#182235] hover:bg-blue-600/30 text-blue-300"
                        title="Edit"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(d.dependency_id)}
                        className="p-1 rounded bg-[#182235] hover:bg-red-600/30 text-red-300"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <label className="block text-[11px] text-slate-400 mb-1">{label}</label>
    {children}
  </div>
);
