import csv
import io
import os
from pathlib import Path
from statistics import median
import tempfile
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient


class API(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = tempfile.TemporaryDirectory()
        os.environ["SEARCH_ENGINE_DATA"] = cls.data.name
        from backend.app import app
        cls.client = TestClient(app)
        cls.client.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        cls.data.cleanup()

    def run_job(self, path, payload=None):
        response = self.client.post(path, json=payload)
        self.assertEqual(response.status_code, 202, response.text)
        job = response.json()["id"]
        for _ in range(600):
            state = self.client.get(f"/api/jobs/{job}").json()
            if state["status"] not in ("queued", "running"):
                self.assertEqual(state["status"], "completed", state)
                return job, state["result"]
            time.sleep(0.025)
        self.fail(f"Job {job} did not complete")

    def test_search_upload_document_pagination_and_telemetry(self):
        self.assertEqual(self.client.get("/api/system").status_code, 200)
        bad = self.client.post("/api/datasets", files={"files": ("../outside.txt", b"text", "text/plain")})
        self.assertEqual(bad.status_code, 422)
        invalid_utf8 = self.client.post("/api/datasets", files={"files": ("invalid.txt", b"\xff", "text/plain")})
        self.assertEqual(invalid_utf8.status_code, 422)
        upload = self.client.post("/api/datasets", data={"label": "Fixture"}, files=[
            ("files", ("z.txt", b"needle Needle", "text/plain")),
            ("files", ("a.txt", b"one NEEDLE", "text/plain")),
        ])
        self.assertEqual(upload.status_code, 201, upload.text)
        dataset = upload.json()["id"]
        self.assertIn(dataset, {entry["id"] for entry in self.client.get("/api/datasets").json()})
        self.assertEqual(
            self.client.post("/api/search", json={"dataset": "../secret", "query": "x"}).status_code, 422,
        )
        self.assertEqual(
            self.client.post("/api/search", json={"dataset": dataset, "query": "   "}).status_code, 422,
        )
        request = {"dataset": dataset, "query": "needle", "language": "c", "threads": 4}
        job, report = self.run_job("/api/search", request)
        self.assertEqual((report["scanned"], report["matches"], report["matched_documents"]), (2, 3, 2))
        page = self.client.get(f"/api/search/{job}/results", params={"page": 2, "size": 1}).json()
        self.assertEqual(page["items"], [{"index": 1, "name": "z.txt", "count": 2, "preview": "needle Needle"}])
        doc = self.client.get(f"/api/search/{job}/documents/1")
        self.assertEqual(doc.json()["text"], "needle Needle")
        self.assertEqual(self.client.get(f"/api/search/{job}/documents/2").status_code, 404)
        telemetry = self.client.get(f"/api/telemetry/{job}").json()
        self.assertEqual([worker["processed"] for worker in telemetry["workers"]], [1, 1, 0, 0])
        _, sequential = self.run_job("/api/telemetry", {**request, "language": "java", "threads": 1})
        self.assertEqual(sequential["matches"], 3)
        _, no_hits = self.run_job("/api/search", {**request, "query": "zero hits"})
        self.assertEqual(no_hits["matched_documents"], 0)

    def test_benchmark_formulas_exports_and_cancel(self):
        payload = {"dataset": "demo-100", "query": "parallel processing", "threads": [2, 4], "repetitions": 3}
        job, report = self.run_job("/api/benchmark", payload)
        self.assertEqual(len(report["rows"]), 6)
        baseline = {r["language"]: r["median_ns"] for r in report["rows"] if r["threads"] == 1}
        for row in report["rows"]:
            self.assertEqual(row["median_ns"], median(row["samples_ns"]))
            typical = row["median_ns"]
            speedup = baseline[row["language"]] / typical
            self.assertAlmostEqual(row["speedup"], speedup)
            self.assertAlmostEqual(row["efficiency"], speedup * 100 / row["threads"])
            self.assertAlmostEqual(row["throughput"], 100e9 / typical)
            self.assertAlmostEqual(row["improvement"], (1 - typical / baseline[row["language"]]) * 100)
        self.assertEqual(self.client.get(f"/api/export/{job}/json").json(), report)
        exported = self.client.get(f"/api/export/{job}/csv")
        self.assertEqual(len(list(csv.DictReader(io.StringIO(exported.text)))), 6)
        queued = self.client.post("/api/benchmark", json={**payload, "repetitions": 31}).json()["id"]
        cancelled = self.client.delete(f"/api/jobs/{queued}")
        self.assertEqual(cancelled.json()["status"], "cancelled")
        self.assertEqual(self.client.get("/api/jobs/missing").status_code, 404)

    def test_validation_runs_four_engines_per_fixture(self):
        _, report = self.run_job("/api/validation")
        self.assertEqual((report["total"], report["passed"], report["failed"]), (10, 10, 0), report)
        for item in report["tests"]:
            self.assertEqual(set(item["actual"]), {"java_sequential", "java_parallel", "c_sequential", "c_parallel"})

    def test_generator_is_reproducible(self):
        from datasets.generate import generate
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            generate(100, root / "first")
            generate(100, root / "second")
            first = sorted((root / "first").glob("*.txt"))
            self.assertEqual(len(first), 100)
            self.assertEqual(
                [path.read_bytes() for path in first],
                [path.read_bytes() for path in sorted((root / "second").glob("*.txt"))],
            )

    def test_documentation_and_api_schema_are_available(self):
        for name in ("readme", "proposal", "architecture", "report", "validation", "viva"):
            document = self.client.get(f"/api/documentation/{name}")
            self.assertEqual(document.status_code, 200)
            self.assertTrue(document.text.startswith("# "))
        self.assertEqual(self.client.get("/api/documentation/missing").status_code, 404)
        schema = self.client.get("/api/openapi.json").json()
        self.assertEqual(schema["info"]["title"], "Search Engine")

    def test_utf8_names_and_queries_work_with_ascii_host_locale(self):
        with patch.dict(os.environ, {"LC_ALL": "C"}):
            uploaded = self.client.post("/api/datasets", files={"files": ("café 東京.txt", "Éclair 東京", "text/plain")})
            self.assertEqual(uploaded.status_code, 201, uploaded.text)
            for language in ("java", "c"):
                with self.subTest(language=language):
                    job, result = self.run_job("/api/search", {
                        "dataset": uploaded.json()["id"], "query": "ÉCLAIR 東京", "language": language,
                    })
                    self.assertEqual(result["matches"], 1)
                    self.assertEqual(self.client.get(f"/api/search/{job}/results").json()["items"][0]["name"], "café 東京.txt")


if __name__ == "__main__":
    unittest.main()
