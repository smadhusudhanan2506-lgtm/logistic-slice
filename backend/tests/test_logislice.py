import json
import os
import subprocess
import sys
import time
import unittest
import httpx

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))


class LogiSliceAcceptanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db_path = os.path.abspath("test_logislice_e2e.db")
        if os.path.exists(cls.db_path):
            os.remove(cls.db_path)

        env = os.environ.copy()
        env["DATABASE_URL"] = f"sqlite:///{cls.db_path}"
        cls.proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8012"],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        cls.base_url = "http://127.0.0.1:8012"
        ready = False
        for _ in range(60):
            try:
                r = httpx.get(f"{cls.base_url}/api/health", timeout=2.0)
                if r.status_code == 200:
                    ready = True
                    break
            except Exception:
                time.sleep(0.5)
        if not ready:
            cls.proc.terminate()
            raise RuntimeError("Uvicorn test server failed to start within 30s")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(timeout=5)
        except Exception:
            cls.proc.kill()
        if os.path.exists(cls.db_path):
            try:
                os.remove(cls.db_path)
            except OSError:
                pass

    def test_01_overview_and_eight_states(self):
        res = httpx.get(f"{self.base_url}/api/overview", timeout=10.0)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["is_simulation_mode"])
        self.assertEqual(len(data["state_cards"]), 8)
        names = {s["name"] for s in data["state_cards"]}
        self.assertEqual(
            names,
            {"Assam", "Arunachal Pradesh", "Sikkim", "Meghalaya", "Nagaland", "Manipur", "Mizoram", "Tripura"},
        )

    def test_02_independent_state_workspaces(self):
        as_ws = httpx.get(f"{self.base_url}/api/states/AS/workspace", timeout=10.0).json()
        ar_ws = httpx.get(f"{self.base_url}/api/states/AR/workspace", timeout=10.0).json()
        self.assertEqual(as_ws["state"]["code"], "AS")
        self.assertEqual(ar_ws["state"]["code"], "AR")
        self.assertNotEqual(as_ws["state"]["center_lat"], ar_ws["state"]["center_lat"])
        self.assertTrue(as_ws["slices"][0]["slice_id"].startswith("AS-"))
        self.assertTrue(ar_ws["slices"][0]["slice_id"].startswith("AR-"))

    def test_03_dynamic_slicing_methods_and_custom_slice(self):
        r_hex = httpx.post(
            f"{self.base_url}/api/states/AS/slices/generate",
            json={"method": "hexagonal", "resolution": 6},
            timeout=10.0,
        )
        self.assertEqual(r_hex.status_code, 200)
        self.assertGreater(r_hex.json()["count"], 5)

        r_cmp = httpx.get(f"{self.base_url}/api/states/AS/slices/compare-resolutions", timeout=15.0)
        self.assertEqual(r_cmp.status_code, 200)
        self.assertEqual(len(r_cmp.json()["comparison"]), 3)

        r_cst = httpx.post(
            f"{self.base_url}/api/states/AS/slices/custom",
            json={
                "name": "Custom Sector Test",
                "geometry_geojson": {
                    "type": "Polygon",
                    "coordinates": [[[92.5, 26.2], [92.8, 26.2], [92.8, 26.5], [92.5, 26.5], [92.5, 26.2]]],
                },
            },
            timeout=10.0,
        )
        self.assertEqual(r_cst.status_code, 200)
        self.assertTrue(r_cst.json()["slice_id"].startswith("AS-CST-"))

        r_grd = httpx.post(
            f"{self.base_url}/api/states/AS/slices/generate",
            json={"method": "grid", "resolution": 38},
            timeout=10.0,
        )
        self.assertEqual(r_grd.status_code, 200)

    def test_04_transport_segment_inspection_and_split(self):
        ws = httpx.get(f"{self.base_url}/api/states/AS/workspace", timeout=10.0).json()
        seg_id = ws["segments"][0]["segment_id"]
        detail = httpx.get(f"{self.base_url}/api/segments/{seg_id}", timeout=10.0).json()
        self.assertEqual(detail["segment_id"], seg_id)
        split_res = httpx.post(f"{self.base_url}/api/segments/{seg_id}/split", json={"parts": 4}, timeout=10.0)
        self.assertEqual(split_res.status_code, 200)
        self.assertEqual(len(split_res.json()["sub_segments"]), 4)

    def test_05_assam_flood_simulation_isolation_and_routing(self):
        sim_res = httpx.post(
            f"{self.base_url}/api/states/AS/simulate",
            json={
                "disaster_type": "Flood",
                "intensity": 4.2,
                "duration_hours": 36,
                "scenario_name": "Assam Upper Brahmaputra Flood Test",
                "center_lat": 27.43,
                "center_lng": 94.68,
                "radius_km": 36.0,
            },
            timeout=15.0,
        )
        self.assertEqual(sim_res.status_code, 200)
        sim = sim_res.json()
        self.assertGreater(sim["affected_slices_count"], 0)
        self.assertGreater(sim["blocked_segments_count"], 0)
        self.assertIn("before_metrics", sim)
        self.assertIn("after_metrics", sim)

        # Verify Arunachal Pradesh remains completely unaffected
        ar_ws = httpx.get(f"{self.base_url}/api/states/AR/workspace", timeout=10.0).json()
        self.assertEqual(ar_ws["state"]["operational_status"], "Normal")
        self.assertTrue(all(s["affected_percentage"] == 0.0 for s in ar_ws["slices"]))
        self.assertTrue(all(sg["current_status"] == "Open" for sg in ar_ws["segments"]))

        # Verify multi-modal alternative route exists for Dhemaji
        mm_res = httpx.get(
            f"{self.base_url}/api/states/AS/routes/multimodal",
            params={"destination_id": "AS-DST-DHM", "urgency": "Critical"},
            timeout=10.0,
        )
        self.assertEqual(mm_res.status_code, 200)
        self.assertIsNotNone(mm_res.json()["recommended"])

        # Verify dynamic 3-channel supply allocation
        as_ws = httpx.get(f"{self.base_url}/api/states/AS/workspace", timeout=10.0).json()
        ch_map = {c["channel"]: c for c in as_ws["channels"]}
        self.assertGreater(ch_map["CRITICAL"]["required"], 0)
        self.assertGreater(ch_map["REGULAR"]["required"], 0)
        self.assertGreater(ch_map["BULK"]["required"], 0)

    def test_06_reset_restores_baseline_cleanly(self):
        reset_res = httpx.post(f"{self.base_url}/api/states/AS/simulate/reset", timeout=10.0)
        self.assertEqual(reset_res.status_code, 200)
        as_ws = httpx.get(f"{self.base_url}/api/states/AS/workspace", timeout=10.0).json()
        self.assertEqual(as_ws["state"]["operational_status"], "Normal")
        self.assertTrue(all(s["affected_percentage"] == 0.0 for s in as_ws["slices"]))
        self.assertTrue(all(sg["current_status"] == "Open" for sg in as_ws["segments"]))

    def test_07_ai_shipments_upload_and_reports(self):
        as_ws = httpx.get(f"{self.base_url}/api/states/AS/workspace", timeout=10.0).json()
        rec_code = as_ws["recommendations"][0]["rec_code"]
        act = httpx.post(
            f"{self.base_url}/api/ai/recommendations/{rec_code}",
            json={"status": "Approved", "operator_note": "Verified"},
            timeout=10.0,
        )
        self.assertEqual(act.status_code, 200)
        self.assertEqual(act.json()["status"], "Approved")

        # Shipment create & advance
        shp_new = httpx.post(
            f"{self.base_url}/api/states/AS/shipments/create",
            json={
                "origin_depot_id": "AS-WH-GHY",
                "destination_id": "AS-DST-MAJ",
                "goods_category": "Medicine",
                "supply_channel": "CRITICAL",
                "quantity": 50,
            },
            timeout=10.0,
        )
        self.assertEqual(shp_new.status_code, 200)
        sid = shp_new.json()["shipment_id"]
        st_upd = httpx.post(f"{self.base_url}/api/shipments/{sid}/status", json={"status": "Dispatched"}, timeout=10.0)
        self.assertEqual(st_upd.status_code, 200)

        # GeoJSON upload
        geojson_bytes = json.dumps({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {"name": "Uploaded Relief Depot"},
                "geometry": {"type": "Point", "coordinates": [92.1, 26.2]},
            }],
        }).encode("utf-8")
        up_res = httpx.post(
            f"{self.base_url}/api/states/AS/upload",
            data={"dataset_kind": "depot"},
            files={"file": ("depots.geojson", geojson_bytes, "application/geo+json")},
            timeout=10.0,
        )
        self.assertEqual(up_res.status_code, 200)
        self.assertEqual(up_res.json()["classification"], "imported")

        # CSV & PDF reports
        csv_res = httpx.get(f"{self.base_url}/api/states/AS/reports/csv", timeout=10.0)
        self.assertEqual(csv_res.status_code, 200)
        self.assertIn("LOGISLICE SIMULATION REPORT", csv_res.text)

        pdf_res = httpx.get(f"{self.base_url}/api/states/AS/reports/pdf", timeout=10.0)
        self.assertEqual(pdf_res.status_code, 200)
        self.assertEqual(pdf_res.content[:4], b"%PDF")


if __name__ == "__main__":
    unittest.main(verbosity=2)
