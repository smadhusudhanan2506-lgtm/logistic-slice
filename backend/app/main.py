from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.db import Base, engine, SessionLocal
from app.routers.api import router as api_router
from app.routers.cross_border import router as cross_border_router
from app.routers.slice_supply import router as slice_supply_router
from app.routers.capacity_slicing import router as capacity_slicing_router
from app.routers.intelligence import router as intelligence_router
from app.seed_data import seed_database
from app.services.cross_border_seed import seed_cross_border_data
from app.services.boundary_loader import load_real_boundaries
from app.services.geographical_slicing_service import generate_slices_for_state
from app.services.supply_chain_service import calculate_dynamic_supply_allocation
from app.services.ai_decision_service import generate_recommendations_for_state
from app.services.slice_supply_service import recalculate_slice_supply
from app.models import (
    State,
    SupplierCountry,
    SupplyAllocation,
    AIRecommendation,
    DataSource,
    Disaster,
    DisasterScenario,
    Demand,
    GeographicalSlice,
)


_db_initialized = False


def init_database() -> None:
    global _db_initialized
    if _db_initialized:
        return
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
        seed_cross_border_data(db)

        # Upgrade any existing approximate boundaries in DB to verified GeoBoundaries ADM0/ADM1 polygons
        real_bounds = load_real_boundaries()
        updated_states = False
        for st in db.query(State).all():
            if st.data_source_code != "GEOBOUNDARIES-ADM1" and st.code in real_bounds.get("states", {}):
                st.boundary_geojson = real_bounds["states"][st.code]
                st.data_source_code = "GEOBOUNDARIES-ADM1"
                updated_states = True
        for sc in db.query(SupplierCountry).all():
            if "India-Clipped" not in (sc.data_source or "") and sc.code in real_bounds.get("countries", {}):
                sc.boundary_geojson = real_bounds["countries"][sc.code]
                sc.data_source = "geoBoundaries gbOpen ADM0 (Verified, India-Clipped) + Synthetic Demo Supply"
                if sc.code == "NP":
                    sc.center_lat, sc.center_lng = 28.05, 84.85
                elif sc.code == "MM":
                    sc.center_lat, sc.center_lng = 22.85, 95.85
        if updated_states:
            if not db.query(DataSource).filter(DataSource.code == "GEOBOUNDARIES-ADM1").first():
                db.add(
                    DataSource(
                        code="GEOBOUNDARIES-ADM1",
                        name="geoBoundaries gbOpen ADM0/ADM1 Verified Boundaries",
                        data_type="boundary",
                        classification="real",
                        is_real=True,
                        confidence=0.98,
                        description="Real administrative state (IND ADM1) and neighbouring country (BGD, BTN, NPL, MMR, CHN ADM0) outlines.",
                        license_info="CC BY 4.0 (geoBoundaries)",
                    )
                )
            db.commit()
            for st in db.query(State).all():
                generate_slices_for_state(db, st.id, method="grid", resolution=40.0 if st.code == "AS" else 30.0)
        else:
            db.commit()
        if db.query(SupplyAllocation).count() == 0:
            for st in db.query(State).all():
                calculate_dynamic_supply_allocation(db, st.id, is_revised=False, persist=True)
        if db.query(AIRecommendation).count() == 0:
            for st in db.query(State).all():
                generate_recommendations_for_state(db, st.id)

        # Ensure "Riot / Civil Unrest" exists in Disaster catalog & state hazard lists for existing DBs
        if not db.query(Disaster).filter(Disaster.code == "Riot / Civil Unrest").first():
            db.add(
                Disaster(
                    code="Riot / Civil Unrest",
                    name="Riot / Civil Unrest",
                    applicable_states=["AS", "MN", "NL", "ML", "TR", "AR", "MZ", "SK"],
                    default_radius_km=22.0,
                    overlay_color="#F59E0B",
                    description="Localized highway bandh, civil unrest, or security cordon halting surface convoys and requiring air/alternate routing.",
                )
            )
            db.commit()
        for st in db.query(State).all():
            hz = list(st.primary_hazards or [])
            if "Riot / Civil Unrest" not in hz:
                hz.append("Riot / Civil Unrest")
                st.primary_hazards = hz
        db.commit()

        # Ensure any state with active simulated disasters reflects surged CRITICAL and reduced BULK demand
        active_state_ids = {
            row[0]
            for row in db.query(DisasterScenario.state_id)
            .filter(DisasterScenario.status == "Active")
            .distinct()
            .all()
        }
        for sid in active_state_ids:
            latest_sc = (
                db.query(DisasterScenario)
                .filter(DisasterScenario.state_id == sid, DisasterScenario.status == "Active")
                .order_by(DisasterScenario.id.desc())
                .first()
            )
            int_f = max(0.3, min(1.0, float(latest_sc.intensity if latest_sc else 3.8) / 5.0))
            slice_ov = {
                sl.slice_id: float(sl.affected_percentage or 0.0)
                for sl in db.query(GeographicalSlice).filter(GeographicalSlice.state_id == sid).all()
            }
            changed = False
            for dm in db.query(Demand).filter(Demand.state_id == sid).all():
                overlap = slice_ov.get(dm.slice_id, 0.0)
                if dm.channel == "CRITICAL":
                    target = round(dm.base_required_qty * (1.0 + 1.55 * int_f + (overlap / 100.0) * 2.40 * int_f), 1)
                elif dm.channel == "REGULAR":
                    target = round(dm.base_required_qty * (1.0 + 0.18 * int_f + (overlap / 100.0) * 0.48 * int_f), 1)
                else:
                    target = round(dm.base_required_qty * max(0.18, 0.50 - 0.22 * int_f - (overlap / 100.0) * 0.18), 1)
                if abs((dm.required_qty or 0.0) - target) > 0.5:
                    dm.required_qty = target
                    changed = True
            if changed or db.query(SupplyAllocation).filter(SupplyAllocation.state_id == sid, SupplyAllocation.is_revised == True).count() > 60:
                db.commit()
                calculate_dynamic_supply_allocation(db, sid, is_revised=True, persist=True)
                recalculate_slice_supply(db, sid, is_revised=True)
        _db_initialized = True
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_database()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)
app.include_router(cross_border_router)
app.include_router(slice_supply_router)
app.include_router(capacity_slicing_router)
app.include_router(intelligence_router)
