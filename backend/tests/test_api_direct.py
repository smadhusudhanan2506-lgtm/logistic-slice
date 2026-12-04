import asyncio
import json
import os
import sys
import unittest
from io import BytesIO
from starlette.datastructures import UploadFile

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ["DATABASE_URL"] = "sqlite:///./test_direct_logislice.db"

from app.db import SessionLocal, engine
from app.main import init_database
from app.routers.api import (
    regional_overview,
    state_workspace,
    generate_slices,
    compare_hex_resolutions,
    add_custom_slice,
    segment_detail,
    split_segment,
    simulate_disaster,
    reset_simulation,
    multimodal_routes,
    recalculate_supply_chain,
    adjust_inventory,
    create_state_shipment,
    change_shipment_status,
    act_on_recommendation,
    download_csv_report,
    download_pdf_report,
    upload_operational_dataset,
    SliceGenerateReq,
    CustomSliceReq,
    SegmentSplitReq,
    SimulateReq,
    InventoryAdjustReq,
    CreateShipmentReq,
    UpdateShipmentStatusReq,
    RecActionReq,
)


class LogiSliceDirectAcceptanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.path.exists("test_direct_logislice.db"):
            os.remove("test_direct_logislice.db")
        init_database()

    @classmethod
    def tearDownClass(cls):
        engine.dispose()
        if os.path.exists("test_direct_logislice.db"):
            try:
                os.remove("test_direct_logislice.db")
            except OSError:
                pass

    def setUp(self):
        self.db = SessionLocal()

    def tearDown(self):
        self.db.close()

    def test_01_overview_and_eight_states(self):
        data = regional_overview(self.db)
        self.assertTrue(data["is_simulation_mode"])
        self.assertEqual(len(data["state_cards"]), 8)
        names = {s["name"] for s in data["state_cards"]}
        self.assertEqual(
            names,
            {"Assam", "Arunachal Pradesh", "Sikkim", "Meghalaya", "Nagaland", "Manipur", "Mizoram", "Tripura"},
        )

    def test_02_independent_state_workspaces(self):
        as_ws = state_workspace("AS", self.db)
        ar_ws = state_workspace("AR", self.db)
        self.assertEqual(as_ws["state"]["code"], "AS")
        self.assertEqual(ar_ws["state"]["code"], "AR")
        self.assertNotEqual(as_ws["state"]["center_lat"], ar_ws["state"]["center_lat"])
        self.assertTrue(as_ws["slices"][0]["slice_id"].startswith("AS-"))
        self.assertTrue(ar_ws["slices"][0]["slice_id"].startswith("AR-"))

    def test_03_dynamic_slicing_methods_and_custom_slice(self):
        r_hex = generate_slices("AS", SliceGenerateReq(method="hexagonal", resolution=6), self.db)
        self.assertGreater(r_hex["count"], 5)

        r_cmp = compare_hex_resolutions("AS", self.db)
        self.assertEqual(len(r_cmp["comparison"]), 3)

        r_cst = add_custom_slice(
            "AS",
            CustomSliceReq(
                name="Custom Sector Test",
                geometry_geojson={
                    "type": "Polygon",
                    "coordinates": [[[92.5, 26.2], [92.8, 26.2], [92.8, 26.5], [92.5, 26.5], [92.5, 26.2]]],
                },
            ),
            self.db,
        )
        self.assertTrue(r_cst["slice_id"].startswith("AS-CST-"))

        r_dis = generate_slices("AS", SliceGenerateReq(method="district", resolution=1), self.db)
        self.assertGreater(r_dis["count"], 3)

        r_grd = generate_slices("AS", SliceGenerateReq(method="grid", resolution=38), self.db)
        self.assertGreater(r_grd["count"], 5)

    def test_04_transport_segment_inspection_and_split(self):
        ws = state_workspace("AS", self.db)
        seg_id = ws["segments"][0]["segment_id"]
        detail = segment_detail(seg_id, self.db)
        self.assertEqual(detail["segment_id"], seg_id)
        split_res = split_segment(seg_id, SegmentSplitReq(parts=4), self.db)
        self.assertEqual(len(split_res["sub_segments"]), 4)

    def test_05_assam_flood_simulation_isolation_and_routing(self):
        sim = simulate_disaster(
            "AS",
            SimulateReq(
                disaster_type="Flood",
                intensity=4.2,
                duration_hours=36,
                scenario_name="Assam Upper Brahmaputra Flood Test",
                center_lat=27.43,
                center_lng=94.68,
                radius_km=36.0,
            ),
            self.db,
        )
        self.assertGreater(sim["affected_slices_count"], 0)
        self.assertGreater(sim["blocked_segments_count"], 0)
        self.assertIn("before_metrics", sim)
        self.assertIn("after_metrics", sim)

        # Verify Arunachal Pradesh remains completely unaffected
        ar_ws = state_workspace("AR", self.db)
        self.assertEqual(ar_ws["state"]["operational_status"], "Normal")
        self.assertTrue(all(s["affected_percentage"] == 0.0 for s in ar_ws["slices"]))
        self.assertTrue(all(sg["current_status"] == "Open" for sg in ar_ws["segments"]))

        # Verify multi-modal alternative route exists for Dhemaji
        mm = multimodal_routes("AS", "AS-DST-DHM", "Critical", self.db)
        self.assertIsNotNone(mm["recommended"])

        # Verify dynamic 3-channel supply allocation
        recalc = recalculate_supply_chain("AS", self.db)
        ch_map = {c["channel"]: c for c in recalc["channels"]}
        self.assertGreater(ch_map["CRITICAL"]["required"], 0)
        self.assertGreater(ch_map["REGULAR"]["required"], 0)
        self.assertGreater(ch_map["BULK"]["required"], 0)

    def test_06_reset_restores_baseline_cleanly(self):
        res = reset_simulation("AS", self.db)
        self.assertEqual(res["status"], "reset")
        as_ws = state_workspace("AS", self.db)
        self.assertEqual(as_ws["state"]["operational_status"], "Normal")
        self.assertTrue(all(s["affected_percentage"] == 0.0 for s in as_ws["slices"]))
        self.assertTrue(all(sg["current_status"] == "Open" for sg in as_ws["segments"]))

    def test_07_ai_shipments_inventory_upload_and_reports(self):
        as_ws = state_workspace("AS", self.db)
        rec_code = as_ws["recommendations"][0]["rec_code"]
        act = act_on_recommendation(
            rec_code, RecActionReq(status="Approved", operator_note="Verified"), self.db
        )
        self.assertEqual(act["status"], "Approved")

        # Inventory replenish
        inv_res = adjust_inventory(
            InventoryAdjustReq(
                depot_id="AS-WH-GHY",
                category="Medicine",
                channel="CRITICAL",
                delta_qty=50,
                action="replenish",
            ),
            self.db,
        )
        self.assertGreater(inv_res["available_stock"], 0)

        # Shipment create & dispatch
        shp_new = create_state_shipment(
            "AS",
            CreateShipmentReq(
                origin_depot_id="AS-WH-GHY",
                destination_id="AS-DST-MAJ",
                goods_category="Medicine",
                supply_channel="CRITICAL",
                quantity=40,
            ),
            self.db,
        )
        st_upd = change_shipment_status(
            shp_new["shipment_id"], UpdateShipmentStatusReq(status="Dispatched"), self.db
        )
        self.assertEqual(st_upd["status"], "Dispatched")

        # GeoJSON upload
        geojson_bytes = json.dumps({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {"name": "Uploaded Relief Depot"},
                "geometry": {"type": "Point", "coordinates": [92.1, 26.2]},
            }],
        }).encode("utf-8")
        up_file = UploadFile(filename="depots.geojson", file=BytesIO(geojson_bytes))
        up_res = asyncio.run(upload_operational_dataset("AS", dataset_kind="depot", file=up_file, db=self.db))
        self.assertEqual(up_res["classification"], "imported")

        # CSV & PDF reports
        csv_res = download_csv_report("AS", self.db)
        self.assertIn("LOGISLICE SIMULATION REPORT", csv_res.body.decode("utf-8"))

        pdf_res = download_pdf_report("AS", self.db)
        self.assertEqual(pdf_res.body[:4], b"%PDF")


if __name__ == "__main__":
    unittest.main(verbosity=2)
