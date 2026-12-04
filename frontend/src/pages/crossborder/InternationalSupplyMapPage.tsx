import React, { useEffect, useState } from 'react';
import { Globe2, Package } from 'lucide-react';
import { useLogiSliceStore } from '../../store/useLogiSliceStore';
import { InternationalGisMap } from '../../components/InternationalGisMap';

export const InternationalSupplyMapPage: React.FC = () => {
  const { crossBorderData, loadCrossBorder } = useLogiSliceStore();
  const [highlightProduct, setHighlightProduct] = useState('');

  useEffect(() => {
    if (!crossBorderData) loadCrossBorder();
  }, [crossBorderData, loadCrossBorder]);

  const products: string[] = Array.from(
    new Set((crossBorderData?.dependencies || []).map((d: any) => d.product_name))
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="bg-[#111827] border-b border-[#263248] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-sm font-bold text-white flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-violet-400" />
            International Supply Network & Geographical Hazard Map
          </h1>
          <p className="text-[11px] text-slate-400">
            Click any country, border gateway, trade corridor, or NE Indian state to inspect dependencies.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Package className="w-3.5 h-3.5 text-blue-400" />
          <select
            value={highlightProduct}
            onChange={(e) => setHighlightProduct(e.target.value)}
            className="bg-[#182235] border border-[#263248] rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="">Highlight All Products</option>
            {products.map((p) => (
              <option key={p} value={p}>
                Highlight: {p}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex-1 min-h-0">
        <InternationalGisMap highlightProduct={highlightProduct} />
      </div>
    </div>
  );
};
