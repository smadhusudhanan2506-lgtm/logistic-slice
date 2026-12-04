export type NEStateCode = 'AS' | 'AR' | 'SK' | 'ML' | 'NL' | 'MN' | 'MZ' | 'TR';

export interface BorderGoodItem {
  id: string;
  country: 'Bangladesh' | 'Myanmar' | 'Bhutan' | 'China' | 'Nepal';
  displayGroup: 'Bangladesh' | 'Myanmar' | 'Bhutan' | 'China (Tibet) & Nepal';
  icon: string;
  name: string;
  affectedStates: NEStateCode[];
  whyItMatters: string;
}

export const NE_STATE_NAMES: Record<NEStateCode, string> = {
  AS: 'Assam',
  AR: 'Arunachal Pradesh',
  SK: 'Sikkim',
  ML: 'Meghalaya',
  NL: 'Nagaland',
  MN: 'Manipur',
  MZ: 'Mizoram',
  TR: 'Tripura',
};

/** Pin offsets kept cleanly readable over each NE state centroid on the regional map */
export const NE_STATE_SHORTAGE_ANCHORS: Record<NEStateCode, [number, number]> = {
  AS: [26.28, 92.95],
  AR: [28.05, 94.75],
  SK: [27.55, 88.52],
  ML: [25.56, 91.22],
  NL: [26.15, 94.45],
  MN: [24.65, 93.88],
  MZ: [23.22, 92.82],
  TR: [23.78, 91.72],
};

export const BORDER_TRADE_GOODS: BorderGoodItem[] = [
  // Bangladesh
  {
    id: 'bd-cement',
    country: 'Bangladesh',
    displayGroup: 'Bangladesh',
    icon: '🏗️',
    name: 'Cement & Clinker',
    affectedStates: ['TR', 'MZ', 'AS'],
    whyItMatters:
      'Primary construction binder entering through Akhaura & Sutarkandi for culverts, bridges, and flood-resilient repair works.',
  },
  {
    id: 'bd-fish',
    country: 'Bangladesh',
    displayGroup: 'Bangladesh',
    icon: '🐟',
    name: 'Marine Products / Fish',
    affectedStates: ['TR', 'AS', 'ML'],
    whyItMatters:
      'Major daily protein staple supplying Agartala, Karimganj, Shillong, and Lower Assam markets.',
  },
  {
    id: 'bd-processed-food',
    country: 'Bangladesh',
    displayGroup: 'Bangladesh',
    icon: '🍪',
    name: 'Processed Foods & Snacks',
    affectedStates: ['TR', 'AS', 'ML'],
    whyItMatters:
      'Packaged biscuits, beverages, and shelf-stable food items relied on in border districts.',
  },
  {
    id: 'bd-garments',
    country: 'Bangladesh',
    displayGroup: 'Bangladesh',
    icon: '👕',
    name: 'Garments',
    affectedStates: ['TR', 'AS', 'ML'],
    whyItMatters:
      'Essential everyday apparel and textile stock distributed across regional retail hubs.',
  },
  {
    id: 'bd-plastic',
    country: 'Bangladesh',
    displayGroup: 'Bangladesh',
    icon: '🪣',
    name: 'Plastic Goods',
    affectedStates: ['TR', 'ML', 'AS'],
    whyItMatters:
      'Water drums, household storage containers, and utility piping used in daily life & relief camps.',
  },
  {
    id: 'bd-cereal',
    country: 'Bangladesh',
    displayGroup: 'Bangladesh',
    icon: '🌾',
    name: 'Cereal Preparations',
    affectedStates: ['TR', 'AS'],
    whyItMatters:
      'Processed grain staples and breakfast cereals balancing local food stocks.',
  },

  // Myanmar
  {
    id: 'mm-betel',
    country: 'Myanmar',
    displayGroup: 'Myanmar',
    icon: '🌰',
    name: 'Betel Nut / Areca Nut',
    affectedStates: ['MZ', 'MN', 'AS'],
    whyItMatters:
      'High-volume border agricultural commodity supporting trader incomes via Moreh & Zokhawthar.',
  },
  {
    id: 'mm-timber',
    country: 'Myanmar',
    displayGroup: 'Myanmar',
    icon: '🪵',
    name: 'Timber / Forest Items',
    affectedStates: ['MN', 'MZ', 'NL'],
    whyItMatters:
      'Structural timber and forest poles used in hill construction, bridges, and housing.',
  },
  {
    id: 'mm-pulses',
    country: 'Myanmar',
    displayGroup: 'Myanmar',
    icon: '🫘',
    name: 'Pulses / Agricultural Goods',
    affectedStates: ['MN', 'MZ'],
    whyItMatters:
      'Dried beans, lentils, and regional protein crops keeping eastern hill pantries stocked.',
  },
  {
    id: 'mm-consumer',
    country: 'Myanmar',
    displayGroup: 'Myanmar',
    icon: '🛍️',
    name: 'Consumer Items',
    affectedStates: ['MN', 'MZ'],
    whyItMatters:
      'Everyday bazaar household items, footwear, and dry goods sold along the eastern border belt.',
  },

  // Bhutan
  {
    id: 'bt-hydropower',
    country: 'Bhutan',
    displayGroup: 'Bhutan',
    icon: '⚡',
    name: 'Hydropower',
    affectedStates: ['AS', 'AR'],
    whyItMatters:
      'Cross-border hydroelectric feed stabilizing grids across Lower Assam and western Arunachal Pradesh.',
  },
  {
    id: 'bt-minerals',
    country: 'Bhutan',
    displayGroup: 'Bhutan',
    icon: '🪨',
    name: 'Minerals',
    affectedStates: ['AS', 'ML'],
    whyItMatters:
      'Dolomite, gypsum, and mineral aggregates needed for cement plants, metallurgy, and road sub-base.',
  },
  {
    id: 'bt-horticulture',
    country: 'Bhutan',
    displayGroup: 'Bhutan',
    icon: '🍎',
    name: 'Forest & Horticultural Items',
    affectedStates: ['AS'],
    whyItMatters:
      'Cardamom, citrus, apples, and forestry inputs flowing through Gelephu & Samdrup Jongkhar.',
  },
  {
    id: 'bt-produce',
    country: 'Bhutan',
    displayGroup: 'Bhutan',
    icon: '🥔',
    name: 'Regional Produce',
    affectedStates: ['AS', 'AR'],
    whyItMatters:
      'Highland potatoes and fresh seasonal vegetables supplying border mandis cleanly.',
  },

  // China (Tibet) & Nepal
  {
    id: 'cn-wool-crafts',
    country: 'China',
    displayGroup: 'China (Tibet) & Nepal',
    icon: '🧶',
    name: 'Highland Goods, Wool & Crafts',
    affectedStates: ['SK', 'AR'],
    whyItMatters:
      'Thermal woollens, carpets, and high-altitude craft gear critical for cold Himalayan districts.',
  },
  {
    id: 'cn-agri-processed',
    country: 'China',
    displayGroup: 'China (Tibet) & Nepal',
    icon: '🥫',
    name: 'Agricultural & Processed Items',
    affectedStates: ['SK'],
    whyItMatters:
      'Preserved foods and mountain border trade goods reaching Gangtok & North Sikkim supply points.',
  },
  {
    id: 'np-wool-crafts',
    country: 'Nepal',
    displayGroup: 'China (Tibet) & Nepal',
    icon: '🧶',
    name: 'Highland Goods, Wool & Crafts',
    affectedStates: ['SK', 'AR'],
    whyItMatters:
      'Cross-border Himalayan woollens, blankets, and regional artisan commodities via Panitanki–Rangpo.',
  },
  {
    id: 'np-agri-processed',
    country: 'Nepal',
    displayGroup: 'China (Tibet) & Nepal',
    icon: '🥫',
    name: 'Agricultural & Processed Items',
    affectedStates: ['SK'],
    whyItMatters:
      'Spices, ginger, and packaged regional foods sustaining Sikkim’s West & East markets.',
  },
];

export const getCountryTradeGoods = (countryName: string): BorderGoodItem[] =>
  BORDER_TRADE_GOODS.filter((item) => item.country === countryName);

export interface StateShortageSummary {
  stateCode: NEStateCode;
  stateName: string;
  causingCountries: string[];
  missingItems: Array<{
    id: string;
    icon: string;
    name: string;
    countries: string[];
    whyItMatters: string;
  }>;
}

/**
 * Computes deduplicated per-state missing items and causing countries across all blocked borders.
 * Combined cleanly when multiple countries affect the same NE state (e.g., Bangladesh + Bhutan -> Assam).
 */
export const computeShortagesForBlockedCountries = (
  blockedCountries: string[]
): {
  blockedSet: Set<string>;
  stateShortages: Record<NEStateCode, StateShortageSummary>;
  affectedStateCodes: NEStateCode[];
  bannerMessage: string | null;
} => {
  const blockedSet = new Set(blockedCountries);
  const stateMap = {} as Record<NEStateCode, StateShortageSummary>;

  (Object.keys(NE_STATE_NAMES) as NEStateCode[]).forEach((code) => {
    stateMap[code] = {
      stateCode: code,
      stateName: NE_STATE_NAMES[code],
      causingCountries: [],
      missingItems: [],
    };
  });

  if (blockedCountries.length === 0) {
    return {
      blockedSet,
      stateShortages: stateMap,
      affectedStateCodes: [],
      bannerMessage: null,
    };
  }

  for (const item of BORDER_TRADE_GOODS) {
    if (!blockedSet.has(item.country)) continue;
    for (const st of item.affectedStates) {
      const entry = stateMap[st];
      if (!entry.causingCountries.includes(item.country)) {
        entry.causingCountries.push(item.country);
      }
      // Deduplicate shared items like China + Nepal "Highland Goods, Wool & Crafts"
      const existing = entry.missingItems.find((m) => m.name === item.name);
      if (existing) {
        if (!existing.countries.includes(item.country)) {
          existing.countries.push(item.country);
        }
      } else {
        entry.missingItems.push({
          id: item.id,
          icon: item.icon,
          name: item.name,
          countries: [item.country],
          whyItMatters: item.whyItMatters,
        });
      }
    }
  }

  const affectedStateCodes = (Object.keys(stateMap) as NEStateCode[]).filter(
    (code) => stateMap[code].missingItems.length > 0
  );

  const formattedCountries =
    blockedCountries.length === 1
      ? blockedCountries[0]
      : `${blockedCountries.slice(0, -1).join(', ')} & ${blockedCountries[blockedCountries.length - 1]}`;

  const bannerMessage =
    blockedCountries.length > 0
      ? `Trade Stopped: Due to ${formattedCountries} halting supply, dependent NE states face shortages.`
      : null;

  return {
    blockedSet,
    stateShortages: stateMap,
    affectedStateCodes,
    bannerMessage,
  };
};
