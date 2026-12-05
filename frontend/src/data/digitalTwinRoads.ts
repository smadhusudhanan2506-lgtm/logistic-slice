import realStateRoads from './realStateRoads.json';
import realCountryRoads from './realCountryRoads.json';
import midIndiaData from './midIndiaRoutes.json';

export interface DigitalTwinRoad {
  id: string;
  name: string;
  region: 'AS' | 'AR' | 'SK' | 'ML' | 'NL' | 'MN' | 'MZ' | 'TR' | 'BD' | 'BT' | 'NP' | 'MM' | 'CN' | 'MID';
  tier: 'nh' | 'sh' | 'arterial';
  coords: [number, number][]; // [lat, lng]
}

export interface MidIndiaRecoveryRoute {
  stateCode: string;
  hubName: string;
  corridorName: string;
  distanceKm: number;
  coords: [number, number][];
}

export interface DigitalTwinHub {
  name: string;
  lat: number;
  lng: number;
  region: string;
  role?: 'key_hub' | 'dist_centre' | 'warehouse';
}

export interface DigitalTwinCorridor {
  id: string;
  name: string;
  region: 'AS' | 'AR' | 'SK' | 'ML' | 'NL' | 'MN' | 'MZ' | 'TR';
  coords: [number, number][];
}

export const DIGITAL_TWIN_HUBS: DigitalTwinHub[] = [
  { name: 'Guwahati (Hub)', lat: 26.1445, lng: 91.7362, region: 'AS', role: 'key_hub' },
  { name: 'Dibrugarh', lat: 27.4728, lng: 94.9120, region: 'AS', role: 'key_hub' },
  { name: 'Silchar', lat: 24.8333, lng: 92.7789, region: 'AS', role: 'dist_centre' },
  { name: 'Tezpur', lat: 26.6528, lng: 92.7926, region: 'AS', role: 'warehouse' },
  { name: 'Jorhat', lat: 26.7509, lng: 94.2037, region: 'AS', role: 'warehouse' },
  { name: 'Bongaigaon', lat: 26.4767, lng: 90.5582, region: 'AS', role: 'dist_centre' },
  { name: 'Itanagar', lat: 27.0844, lng: 93.6053, region: 'AR', role: 'key_hub' },
  { name: 'Tawang', lat: 27.5861, lng: 91.8594, region: 'AR', role: 'warehouse' },
  { name: 'Pasighat', lat: 28.0660, lng: 95.3260, region: 'AR', role: 'dist_centre' },
  { name: 'Tezu', lat: 27.9167, lng: 96.1667, region: 'AR', role: 'warehouse' },
  { name: 'Gangtok', lat: 27.3389, lng: 88.6065, region: 'SK', role: 'key_hub' },
  { name: 'Rangpo Hub', lat: 27.1767, lng: 88.5320, region: 'SK', role: 'dist_centre' },
  { name: 'Siliguri', lat: 26.7271, lng: 88.3953, region: 'IN', role: 'key_hub' },
  { name: 'Shillong', lat: 25.5788, lng: 91.8933, region: 'ML', role: 'key_hub' },
  { name: 'Tura', lat: 25.5142, lng: 90.2034, region: 'ML', role: 'dist_centre' },
  { name: 'Kohima', lat: 25.6751, lng: 94.1086, region: 'NL', role: 'key_hub' },
  { name: 'Dimapur', lat: 25.9091, lng: 93.7266, region: 'NL', role: 'dist_centre' },
  { name: 'Imphal', lat: 24.8170, lng: 93.9368, region: 'MN', role: 'key_hub' },
  { name: 'Moreh', lat: 24.2528, lng: 94.3005, region: 'MN', role: 'warehouse' },
  { name: 'Aizawl', lat: 23.7271, lng: 92.7176, region: 'MZ', role: 'key_hub' },
  { name: 'Lunglei', lat: 22.8833, lng: 92.7333, region: 'MZ', role: 'warehouse' },
  { name: 'Agartala', lat: 23.8315, lng: 91.2868, region: 'TR', role: 'key_hub' },
  { name: 'Udaipur', lat: 23.5333, lng: 91.4833, region: 'TR', role: 'dist_centre' },
  { name: 'Dhaka', lat: 23.8103, lng: 90.4125, region: 'BD', role: 'key_hub' },
  { name: 'Sylhet', lat: 24.8949, lng: 91.8687, region: 'BD', role: 'dist_centre' },
  { name: 'Chattogram', lat: 22.3569, lng: 91.7832, region: 'BD', role: 'key_hub' },
  { name: 'Rangpur', lat: 25.7439, lng: 89.2752, region: 'BD', role: 'warehouse' },
  { name: 'Thimphu', lat: 27.4728, lng: 89.6390, region: 'BT', role: 'key_hub' },
  { name: 'Samdrup Jongkhar', lat: 26.8007, lng: 91.5052, region: 'BT', role: 'warehouse' },
  { name: 'Kathmandu', lat: 27.7172, lng: 85.3240, region: 'NP', role: 'key_hub' },
  { name: 'Biratnagar', lat: 26.4525, lng: 87.2718, region: 'NP', role: 'warehouse' },
  { name: 'Mandalay', lat: 21.9588, lng: 96.0891, region: 'MM', role: 'key_hub' },
  { name: 'Myitkyina', lat: 25.3833, lng: 97.4000, region: 'MM', role: 'warehouse' },
  { name: 'Lhasa', lat: 29.6500, lng: 91.1000, region: 'CN', role: 'key_hub' },
  { name: 'Nyingchi', lat: 29.6491, lng: 94.3614, region: 'CN', role: 'warehouse' },
];

/** Single clean Digital Twin spine connecting the 8 NE India state capitals/hubs (uncluttered regional mode) */
export const DIGITAL_TWIN_SPINE: { id: string; name: string; coords: [number, number][] }[] = [
  {
    id: 'spine-main',
    name: 'NE India Main Digital Twin Spine (Gangtok – Guwahati – Tezpur – Itanagar – Dibrugarh)',
    coords: [
      [27.3389, 88.6065], // Gangtok (SK)
      [26.7271, 88.3953], // Siliguri
      [26.4767, 90.5582], // Bongaigaon
      [26.1445, 91.7362], // Guwahati (AS)
      [26.6528, 92.7926], // Tezpur
      [27.0844, 93.6053], // Itanagar (AR)
      [27.4728, 94.9120], // Dibrugarh (AS)
    ],
  },
  {
    id: 'spine-south',
    name: 'Eastern States Digital Twin Link (Guwahati – Shillong – Kohima – Imphal – Aizawl – Agartala)',
    coords: [
      [26.1445, 91.7362], // Guwahati (AS)
      [25.5788, 91.8933], // Shillong (ML)
      [25.6751, 94.1086], // Kohima (NL)
      [24.8170, 93.9368], // Imphal (MN)
      [23.7271, 92.7176], // Aizawl (MZ)
      [23.8315, 91.2868], // Agartala (TR)
    ],
  },
  {
    id: 'spine-meghalaya-barak',
    name: 'Meghalaya–Barak–Tripura Direct Digital Twin Link',
    coords: [
      [25.5788, 91.8933], // Shillong (ML)
      [24.8333, 92.7789], // Silchar (AS)
      [23.7271, 92.7176], // Aizawl (MZ)
    ],
  },
];

/** Per-state Railway Lines (shown only when a state is touched / zoomed in) */
export const DIGITAL_TWIN_RAILWAYS: DigitalTwinCorridor[] = [
  {
    id: 'rw-as-main',
    name: 'NFR Assam Main Line (Bongaigaon–Guwahati–Lumding–Mariani–Dibrugarh)',
    region: 'AS',
    coords: [
      [26.48, 90.56], [26.35, 91.02], [26.15, 91.74], [26.12, 92.42],
      [25.75, 93.17], [26.05, 93.65], [26.65, 94.33], [27.47, 94.91], [27.49, 95.36],
    ],
  },
  {
    id: 'rw-as-north',
    name: 'NFR North Bank Railway (Rangiya–Tezpur–Harmuti–Dhemaji–Bogibeel)',
    region: 'AS',
    coords: [[26.44, 91.62], [26.69, 92.78], [26.95, 93.77], [27.23, 94.12], [27.48, 94.55], [27.47, 94.91]],
  },
  {
    id: 'rw-ar-naharlagun',
    name: 'Harmuti–Naharlagun (Itanagar) & Murkongselek–Pasighat Rail Spur',
    region: 'AR',
    coords: [[26.95, 93.77], [27.10, 93.69], [27.08, 93.61]],
  },
  {
    id: 'rw-ar-east',
    name: 'Murkongselek–Pasighat Broad Gauge Link',
    region: 'AR',
    coords: [[27.78, 95.21], [27.93, 95.28], [28.07, 95.33]],
  },
  {
    id: 'rw-sk-rangpo',
    name: 'Sivok–Rangpo–Gangtok Himalayan Rail Alignment',
    region: 'SK',
    coords: [[26.88, 88.47], [27.06, 88.49], [27.18, 88.53], [27.34, 88.61]],
  },
  {
    id: 'rw-ml-mendipathar',
    name: 'Dudhnai–Mendipathar & Tetelia–Byrnihat (Meghalaya Rail Spurs)',
    region: 'ML',
    coords: [[25.98, 90.73], [25.92, 90.65], [25.88, 90.52]],
  },
  {
    id: 'rw-ml-byrnihat',
    name: 'Guwahati–Byrnihat–Shillong Rail Corridor',
    region: 'ML',
    coords: [[26.14, 91.74], [25.98, 91.85], [25.88, 91.88], [25.58, 91.89]],
  },
  {
    id: 'rw-nl-dimapur',
    name: 'Lumding–Dimapur–Dhansiri–Kohima (Zubza) Rail Line',
    region: 'NL',
    coords: [[25.75, 93.17], [25.91, 93.73], [25.78, 93.92], [25.68, 94.11]],
  },
  {
    id: 'rw-mn-imphal',
    name: 'Jiribam–Tupul–Imphal Broad Gauge Tunnel Rail Line',
    region: 'MN',
    coords: [[24.80, 93.12], [24.85, 93.45], [24.82, 93.74], [24.82, 93.94]],
  },
  {
    id: 'rw-mz-sairang',
    name: 'Bhairabi–Sairang (Aizawl) Broad Gauge Rail Line',
    region: 'MZ',
    coords: [[24.19, 92.54], [24.01, 92.63], [23.82, 92.65], [23.73, 92.72]],
  },
  {
    id: 'rw-tr-agartala',
    name: 'Karimganj–Dharmanagar–Agartala–Udaipur–Sabroom Rail Line',
    region: 'TR',
    coords: [
      [24.48, 92.32], [24.37, 92.17], [23.95, 91.84], [23.83, 91.29],
      [23.53, 91.48], [23.00, 91.72],
    ],
  },
];

/** Per-state Major Rivers & Waterways (shown when a state is touched / zoomed in) */
export const DIGITAL_TWIN_RIVERS: DigitalTwinCorridor[] = [
  {
    id: 'rv-as-brahmaputra',
    name: 'Brahmaputra National Waterway-2 (Dhubri–Guwahati–Tezpur–Majuli–Dibrugarh)',
    region: 'AS',
    coords: [
      [26.02, 89.98], [26.20, 90.62], [26.18, 91.74], [26.62, 92.79],
      [26.95, 94.15], [27.35, 94.55], [27.52, 95.02],
    ],
  },
  {
    id: 'rv-ar-siang',
    name: 'Siang & Subansiri River Basins',
    region: 'AR',
    coords: [[28.61, 95.04], [28.07, 95.33], [27.78, 95.21]],
  },
  {
    id: 'rv-sk-teesta',
    name: 'Teesta River Valley (Chungthang–Mangan–Singtam–Rangpo)',
    region: 'SK',
    coords: [[27.60, 88.64], [27.51, 88.53], [27.23, 88.49], [27.18, 88.53]],
  },
  {
    id: 'rv-ml-umiam',
    name: 'Umiam & Someshwari River Basins',
    region: 'ML',
    coords: [[25.67, 91.90], [25.55, 91.82], [25.35, 91.68], [25.19, 91.25]],
  },
  {
    id: 'rv-nl-dhansiri',
    name: 'Dhansiri & Doyang River Valleys',
    region: 'NL',
    coords: [[25.72, 93.75], [25.91, 93.73], [26.18, 93.92]],
  },
  {
    id: 'rv-mn-loktak',
    name: 'Imphal River & Loktak Waterway Basin',
    region: 'MN',
    coords: [[24.95, 93.96], [24.82, 93.94], [24.53, 93.81], [24.30, 93.88]],
  },
  {
    id: 'rv-mz-tlawng',
    name: 'Tlawng & Chhimtuipui River Channels',
    region: 'MZ',
    coords: [[24.18, 92.62], [23.73, 92.65], [23.22, 92.67], [22.75, 92.90]],
  },
  {
    id: 'rv-tr-gomati',
    name: 'Gomati & Howrah Waterways (Agartala–Sonamura–Udaipur)',
    region: 'TR',
    coords: [[23.83, 91.29], [23.62, 91.38], [23.53, 91.48], [23.47, 91.27]],
  },
];

export const DIGITAL_TWIN_ROADS: DigitalTwinRoad[] = [
  ...(realStateRoads as DigitalTwinRoad[]),
  ...(realCountryRoads as DigitalTwinRoad[]),
];

export const MID_INDIA_ROADS: DigitalTwinRoad[] = (midIndiaData.mid_india_roads || []) as unknown as DigitalTwinRoad[];

export const MID_INDIA_RECOVERY_ROUTES: Record<string, MidIndiaRecoveryRoute> =
  (midIndiaData.recovery_routes || {}) as unknown as Record<string, MidIndiaRecoveryRoute>;

export const MID_INDIA_HUB_COORDS: [number, number] = [25.3176, 82.9739]; // Mid-India Kanpur/Varanasi National Freight Origin

