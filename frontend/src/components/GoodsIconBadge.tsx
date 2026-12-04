import React from 'react';
import {
  Apple,
  Cross,
  Droplets,
  Fish,
  Flame,
  Fuel,
  Hammer,
  Mountain,
  Nut,
  Package,
  Pill,
  Shield,
  Sparkles,
  Trees,
  Wheat,
  Wrench,
  Zap,
} from 'lucide-react';

export const GoodsIconBadge: React.FC<{ icon: string; className?: string }> = ({
  icon,
  className = 'w-3.5 h-3.5',
}) => {
  switch (icon) {
    case 'medical':
      return <Cross className={`${className} text-red-400`} />;
    case 'medicine':
      return <Pill className={`${className} text-sky-400`} />;
    case 'water':
      return <Droplets className={`${className} text-cyan-400`} />;
    case 'food':
      return <Package className={`${className} text-amber-300`} />;
    case 'fuel':
      return <Fuel className={`${className} text-orange-400`} />;
    case 'coal':
      return <Mountain className={`${className} text-slate-300`} />;
    case 'cement':
    case 'construction':
      return <Hammer className={`${className} text-amber-400`} />;
    case 'fish':
      return <Fish className={`${className} text-sky-300`} />;
    case 'fruit':
      return <Apple className={`${className} text-rose-400`} />;
    case 'spice':
      return <Flame className={`${className} text-orange-500`} />;
    case 'nut':
      return <Nut className={`${className} text-amber-500`} />;
    case 'timber':
      return <Trees className={`${className} text-emerald-400`} />;
    case 'hydropower':
      return <Zap className={`${className} text-yellow-400`} />;
    case 'wool':
      return <Sparkles className={`${className} text-violet-300`} />;
    case 'agriculture':
      return <Wheat className={`${className} text-lime-400`} />;
    case 'equipment':
      return <Wrench className={`${className} text-indigo-300`} />;
    case 'shelter':
      return <Shield className={`${className} text-teal-400`} />;
    default:
      return <Package className={`${className} text-slate-300`} />;
  }
};
