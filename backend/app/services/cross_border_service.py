import csv
import io
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session

from app.models import (
    SupplierCountry,
    BorderGateway,
    CrossBorderSupplyDependency,
    CrossBorderBlockadeScenario,
    PreemptiveProcurementPlan,
    State,
    Depot,
    Destination,
    GeographicalSlice,
    TransportSegment,
    DisasterScenario,
    AIRecommendation,
    DataSource,
)
from app.services.route_optimisation_service import find_optimal_route
from app.services.supply_chain_service import calculate_dynamic_supply_allocation


HAZARD_INTELLIGENCE_ZONES = [
    {
        "hazard_id": "HZ-NE-FLD-01",
        "name": "Brahmaputra & Barak Riverine Floodplain",
        "hazard_type": "Flood",
        "affected_states": ["AS", "TR", "ML"],
        "susceptibility": "High",
        "classification": "estimated_susceptibility",
        "seasonal_window": "May – October (Monsoon)",
        "affected_gateways": ["GW-BD-AS-SUT", "GW-BD-AS-DHU", "GW-BD-TR-AKH"],
        "geometry_geojson": {
            "type": "Polygon",
            "coordinates": [[[89.8, 25.8], [94.9, 27.6], [95.3, 27.3], [90.1, 25.5], [89.8, 25.8]]],
        },
        "notes": "Low-lying alluvial valley corridors & river bridges vulnerable to inundation.",
    },
    {
        "hazard_id": "HZ-NE-LND-02",
        "name": "Eastern Himalayan & Indo-Myanmar Landslide Arc",
        "hazard_type": "Landslide",
        "affected_states": ["SK", "AR", "NL", "MN", "MZ", "ML"],
        "susceptibility": "High",
        "classification": "estimated_susceptibility",
        "seasonal_window": "June – September (Heavy Rainfall)",
        "affected_gateways": ["GW-NP-SK-CHI", "GW-BT-AR-LMT", "GW-MM-MN-MOR", "GW-MM-MZ-ZOK", "GW-BD-ML-TAM"],
        "geometry_geojson": {
            "type": "Polygon",
            "coordinates": [[[88.0, 27.1], [88.9, 28.0], [95.8, 28.2], [94.8, 24.0], [93.2, 22.1], [92.6, 23.8], [88.0, 27.1]]],
        },
        "notes": "Steep terrain, elevation >1,200m, slope failure risk on hill highways & border passes.",
    },
    {
        "hazard_id": "HZ-NE-EQ-03",
        "name": "Seismic Zone-V Regional Fault Exposure",
        "hazard_type": "Earthquake",
        "affected_states": ["AS", "AR", "SK", "ML", "NL", "MN", "MZ", "TR"],
        "susceptibility": "High",
        "classification": "estimated_susceptibility",
        "seasonal_window": "Year-round",
        "affected_gateways": ["GW-NP-SK-CHI", "GW-CN-SK-NAT", "GW-MM-MN-MOR"],
        "geometry_geojson": {
            "type": "Polygon",
            "coordinates": [[[88.2, 27.0], [96.5, 28.8], [94.5, 23.0], [91.0, 23.4], [88.2, 27.0]]],
        },
        "notes": "All 8 NE states lie in high seismic zone; bridges and mountain tunnels require post-tremor inspection.",
    },
    {
        "hazard_id": "HZ-NE-SNW-04",
        "name": "High-Altitude Snowfall & Winter Pass Closure Belt",
        "hazard_type": "Snowfall or Severe Weather",
        "affected_states": ["SK", "AR"],
        "susceptibility": "High",
        "classification": "estimated_susceptibility",
        "seasonal_window": "December – March (Winter)",
        "affected_gateways": ["GW-CN-SK-NAT", "GW-BT-AR-LMT"],
        "geometry_geojson": {
            "type": "Polygon",
            "coordinates": [[[88.1, 27.4], [88.9, 28.1], [96.5, 29.0], [92.0, 27.4], [88.1, 27.4]]],
        },
        "notes": "Snow accumulation above 3,000m restricts road passes and limits helicopter visibility.",
    },
]


def compute_shortage_forecast(
    dep: CrossBorderSupplyDependency,
    state_disaster_active: bool = False,
) -> Dict[str, Any]:
    """
    Day-by-day forward inventory projection (45-day window) accounting for:
    - Reserved stock (excluded from usable available stock)
    - Daily consumption (with demand surge when domestic disaster is active in receiving state)
    - Scheduled incoming replenishments vs simulated supply interruption & delay
    """
    usable_stock = max(0.0, dep.current_stock - dep.reserved_stock)
    surge_factor = 1.20 if state_disaster_active else 1.0
    daily_demand = max(1.0, dep.avg_daily_consumption * surge_factor)

    is_disrupted = dep.current_corridor_status in ("Disrupted", "Delayed") and dep.disruption_mode != "None"
    interruption_window = (dep.disruption_duration_days + dep.replenishment_delay_days) if is_disrupted else 0.0

    # Simulate 45 days forward
    horizon = 45
    stock = usable_stock
    trajectory: List[Dict[str, Any]] = []
    shortage_day: Optional[int] = None
    freq = max(1, int(round(dep.replenishment_frequency_days)))

    for day in range(0, horizon + 1):
        incoming = 0.0
        if day > 0 and day % freq == 0:
            if not is_disrupted or day > interruption_window:
                incoming = dep.supply_quantity
            elif dep.disruption_mode == "Partial":
                incoming = dep.supply_quantity * max(0.0, 1.0 - (dep.partial_reduction_pct / 100.0))
            else:
                incoming = 0.0

        if day > 0:
            stock = stock - daily_demand + incoming
        if stock <= 0 and shortage_day is None:
            shortage_day = day

        trajectory.append(
            {
                "day": day,
                "projected_stock": round(max(0.0, stock), 1),
                "incoming": round(incoming, 1),
            }
        )

    # Pure coverage without new arrivals
    pure_coverage_days = round(usable_stock / daily_demand, 1)
    days_remaining = float(shortage_day) if shortage_day is not None else round(usable_stock / daily_demand, 1)
    now = datetime.now(timezone.utc)

    if shortage_day is not None:
        expected_shortage_date = (now + timedelta(days=shortage_day)).strftime("%Y-%m-%d")
    else:
        expected_shortage_date = "No shortage in 45d window"

    days_before_replenishment = (
        round(max(0.0, interruption_window - shortage_day), 1)
        if (is_disrupted and shortage_day is not None and interruption_window > shortage_day)
        else 0.0
    )

    if is_disrupted:
        demand_during_gap = daily_demand * max(interruption_window, dep.lead_time_days)
        required_replenishment_qty = round(max(0.0, demand_during_gap - usable_stock), 1)
    else:
        required_replenishment_qty = 0.0

    # Risk classification
    if shortage_day is not None and shortage_day <= 0:
        risk = "Stockout"
    elif (shortage_day is not None and shortage_day <= 7) or days_before_replenishment > 0:
        risk = "Critical"
    elif shortage_day is not None and shortage_day <= 14:
        risk = "Warning"
    elif (shortage_day is not None and shortage_day <= 25) or is_disrupted:
        risk = "Watch"
    else:
        risk = "Normal"

    return {
        "dependency_id": dep.dependency_id,
        "usable_stock": round(usable_stock, 1),
        "reserved_stock": round(dep.reserved_stock, 1),
        "current_stock": round(dep.current_stock, 1),
        "effective_daily_demand": round(daily_demand, 1),
        "pure_coverage_days": pure_coverage_days,
        "days_remaining": days_remaining,
        "expected_shortage_date": expected_shortage_date,
        "interruption_window_days": round(interruption_window, 1),
        "days_before_replenishment": days_before_replenishment,
        "required_replenishment_qty": required_replenishment_qty,
        "risk_status": risk,
        "trajectory": trajectory[:31],
    }


def get_hazard_intelligence(db: Session) -> Dict[str, Any]:
    active_sims = db.query(DisasterScenario).filter(DisasterScenario.status == "Active").all()
    gateways = db.query(BorderGateway).all()
    segments = db.query(TransportSegment).all()
    states = {s.id: s for s in db.query(State).all()}

    blocked_segs = [sg for sg in segments if sg.current_status in ("Blocked", "High Risk")]
    active_state_codes = {states[sc.state_id].code for sc in active_sims if sc.state_id in states}

    gateway_exposure = []
    for gw in gateways:
        dom_disaster = gw.receiving_state_code in active_state_codes
        gateway_exposure.append(
            {
                "gateway_code": gw.gateway_code,
                "name": gw.name,
                "country_name": gw.country_name,
                "receiving_state_code": gw.receiving_state_code,
                "hazard_risk": gw.hazard_risk,
                "hazard_notes": gw.hazard_notes,
                "corridor_status": gw.current_status,
                "domestic_disaster_active": dom_disaster,
            }
        )

    return {
        "susceptibility_zones": HAZARD_INTELLIGENCE_ZONES,
        "gateway_exposure": gateway_exposure,
        "active_simulated_hazards": [
            {
                "scenario_code": sc.scenario_code,
                "state_code": states[sc.state_id].code if sc.state_id in states else "",
                "disaster_type": sc.disaster_type,
                "intensity": sc.intensity,
                "classification": "simulated",
            }
            for sc in active_sims
        ],
        "affected_domestic_segments_count": len(blocked_segs),
    }


def _generate_preemptive_plans_and_sync(db: Session) -> List[PreemptiveProcurementPlan]:
    """
    Recomputes Pre-Emptive Stock Positioning plans, updates affected GeographicalSlices,
    and updates AI Decision Centre recommendations for any disrupted cross-border dependencies.
    """
    db.query(PreemptiveProcurementPlan).filter(PreemptiveProcurementPlan.status == "Pending").delete(
        synchronize_session=False
    )
    deps = db.query(CrossBorderSupplyDependency).all()
    states = {s.code: s for s in db.query(State).all()}
    active_sims = {sc.state_id for sc in db.query(DisasterScenario).filter(DisasterScenario.status == "Active").all()}
    depots = {d.depot_id: d for d in db.query(Depot).all()}
    destinations = db.query(Destination).all()

    created_plans: List[PreemptiveProcurementPlan] = []
    for dep in deps:
        st = states.get(dep.receiving_state)
        st_disaster = (st.id in active_sims) if st else False
        fc = compute_shortage_forecast(dep, state_disaster_active=st_disaster)

        is_disrupted = dep.current_corridor_status in ("Disrupted", "Delayed") and dep.disruption_mode != "None"
        # Sync GeographicalSlice if linked
        if dep.receiving_slice and st:
            sl = db.query(GeographicalSlice).filter(GeographicalSlice.slice_id == dep.receiving_slice).first()
            if sl:
                if is_disrupted:
                    sl.risk_score = round(max(sl.risk_score, 0.72 if fc["risk_status"] == "Critical" else 0.55), 2)
                    sl.risk_level = "Critical" if fc["risk_status"] in ("Critical", "Stockout") else "High"
                    sl.delivery_status = "Pre-Emptive Repositioning Needed"
                    sl.impact_reason = (
                        f"Cross-border interruption ({dep.supplier_country} -> {dep.product_name}): "
                        f"{fc['days_remaining']}d stock left, shortage {fc['expected_shortage_date']}."
                    )
                elif not st_disaster:
                    sl.risk_score = sl.base_risk_score
                    sl.risk_level = "Low"
                    sl.delivery_status = "Scheduled"
                    if "Cross-border" in (sl.impact_reason or ""):
                        sl.impact_reason = ""

        if fc["risk_status"] in ("Critical", "Warning", "Stockout") or (is_disrupted and fc["required_replenishment_qty"] > 0):
            alt_dep = depots.get(dep.domestic_alternative_depot)
            alt_stock = round(alt_dep.available_stock, 1) if alt_dep else 0.0
            st_dests = [d for d in destinations if st and d.state_id == st.id]

            route_summary = "Domestic Hub Direct Transfer"
            t_mode = "road"
            arrival_hrs = 10.0
            rem_risk = "Low"

            if st and alt_dep and st_dests:
                # Check NetworkX route from domestic alternative depot to first receiving destination
                target_dest = st_dests[0]
                alt_st_id = alt_dep.state_id
                if alt_st_id == st.id:
                    r = find_optimal_route(db, st.id, alt_dep.depot_id, target_dest.destination_id, ignore_blocks=False)
                    if r:
                        route_summary = " → ".join(r["node_sequence"])
                        t_mode = " + ".join(r["transport_modes"])
                        arrival_hrs = round(r["estimated_time_min"] / 60.0, 1)
                    else:
                        route_summary = "Direct domestic corridor blocked by hazard; air/rail escalation advised"
                        t_mode = "air/helicopter contingency"
                        arrival_hrs = 6.0
                        rem_risk = "High"
                else:
                    # Inter-state transfer (e.g. Guwahati AS-WH-GHY -> Agartala/Silchar/Dimapur)
                    route_summary = f"{alt_dep.name} → Regional NH/Rail Trunk → {st.name} Capital Hub"
                    t_mode = "rail + road"
                    arrival_hrs = 14.0

            if alt_stock < fc["required_replenishment_qty"]:
                rem_risk = "High" if alt_stock < fc["required_replenishment_qty"] * 0.5 else "Moderate"

            plan = PreemptiveProcurementPlan(
                plan_code=f"PRE-{dep.receiving_state}-{uuid.uuid4().hex[:5].upper()}",
                dependency_id=dep.dependency_id,
                product_name=dep.product_name,
                receiving_state=dep.receiving_state,
                receiving_slice=dep.receiving_slice,
                required_qty=max(fc["required_replenishment_qty"], round(dep.supply_quantity * 0.6, 1)),
                available_alt_stock=alt_stock,
                recommended_source_depot=alt_dep.name if alt_dep else dep.domestic_alternative_depot,
                transport_mode=t_mode,
                route_summary=route_summary,
                expected_arrival_hours=arrival_hrs,
                remaining_shortage_risk=rem_risk,
                recommended_dispatch_window=(
                    f"Immediate (<24h) — {fc['days_before_replenishment']}d gap before normal supply"
                    if fc["days_before_replenishment"] > 0
                    else "Advance Dispatch (within 48h)"
                ),
                priority_destinations=[d.name for d in st_dests[:3]],
                status="Pending",
            )
            db.add(plan)
            created_plans.append(plan)

            # Push transparent recommendation to AI Decision Centre if Critical/Stockout
            if st and fc["risk_status"] in ("Critical", "Stockout"):
                db.add(
                    AIRecommendation(
                        rec_code=f"REC-CB-{uuid.uuid4().hex[:5].upper()}",
                        state_id=st.id,
                        title=f"Pre-Emptive Repositioning: {dep.product_name} ({dep.receiving_state})",
                        recommendation=(
                            f"Procure & dispatch {plan.required_qty} {dep.supply_unit} of {dep.product_name} "
                            f"from {plan.recommended_source_depot} via {t_mode} before stockout on {fc['expected_shortage_date']}."
                        ),
                        reason=(
                            f"Simulated supply interruption from {dep.supplier_country} ({dep.import_gateway_or_corridor}); "
                            f"usable stock covers {fc['days_remaining']} days vs {fc['interruption_window_days']} days disruption."
                        ),
                        affected_slices=[dep.receiving_slice] if dep.receiving_slice else [],
                        suggested_depot=dep.domestic_alternative_depot,
                        suggested_route=route_summary,
                        transport_mode=t_mode,
                        expected_benefit=f"Prevents projected {fc['days_before_replenishment']}d supply gap in {st.name}.",
                        data_confidence=0.82 if not dep.is_synthetic else 0.76,
                        assumptions_or_gaps=(
                            "Based on DEMO DATA synthetic consumption rates; verify actual warehouse batch expiry & customs clearance."
                            if dep.is_synthetic
                            else "Based on operator-imported dependency dataset."
                        ),
                        status="Pending",
                    )
                )

    db.commit()
    return created_plans


def get_cross_border_overview(db: Session) -> Dict[str, Any]:
    countries = db.query(SupplierCountry).order_by(SupplierCountry.name).all()
    gateways = db.query(BorderGateway).all()
    deps = db.query(CrossBorderSupplyDependency).all()
    active_blockades = (
        db.query(CrossBorderBlockadeScenario)
        .filter(CrossBorderBlockadeScenario.status == "Active")
        .all()
    )
    plans = db.query(PreemptiveProcurementPlan).order_by(PreemptiveProcurementPlan.id.desc()).all()
    states = {s.code: s for s in db.query(State).all()}
    active_sims = {sc.state_id for sc in db.query(DisasterScenario).filter(DisasterScenario.status == "Active").all()}

    enriched_deps = []
    warnings = []
    for dep in deps:
        st = states.get(dep.receiving_state)
        st_dis = (st.id in active_sims) if st else False
        fc = compute_shortage_forecast(dep, state_disaster_active=st_dis)
        row = {
            "dependency_id": dep.dependency_id,
            "supplier_country": dep.supplier_country,
            "receiving_state": dep.receiving_state,
            "receiving_state_name": st.name if st else dep.receiving_state,
            "receiving_district": dep.receiving_district,
            "receiving_slice": dep.receiving_slice,
            "product_name": dep.product_name,
            "product_category": dep.product_category,
            "supply_channel": "CRITICAL" if dep.elevated_to_critical else dep.supply_channel,
            "base_channel": dep.supply_channel,
            "elevated_to_critical": dep.elevated_to_critical,
            "supply_quantity": dep.supply_quantity,
            "supply_unit": dep.supply_unit,
            "estimated_supply_share": dep.estimated_supply_share,
            "replenishment_frequency_days": dep.replenishment_frequency_days,
            "lead_time_days": dep.lead_time_days,
            "current_stock": dep.current_stock,
            "reserved_stock": dep.reserved_stock,
            "avg_daily_consumption": dep.avg_daily_consumption,
            "alternative_supplier": dep.alternative_supplier,
            "domestic_alternative_depot": dep.domestic_alternative_depot,
            "import_gateway_or_corridor": dep.import_gateway_or_corridor,
            "data_source": dep.data_source,
            "verification_status": dep.verification_status,
            "is_synthetic": dep.is_synthetic,
            "last_updated": dep.last_updated.isoformat() if dep.last_updated else "",
            "current_corridor_status": dep.current_corridor_status,
            "disruption_mode": dep.disruption_mode,
            "partial_reduction_pct": dep.partial_reduction_pct,
            "forecast": fc,
        }
        enriched_deps.append(row)

        if fc["risk_status"] in ("Watch", "Warning", "Critical", "Stockout"):
            warnings.append(
                {
                    "dependency_id": dep.dependency_id,
                    "receiving_state": st.name if st else dep.receiving_state,
                    "receiving_state_code": dep.receiving_state,
                    "product_name": dep.product_name,
                    "affected_supplier": dep.supplier_country,
                    "reason": (
                        f"Simulated {dep.disruption_mode} international supply interruption ({dep.import_gateway_or_corridor})"
                        if dep.disruption_mode != "None"
                        else "Low baseline coverage relative to consumption"
                    ),
                    "current_stock_coverage_days": fc["days_remaining"],
                    "estimated_replenishment_days": fc["interruption_window_days"],
                    "forecast_shortage_gap_days": fc["days_before_replenishment"],
                    "expected_shortage_date": fc["expected_shortage_date"],
                    "required_replenishment_qty": fc["required_replenishment_qty"],
                    "risk_status": fc["risk_status"],
                    "recommended_action": f"Procure {fc['required_replenishment_qty']} {dep.supply_unit} from {dep.domestic_alternative_depot} ({dep.alternative_supplier}).",
                }
            )

    scenario_mode = "SIMULATED CROSS-BORDER INTERRUPTION" if active_blockades else "NORMAL CROSS-BORDER SUPPLY SCENARIO"

    return {
        "scenario_mode": scenario_mode,
        "is_normal_mode": len(active_blockades) == 0,
        "countries": [
            {
                "code": c.code,
                "name": c.name,
                "center_lat": c.center_lat,
                "center_lng": c.center_lng,
                "bordering_states": c.bordering_states,
                "boundary_geojson": c.boundary_geojson,
                "normal_color": c.normal_color,
                "configured_status": c.configured_status,
                "is_blocked": c.configured_status == "Simulated Interruption",
                "data_source": c.data_source,
                "last_updated": c.last_updated.isoformat() if c.last_updated else "",
            }
            for c in countries
        ],
        "gateways": [
            {
                "gateway_code": g.gateway_code,
                "name": g.name,
                "country_code": g.country_code,
                "country_name": g.country_name,
                "receiving_state_code": g.receiving_state_code,
                "corridor_name": g.corridor_name,
                "lat": g.lat,
                "lng": g.lng,
                "geometry_geojson": g.geometry_geojson,
                "current_status": g.current_status,
                "hazard_risk": g.hazard_risk,
                "hazard_notes": g.hazard_notes,
                "data_source": g.data_source,
            }
            for g in gateways
        ],
        "dependencies": enriched_deps,
        "active_blockades": [
            {
                "scenario_code": b.scenario_code,
                "country_name": b.country_name,
                "scope": b.scope,
                "target_filter": b.target_filter,
                "disruption_mode": b.disruption_mode,
                "partial_reduction_pct": b.partial_reduction_pct,
                "duration_days": b.duration_days,
                "replenishment_delay_days": b.replenishment_delay_days,
                "status": b.status,
                "created_at": b.created_at.isoformat() if b.created_at else "",
            }
            for b in active_blockades
        ],
        "warnings": warnings,
        "preemptive_plans": [
            {
                "plan_code": p.plan_code,
                "dependency_id": p.dependency_id,
                "product_name": p.product_name,
                "receiving_state": p.receiving_state,
                "receiving_slice": p.receiving_slice,
                "required_qty": p.required_qty,
                "available_alt_stock": p.available_alt_stock,
                "recommended_source_depot": p.recommended_source_depot,
                "transport_mode": p.transport_mode,
                "route_summary": p.route_summary,
                "expected_arrival_hours": p.expected_arrival_hours,
                "remaining_shortage_risk": p.remaining_shortage_risk,
                "recommended_dispatch_window": p.recommended_dispatch_window,
                "priority_destinations": p.priority_destinations,
                "status": p.status,
                "operator_note": p.operator_note,
            }
            for p in plans
        ],
        "hazards": get_hazard_intelligence(db),
    }


def simulate_country_blockade(
    db: Session,
    country_name: str,
    scope: str = "entire",
    target_filter: str = "",
    disruption_mode: str = "Full",
    partial_reduction_pct: float = 100.0,
    duration_days: float = 20.0,
    replenishment_delay_days: float = 5.0,
) -> Dict[str, Any]:
    """
    Activates a simulated supply interruption for a supplier country without modifying
    base dependency stock figures. Supports multiple simultaneous country blockades.
    Only matching configured dependencies and gateways are interrupted.
    """
    country = db.query(SupplierCountry).filter(SupplierCountry.name.ilike(country_name)).first()
    if not country:
        raise ValueError(f"Supplier country '{country_name}' not found")

    deps = (
        db.query(CrossBorderSupplyDependency)
        .filter(CrossBorderSupplyDependency.supplier_country == country.name)
        .all()
    )
    gateways = db.query(BorderGateway).filter(BorderGateway.country_name == country.name).all()

    matched_deps: List[CrossBorderSupplyDependency] = []
    filt = target_filter.strip().lower()
    for dep in deps:
        if scope == "entire":
            match = True
        elif scope == "gateway" or scope == "corridor":
            match = filt in dep.import_gateway_or_corridor.lower()
        elif scope == "category":
            match = filt == dep.product_category.lower() or filt in dep.product_category.lower()
        elif scope == "product":
            match = filt in dep.product_name.lower() or filt == dep.dependency_id.lower()
        else:
            match = True

        if match:
            matched_deps.append(dep)
            dep.disruption_mode = disruption_mode
            dep.partial_reduction_pct = 100.0 if disruption_mode != "Partial" else partial_reduction_pct
            dep.disruption_duration_days = duration_days
            dep.replenishment_delay_days = replenishment_delay_days
            dep.current_corridor_status = "Delayed" if disruption_mode == "Partial" else "Disrupted"

    # Update only matching gateways
    for gw in gateways:
        if gw.base_status == "Unconfigured":
            continue
        if scope == "entire" or not filt:
            gw.current_status = "Delayed" if disruption_mode == "Partial" else "Disrupted"
        elif scope in ("gateway", "corridor") and (
            filt in gw.name.lower() or filt in gw.corridor_name.lower() or filt == gw.gateway_code.lower()
        ):
            gw.current_status = "Delayed" if disruption_mode == "Partial" else "Disrupted"
        elif any(filt in d.import_gateway_or_corridor.lower() or gw.corridor_name == d.import_gateway_or_corridor for d in matched_deps):
            if scope in ("category", "product"):
                gw.current_status = "Delayed"
            else:
                gw.current_status = "Disrupted"

    country.configured_status = "Simulated Interruption"

    scen = CrossBorderBlockadeScenario(
        scenario_code=f"BLK-{country.code}-{uuid.uuid4().hex[:5].upper()}",
        country_name=country.name,
        scope=scope,
        target_filter=target_filter,
        disruption_mode=disruption_mode,
        partial_reduction_pct=partial_reduction_pct,
        duration_days=duration_days,
        replenishment_delay_days=replenishment_delay_days,
        status="Active",
        notes=f"Simulated {disruption_mode} interruption ({scope}) for {duration_days}d + {replenishment_delay_days}d delay.",
    )
    db.add(scen)
    db.commit()

    plans = _generate_preemptive_plans_and_sync(db)

    # Recalculate supply allocation in affected states
    from app.services.slice_supply_service import recalculate_slice_supply
    affected_states = {d.receiving_state for d in matched_deps}
    for st_code in affected_states:
        st = db.query(State).filter(State.code == st_code).first()
        if st:
            calculate_dynamic_supply_allocation(db, st.id, is_revised=True, persist=True)
            recalculate_slice_supply(db, st.id, is_revised=True)

    return {
        "scenario_code": scen.scenario_code,
        "country": country.name,
        "matched_dependencies": len(matched_deps),
        "affected_states": sorted(list(affected_states)),
        "preemptive_plans_generated": len(plans),
    }


def reset_cross_border_simulations(db: Session, country_name: Optional[str] = None) -> Dict[str, Any]:
    """Restores normal country appearance, normal corridors, and original stock projections."""
    countries_q = db.query(SupplierCountry)
    deps_q = db.query(CrossBorderSupplyDependency)
    gws_q = db.query(BorderGateway)
    scens_q = db.query(CrossBorderBlockadeScenario).filter(CrossBorderBlockadeScenario.status == "Active")

    if country_name:
        countries_q = countries_q.filter(SupplierCountry.name.ilike(country_name))
        deps_q = deps_q.filter(CrossBorderSupplyDependency.supplier_country.ilike(country_name))
        gws_q = gws_q.filter(BorderGateway.country_name.ilike(country_name))
        scens_q = scens_q.filter(CrossBorderBlockadeScenario.country_name.ilike(country_name))

    for c in countries_q.all():
        c.configured_status = "Normal"
    for d in deps_q.all():
        d.current_corridor_status = "Active"
        d.disruption_mode = "None"
        d.partial_reduction_pct = 0.0
        d.disruption_duration_days = 0.0
        d.replenishment_delay_days = 0.0
    for g in gws_q.all():
        g.current_status = g.base_status
    for s in scens_q.all():
        s.status = "Reset"

    db.query(PreemptiveProcurementPlan).delete(synchronize_session=False)
    db.commit()
    _generate_preemptive_plans_and_sync(db)

    # Restore state allocations if no domestic simulation active
    from app.services.slice_supply_service import recalculate_slice_supply
    for st in db.query(State).all():
        has_dom = db.query(DisasterScenario).filter(DisasterScenario.state_id == st.id, DisasterScenario.status == "Active").count() > 0
        calculate_dynamic_supply_allocation(db, st.id, is_revised=has_dom, persist=True)
        recalculate_slice_supply(db, st.id, is_revised=has_dom)

    return {"status": "reset", "country": country_name or "ALL"}


def get_combined_scenario_comparison(db: Session, state_code: str) -> Dict[str, Any]:
    """
    Compares NORMAL vs COUNTRY BLOCKADE vs DISASTER vs COMBINED DISRUPTION for a receiving state.
    """
    st = db.query(State).filter(State.code == state_code.upper()).first()
    if not st:
        raise ValueError("State not found")

    deps = db.query(CrossBorderSupplyDependency).filter(CrossBorderSupplyDependency.receiving_state == st.code).all()
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == st.id).all()
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == st.id).all()
    active_dom = db.query(DisasterScenario).filter(DisasterScenario.state_id == st.id, DisasterScenario.status == "Active").count() > 0
    active_cb = any(d.disruption_mode != "None" for d in deps)

    # Evaluate 4 scenarios analytically from current state + dependency topology
    base_shortage = 0.0
    cb_shortage = 0.0
    combined_shortage = 0.0
    for d in deps:
        usable = max(0.0, d.current_stock - d.reserved_stock)
        # Normal
        base_shortage += 0.0
        # Country blockade only
        gap_days = d.disruption_duration_days if d.disruption_mode != "None" else 20.0
        cb_shortage += max(0.0, (d.avg_daily_consumption * gap_days) - usable)
        # Combined (blockade + 20% domestic disaster demand surge)
        combined_shortage += max(0.0, (d.avg_daily_consumption * 1.2 * gap_days) - usable)

    blocked_segs = sum(1 for sg in segments if sg.current_status == "Blocked")
    affected_slices = sum(1 for sl in slices if sl.affected_percentage > 0)

    return {
        "state_code": st.code,
        "state_name": st.name,
        "active_domestic_disaster": active_dom,
        "active_cross_border_blockade": active_cb,
        "scenarios": [
            {
                "mode": "NORMAL",
                "affected_products": 0,
                "blocked_corridors": 0,
                "affected_slices": 0,
                "projected_shortage_units": round(base_shortage, 1),
                "recommended_posture": "Standard scheduled replenishment",
            },
            {
                "mode": "COUNTRY BLOCKADE ONLY",
                "affected_products": len(deps),
                "blocked_corridors": len({d.import_gateway_or_corridor for d in deps}),
                "affected_slices": len({d.receiving_slice for d in deps if d.receiving_slice}),
                "projected_shortage_units": round(cb_shortage, 1),
                "recommended_posture": "Pre-emptive transfer from domestic regional depots",
            },
            {
                "mode": "DOMESTIC DISASTER ONLY",
                "affected_products": 0,
                "blocked_corridors": blocked_segs,
                "affected_slices": affected_slices,
                "projected_shortage_units": round(sum(sl.critical_demand for sl in slices if sl.affected_percentage > 0) * 0.35, 1),
                "recommended_posture": "NetworkX domestic rerouting + heli/waterway fallback",
            },
            {
                "mode": "COMBINED DISRUPTION",
                "affected_products": len(deps),
                "blocked_corridors": blocked_segs + len({d.import_gateway_or_corridor for d in deps}),
                "affected_slices": max(affected_slices, len({d.receiving_slice for d in deps if d.receiving_slice})),
                "projected_shortage_units": round(combined_shortage, 1),
                "recommended_posture": "Priority CRITICAL elevation + multi-modal air/rail pre-positioning",
            },
        ],
    }


def add_or_update_dependency(db: Session, payload: Dict[str, Any], dependency_id: Optional[str] = None) -> CrossBorderSupplyDependency:
    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == State.id).all()
    st = db.query(State).filter(State.code == payload["receiving_state"].upper()).first()
    if not st:
        raise ValueError(f"Receiving state '{payload['receiving_state']}' is not one of the 8 NE states.")

    # Auto-ensure SupplierCountry exists if user adds a future country without code changes!
    c_name = payload["supplier_country"].strip()
    existing_country = db.query(SupplierCountry).filter(SupplierCountry.name.ilike(c_name)).first()
    if not existing_country:
        db.add(
            SupplierCountry(
                code=c_name[:2].upper(),
                name=c_name,
                center_lat=st.center_lat + 1.2,
                center_lng=st.center_lng + 1.2,
                bordering_states=[st.code],
                boundary_geojson={"type": "Polygon", "coordinates": [[[st.center_lng + 1.0, st.center_lat + 1.0], [st.center_lng + 1.6, st.center_lat + 1.0], [st.center_lng + 1.6, st.center_lat + 1.6], [st.center_lng + 1.0, st.center_lat + 1.6], [st.center_lng + 1.0, st.center_lat + 1.0]]]},
                normal_color="#0EA5E9",
                configured_status="Normal",
                data_source="Operator Configured Supplier Country",
            )
        )

    if dependency_id:
        dep = db.query(CrossBorderSupplyDependency).filter(CrossBorderSupplyDependency.dependency_id == dependency_id).first()
        if not dep:
            raise ValueError("Dependency not found")
    else:
        dep = CrossBorderSupplyDependency(
            dependency_id=f"CBD-{st.code}-{uuid.uuid4().hex[:5].upper()}",
        )
        db.add(dep)

    for field in (
        "supplier_country",
        "receiving_district",
        "receiving_slice",
        "product_name",
        "product_category",
        "supply_channel",
        "supply_quantity",
        "supply_unit",
        "estimated_supply_share",
        "replenishment_frequency_days",
        "lead_time_days",
        "current_stock",
        "reserved_stock",
        "avg_daily_consumption",
        "alternative_supplier",
        "domestic_alternative_depot",
        "import_gateway_or_corridor",
    ):
        if field in payload and payload[field] is not None:
            setattr(dep, field, payload[field])

    dep.receiving_state = st.code
    dep.data_source = payload.get("data_source") or "Operator Manual Configuration"
    dep.verification_status = payload.get("verification_status") or "Verified"
    dep.is_synthetic = bool(payload.get("is_synthetic", False))
    dep.last_updated = datetime.now(timezone.utc)

    db.commit()
    db.refresh(dep)
    _generate_preemptive_plans_and_sync(db)
    return dep


def delete_dependency(db: Session, dependency_id: str) -> None:
    dep = db.query(CrossBorderSupplyDependency).filter(CrossBorderSupplyDependency.dependency_id == dependency_id).first()
    if not dep:
        raise ValueError("Dependency not found")
    db.delete(dep)
    db.commit()
    _generate_preemptive_plans_and_sync(db)


def elevate_dependency_priority(db: Session, dependency_id: str, elevate: bool) -> CrossBorderSupplyDependency:
    dep = db.query(CrossBorderSupplyDependency).filter(CrossBorderSupplyDependency.dependency_id == dependency_id).first()
    if not dep:
        raise ValueError("Dependency not found")
    dep.elevated_to_critical = elevate
    db.commit()
    db.refresh(dep)
    st = db.query(State).filter(State.code == dep.receiving_state).first()
    if st:
        calculate_dynamic_supply_allocation(db, st.id, is_revised=True, persist=True)
    return dep


def act_on_preemptive_plan(
    db: Session,
    plan_code: str,
    status: str,
    operator_note: str = "",
    modified_qty: Optional[float] = None,
    modified_depot: Optional[str] = None,
) -> PreemptiveProcurementPlan:
    plan = db.query(PreemptiveProcurementPlan).filter(PreemptiveProcurementPlan.plan_code == plan_code).first()
    if not plan:
        raise ValueError("Pre-emptive plan not found")
    plan.status = status
    if operator_note:
        plan.operator_note = operator_note
    if modified_qty is not None:
        plan.required_qty = modified_qty
    if modified_depot:
        plan.recommended_source_depot = modified_depot
    db.commit()
    db.refresh(plan)
    return plan


def import_dependencies_csv(db: Session, file_bytes: bytes, filename: str) -> Dict[str, Any]:
    text = file_bytes.decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows = list(reader)
    if not rows:
        raise ValueError("Uploaded CSV is empty or missing headers.")

    required = {"supplier_country", "receiving_state", "product_name", "current_stock", "avg_daily_consumption"}
    headers = {h.strip().lower() for h in (reader.fieldnames or [])}
    if not required.issubset(headers):
        raise ValueError(f"CSV missing required columns: {sorted(required)}")

    imported = 0
    for r in rows:
        norm = {k.strip().lower(): (v.strip() if v else "") for k, v in r.items() if k}
        st_code = norm["receiving_state"].upper()
        if not db.query(State).filter(State.code == st_code).first():
            continue
        add_or_update_dependency(
            db,
            {
                "supplier_country": norm["supplier_country"],
                "receiving_state": st_code,
                "receiving_district": norm.get("receiving_district") or "Statewide",
                "receiving_slice": norm.get("receiving_slice") or None,
                "product_name": norm["product_name"],
                "product_category": norm.get("product_category") or "Other Essentials",
                "supply_channel": norm.get("supply_channel") or "REGULAR",
                "supply_quantity": float(norm.get("supply_quantity") or 1000),
                "supply_unit": norm.get("supply_unit") or "units",
                "estimated_supply_share": float(norm.get("estimated_supply_share") or 50),
                "replenishment_frequency_days": float(norm.get("replenishment_frequency_days") or 10),
                "lead_time_days": float(norm.get("lead_time_days") or 4),
                "current_stock": float(norm["current_stock"]),
                "reserved_stock": float(norm.get("reserved_stock") or 0),
                "avg_daily_consumption": float(norm["avg_daily_consumption"]),
                "alternative_supplier": norm.get("alternative_supplier") or "Domestic Buffer",
                "domestic_alternative_depot": norm.get("domestic_alternative_depot") or f"{st_code}-WH-01",
                "import_gateway_or_corridor": norm.get("import_gateway_or_corridor") or f"{norm['supplier_country']} - {st_code} Corridor",
                "data_source": f"Imported ({filename})",
                "verification_status": "Imported",
                "is_synthetic": False,
            },
        )
        imported += 1

    if imported == 0:
        raise ValueError("No valid rows matched North-Eastern state codes (AS, AR, SK, ML, NL, MN, MZ, TR).")

    db.add(
        DataSource(
            code=f"CB-IMP-{uuid.uuid4().hex[:5].upper()}",
            name=f"Cross-Border Dependency Import ({filename})",
            data_type="cross_border",
            classification="imported",
            is_real=True,
            confidence=0.95,
            description=f"Imported {imported} cross-border product dependency rows.",
            license_info="Operator Provided",
        )
    )
    db.commit()
    return {"imported_count": imported, "filename": filename, "verification_status": "Imported"}


def export_dependency_template_csv() -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "supplier_country", "receiving_state", "receiving_district", "receiving_slice",
        "product_name", "product_category", "supply_channel", "supply_quantity", "supply_unit",
        "estimated_supply_share", "replenishment_frequency_days", "lead_time_days",
        "current_stock", "reserved_stock", "avg_daily_consumption",
        "alternative_supplier", "domestic_alternative_depot", "import_gateway_or_corridor", "note"
    ])
    writer.writerow([
        "Bangladesh", "TR", "West Tripura (Agartala)", "",
        "Essential Medicine (DEMO DATA)", "Medicine", "CRITICAL", "1000", "units",
        "65", "10", "3", "2000", "200", "100",
        "Guwahati Domestic Pharma Hub", "AS-WH-GHY", "Dhaka - Akhaura - Agartala Corridor",
        "DEMO DATA - Replace with real verified product figures"
    ])
    return buf.getvalue()
