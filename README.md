# LogiSlice
**AI-Powered Dynamic Geographical Slicing & Disaster-Responsive Logistics Management Platform**

> **Slice the Risk. Optimise the Route. Deliver Without Delay.**

## Data & Simulation Notice
- **SIMULATION MODE — NOT A LIVE DISASTER OBSERVATION**: All disaster zones, shipment movements, and operational inventories are clearly labelled synthetic demonstration data unless an operator uploads custom GeoJSON/CSV/KML datasets or configures official API integrations in `backend/.env`.
- Live government APIs (IMD, CWC, GSI, ISRO/NRSC) are **not** connected out of the box and require valid API keys / endpoints in `backend/.env`.

## Architecture
- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS, Leaflet + React-Leaflet (Esri World Imagery Satellite, OpenTopoMap Terrain, OpenStreetMap Street), Turf.js, Zustand, Lucide icons, responsive SVG charts.
- **Backend (`backend/`)**: Python FastAPI, SQLAlchemy (SQLite zero-config default `logislice.db`, PostgreSQL + PostGIS via `DATABASE_URL`), NetworkX (multi-modal transport graph routing), SciPy (`linprog` HiGHS solver for dynamic Critical/Regular/Bulk channel allocation), FPDF2 (PDF report export).

## Running Locally

### 1. Backend
```bash
cd backend
cp .env.example .env
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
API docs will be available at `http://127.0.0.1:8000/docs`.

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser (Vite proxies `/api` requests to `http://127.0.0.1:8000`).

### 3. Production Build
```bash
cd frontend
npm run build
```

## PostgreSQL / PostGIS Deployment
Set `DATABASE_URL=postgresql+psycopg2://user:password@host:5432/logislice` in `backend/.env` and ensure CORS origins in `CORS_ORIGINS` match your deployed frontend domain. Never store external API keys in frontend source code.
