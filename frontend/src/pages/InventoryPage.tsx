import React, { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Warehouse } from 'lucide-react';
import { useLogiSliceStore } from '../store/useLogiSliceStore';
import { api } from '../api/client';

export const InventoryPage: React.FC = () => {
  const { selectedStateCode, refreshWorkspace, notify } = useLogiSliceStore();
  const [depots, setDepots] = useState<any[]>([]);
  const [scopeAll, setScopeAll] = useState(false);
  const [selectedDepot, setSelectedDepot] = useState('');
  const [category, setCategory] = useState('Medicine');
  const [channel, setChannel] = useState('CRITICAL');
  const [qty, setQty] = useState(100);

  const loadInv = async () => {
    try {
      const res = await api.getInventory(scopeAll ? undefined : selectedStateCode);
      setDepots(res.depots || []);
      if (res.depots?.length && !selectedDepot) {
        setSelectedDepot(res.depots[0].depot_id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadInv();
  }, [selectedStateCode, scopeAll]);

  const handleTransaction = async (action: 'replenish' | 'dispatch') => {
    if (!selectedDepot) return;
    try {
      await api.adjustInventory({
        depot_id: selectedDepot,
        category,
        channel,
        delta_qty: qty,
        action,
      });
      await loadInv();
      await refreshWorkspace();
      notify(`Confirmed ${action} of ${qty} units (${category}) at ${selectedDepot}.`);
    } catch (e: any) {
      notify(e.message);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 overflow-y-auto h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-[#263248] rounded-xl p-4">
        <div>
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <Warehouse className="w-4 h-4 text-emerald-400" />
            Inventory & Warehouse Management
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Stock changes only on confirmed replenishment or dispatch transactions — never silently during disaster simulation.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            onClick={() => setScopeAll(false)}
            className={`px-3 py-1.5 rounded-lg ${!scopeAll ? 'bg-blue-600 text-white' : 'bg-[#182235] text-slate-300'}`}
          >
            {selectedStateCode} Only
          </button>
          <button
            onClick={() => setScopeAll(true)}
            className={`px-3 py-1.5 rounded-lg ${scopeAll ? 'bg-blue-600 text-white' : 'bg-[#182235] text-slate-300'}`}
          >
            All 8 NE States
          </button>
        </div>
      </div>

      {/* Confirmed Inventory Transaction Box */}
      <div className="bg-[#111827] border border-[#263248] rounded-xl p-4">
        <div className="text-xs font-bold text-white uppercase mb-3">
          Confirm Stock Replenishment / Dispatch Transaction
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <select
            value={selectedDepot}
            onChange={(e) => setSelectedDepot(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2 text-white lg:col-span-2"
          >
            {depots.map((d) => (
              <option key={d.depot_id} value={d.depot_id}>
                {d.name} ({d.state_code})
              </option>
            ))}
          </select>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2 text-white"
          >
            <option value="Medicine">Medicine</option>
            <option value="Emergency Supplies">Emergency Supplies</option>
            <option value="Food">Food</option>
            <option value="Water">Water</option>
            <option value="Fuel">Fuel</option>
            <option value="Equipment">Equipment</option>
            <option value="Other Essentials">Other Essentials</option>
          </select>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2 text-white"
          >
            <option value="CRITICAL">CRITICAL</option>
            <option value="REGULAR">REGULAR</option>
            <option value="BULK">BULK</option>
          </select>
          <input
            type="number"
            min={1}
            value={qty}
            onChange={(e) => setQty(Number(e.target.value))}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-2 text-white"
          />
          <div className="flex gap-1.5">
            <button
              onClick={() => handleTransaction('replenish')}
              className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
            <button
              onClick={() => handleTransaction('dispatch')}
              className="flex-1 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold"
            >
              Dispatch
            </button>
          </div>
        </div>
      </div>

      {/* Depots Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {depots.map((dep) => (
          <div key={dep.depot_id} className="bg-[#111827] border border-[#263248] rounded-xl p-4 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-sm font-bold text-white">{dep.name}</div>
                <div className="text-[11px] text-slate-400">
                  {dep.depot_id} · {dep.facility_type} · {dep.state_name}
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                  dep.operational_status === 'Operational'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-red-500/20 text-red-300'
                }`}
              >
                {dep.operational_status}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="bg-[#182235] p-2 rounded">
                <div className="text-slate-400 text-[10px]">Current Stock</div>
                <div className="font-bold text-white">{dep.current_stock}</div>
              </div>
              <div className="bg-[#182235] p-2 rounded">
                <div className="text-slate-400 text-[10px]">Reserved</div>
                <div className="font-bold text-amber-300">{dep.reserved_stock}</div>
              </div>
              <div className="bg-[#182235] p-2 rounded">
                <div className="text-slate-400 text-[10px]">Available / Cap</div>
                <div className="font-bold text-emerald-300">
                  {dep.available_stock} / {dep.storage_capacity}
                </div>
              </div>
            </div>

            {dep.low_stock_alerts?.length > 0 && (
              <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-[11px] text-red-300 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Low Stock: {dep.low_stock_alerts.join(' | ')}</span>
              </div>
            )}

            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="border-b border-[#263248] text-slate-400">
                  <th className="py-1.5">Category</th>
                  <th className="py-1.5">Channel</th>
                  <th className="py-1.5">Available</th>
                  <th className="py-1.5">Incoming / Out</th>
                  <th className="py-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {dep.items.map((it: any) => (
                  <tr key={it.id} className="border-b border-[#1E293B]">
                    <td className="py-1.5 text-slate-200">{it.category}</td>
                    <td className="py-1.5 text-blue-300 font-semibold">{it.channel}</td>
                    <td className="py-1.5 text-white font-semibold">{it.available_stock}</td>
                    <td className="py-1.5 text-slate-400">
                      +{it.incoming_qty} / -{it.outgoing_qty}
                    </td>
                    <td className="py-1.5">
                      <span className={it.replenishment_status === 'Low Stock' ? 'text-red-300' : 'text-emerald-300'}>
                        {it.replenishment_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
};
