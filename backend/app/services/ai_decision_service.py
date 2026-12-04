from typing import Any, Dict, List, Optional
import uuid
from sqlalchemy.orm import Session
from app.models import (
    AIRecommendation,
    Depot,
    Destination,
    GeographicalSlice,
    TransportSegment,
    SupplyAllocation,
)
from app.services.route_optimisation_service import compare_multimodal_options


def generate_recommendations_for_state(
    db: Session,
    state_id: int,
    simulation_run_id: Optional[int] = None,
) -> List[AIRecommendation]:
    """
    Transparent rule-based + NetworkX/SciPy optimization decision support engine.
    Never claims trained ML predictions; explicitly reports confidence and data assumptions.
    """
    db.query(AIRecommendation).filter(
        AIRecommendation.state_id == state_id,
        AIRecommendation.status == "Pending",
    ).delete(synchronize_session=False)

    slices = db.query(GeographicalSlice).filter(GeographicalSlice.state_id == state_id).all()
    segments = db.query(TransportSegment).filter(TransportSegment.state_id == state_id).all()
    depots = db.query(Depot).filter(Depot.state_id == state_id).all()
    destinations = db.query(Destination).filter(Destination.state_id == state_id).all()
    allocs = db.query(SupplyAllocation).filter(
        SupplyAllocation.state_id == state_id,
        SupplyAllocation.is_revised == True,
    ).all()

    affected_slices = [s for s in slices if s.affected_percentage > 0]
    blocked_segs = [sg for sg in segments if sg.current_status == "Blocked"]
    disrupted_depots = [d for d in depots if d.operational_status in ("Disrupted", "Offline")]
    healthy_depots = [d for d in depots if d.operational_status == "Operational"]

    recs: List[AIRecommendation] = []

    # 1. Blocked segment & alternative route recommendation per disrupted destination
    for dst in destinations:
        if dst.connectivity_status in ("Disrupted", "Cut Off", "Partially Disrupted"):
            mm = compare_multimodal_options(db, state_id, dst.destination_id, urgency="Critical")
            best = mm.get("recommended")
            if best:
                recs.append(
                    AIRecommendation(
                        rec_code=f"REC-{uuid.uuid4().hex[:6].upper()}",
                        state_id=state_id,
                        simulation_run_id=simulation_run_id,
                        title=f"Reroute {dst.name} via {best['depot_name']}",
                        recommendation=(
                            f"Dispatch supplies to {dst.name} from {best['depot_name']} using "
                            f"{' + '.join(best['transport_modes']).upper()} ({best['distance_km']} km, ~{best['estimated_time_min']} min)."
                        ),
                        reason=(
                            f"Destination connectivity is '{dst.connectivity_status}' due to "
                            f"{len(blocked_segs)} blocked corridor(s). Alternative path avoids severed links."
                        ),
                        affected_slices=[dst.slice_id] if dst.slice_id else [s.slice_id for s in affected_slices[:3]],
                        suggested_depot=best["depot_id"],
                        suggested_route=" → ".join(best["node_sequence"]),
                        transport_mode=" + ".join(best["transport_modes"]),
                        expected_benefit=f"Restores supply access to {dst.population_served} residents in ~{round(best['estimated_time_min']/60, 1)} hrs.",
                        data_confidence=0.84 if "helicopter" not in best["transport_modes"] else 0.72,
                        assumptions_or_gaps="Assumes synthetic road/helipad availability holds; live field verification required before dispatch.",
                        status="Pending",
                    )
                )
            else:
                recs.append(
                    AIRecommendation(
                        rec_code=f"REC-{uuid.uuid4().hex[:6].upper()}",
                        state_id=state_id,
                        simulation_run_id=simulation_run_id,
                        title=f"Emergency Contingency Required for {dst.name}",
                        recommendation=f"Request engineering clearance or verified air-drop authorization for {dst.name}.",
                        reason="All verified road, rail, water, and helicopter corridors are currently blocked or weather-restricted.",
                        affected_slices=[dst.slice_id] if dst.slice_id else [],
                        suggested_depot=healthy_depots[0].depot_id if healthy_depots else "N/A",
                        suggested_route="No feasible surface/air route in current topology",
                        transport_mode="Contingency Air-Drop (Approval Required)",
                        expected_benefit="Prevents total isolation of Critical medical supplies.",
                        data_confidence=0.62,
                        assumptions_or_gaps="Air-drop permissions and drop-zone coordinates are not yet verified in live dataset.",
                        status="Pending",
                    )
                )

    # 2. Alternative depot shift when a depot is disrupted
    if disrupted_depots and healthy_depots:
        alt_dep = max(healthy_depots, key=lambda d: d.available_stock)
        dis_names = ", ".join(d.depot_id for d in disrupted_depots)
        recs.append(
            AIRecommendation(
                rec_code=f"REC-{uuid.uuid4().hex[:6].upper()}",
                state_id=state_id,
                simulation_run_id=simulation_run_id,
                title=f"Shift Allocation from Disrupted Depot(s) to {alt_dep.depot_id}",
                recommendation=f"Reassign outgoing dispatches from {dis_names} to {alt_dep.name} ({round(alt_dep.available_stock, 0)} units available).",
                reason=f"{len(disrupted_depots)} depot(s) fall inside the simulated disaster footprint with reduced throughput.",
                affected_slices=[s.slice_id for s in affected_slices[:4]],
                suggested_depot=alt_dep.depot_id,
                suggested_route="Dynamic multi-slice reassignment",
                transport_mode="Multi-Modal",
                expected_benefit="Prevents dispatch bottlenecks at flood/landslide-impacted hubs.",
                data_confidence=0.81,
                assumptions_or_gaps="Based on synthetic depot stock counts; confirm physical loading bay status.",
                status="Pending",
            )
        )

    # 3. Critical channel prioritization & shipment splitting if shortages exist
    crit_short = sum(a.shortage_qty for a in allocs if a.channel == "CRITICAL")
    bulk_short = sum(a.shortage_qty for a in allocs if a.channel == "BULK")
    if affected_slices or crit_short > 0 or bulk_short > 0:
        recs.append(
            AIRecommendation(
                rec_code=f"REC-{uuid.uuid4().hex[:6].upper()}",
                state_id=state_id,
                simulation_run_id=simulation_run_id,
                title="Prioritise CRITICAL Medical Channel & Split BULK Convoys",
                recommendation=(
                    "Reserve high-speed/helicopter payload exclusively for CRITICAL medicines and split BULK grain/fuel "
                    "consignments into smaller 4x4 loads across secondary hill bypasses."
                ),
                reason=(
                    f"{len(affected_slices)} slice(s) impacted; SciPy solver prioritizes high-urgency medical items "
                    f"(Critical shortage: {round(crit_short, 1)}, Bulk shortage: {round(bulk_short, 1)})."
                ),
                affected_slices=[s.slice_id for s in affected_slices[:5]],
                suggested_depot=healthy_depots[0].depot_id if healthy_depots else "N/A",
                suggested_route="Priority Channel Separation",
                transport_mode="Helicopter (Critical) + Light Truck (Bulk)",
                expected_benefit="Maximises Critical survival coverage while respecting mountain bridge axle limits.",
                data_confidence=0.86,
                assumptions_or_gaps="Rule-based + linear optimisation output; actual vehicle fleet count not connected.",
                status="Pending",
            )
        )

    # 4. Pre-position stock in high-risk slices if no active disruption yet
    if not recs:
        top_depot = max(depots, key=lambda d: d.available_stock) if depots else None
        recs.append(
            AIRecommendation(
                rec_code=f"REC-{uuid.uuid4().hex[:6].upper()}",
                state_id=state_id,
                simulation_run_id=simulation_run_id,
                title="Pre-Position Buffer Stock at Forward Depots",
                recommendation=(
                    f"Pre-stage 15% extra CRITICAL & REGULAR buffer stock from {top_depot.name if top_depot else 'Regional Hub'} "
                    "ahead of monsoon/winter hazard window."
                ),
                reason="Baseline network is Open; pre-positioning reduces cut-off vulnerability in single-road valleys.",
                affected_slices=[s.slice_id for s in slices[:3]],
                suggested_depot=top_depot.depot_id if top_depot else "N/A",
                suggested_route="Primary National Highway Corridor",
                transport_mode="Road + Rail",
                expected_benefit="Increases remote slice stock coverage from ~5 days to 7+ days.",
                data_confidence=0.79,
                assumptions_or_gaps="Synthetic baseline demand; connect historical district consumption CSV for calibration.",
                status="Pending",
            )
        )

    db.add_all(recs)
    db.commit()
    return recs


def update_recommendation_status(
    db: Session,
    rec_code: str,
    status: str,
    operator_note: str = "",
    modified_depot: Optional[str] = None,
    modified_mode: Optional[str] = None,
) -> AIRecommendation:
    rec = db.query(AIRecommendation).filter(AIRecommendation.rec_code == rec_code).first()
    if not rec:
        raise ValueError("Recommendation not found")
    rec.status = status
    if operator_note:
        rec.operator_note = operator_note
    if modified_depot:
        rec.suggested_depot = modified_depot
    if modified_mode:
        rec.transport_mode = modified_mode
    db.commit()
    db.refresh(rec)
    return rec
