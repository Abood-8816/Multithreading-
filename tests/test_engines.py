import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
C_SUFFIX = ".exe" if os.name == "nt" else ""


class Engines(unittest.TestCase):
    def test_native_search_contract(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            names = []
            for index, text in enumerate(("É café: aAaAA!", "AAA\nß", "nothing 東京", "")):
                path = root / f"{index} 東京.txt"
                path.write_bytes(text.encode())
                names.append(str(path))
            manifest = root / "file list 東京"
            manifest.write_text("\n".join(names) + "\n", encoding="utf-8")
            empty = root / "empty"
            empty.touch()
            configurations = [
                (["java", "-cp", str(ROOT / "build/java"), "SequentialSearch"], 1),
                (["java", "-cp", str(ROOT / "build/java"), "ParallelSearch"], 2),
                (["java", "-cp", str(ROOT / "build/java"), "ParallelSearch"], 8),
                ([str(ROOT / f"build/c-sequential{C_SUFFIX}")], 1),
                ([str(ROOT / f"build/c-parallel{C_SUFFIX}")], 2),
                ([str(ROOT / f"build/c-parallel{C_SUFFIX}")], 8),
            ]
            baselines = {}
            for command, workers in configurations:
                for dataset, query, expected in (
                    (manifest, "aaa", [(0, 1), (1, 1)]),
                    (manifest, "CAfé: A", [(0, 1)]),
                    (manifest, "CAFÉ", []),
                    (manifest, "東京", [(2, 1)]),
                    (empty, "aaa", []),
                ):
                    with self.subTest(command=command, workers=workers, query=query, dataset=dataset.name):
                        self.assertTrue((ROOT / f"build/c-sequential{C_SUFFIX}").exists(), "Native engines have not been built")
                        raw = subprocess.check_output(
                            [*command, str(dataset).encode().hex(), query.encode().hex(),
                             str(workers), "2", "1", "detail", "utf8-hex"],
                            timeout=15,
                        )
                        report = json.loads(raw)
                        results = report["results"]
                        self.assertEqual([(r["index"], r["count"]) for r in results], expected)
                        if query == "aaa" and dataset == manifest:
                            self.assertEqual(results[0]["preview"], "É café: aAaAA!")
                        key = (dataset, query)
                        self.assertEqual(results, baselines.setdefault(key, results))
                        self.assertEqual(report["matches"], sum(count for _, count in expected))
                        self.assertEqual(len(report["samples_ns"]), 2)
                        self.assertTrue(all(value > 0 for value in report["samples_ns"]))
                        telemetry = report["telemetry"]
                        self.assertEqual(len(telemetry["workers"]), workers)
                        self.assertEqual(
                            [i for w in telemetry["workers"] for i in range(w["from"], w["to"])],
                            list(range(report["scanned"])),
                        )
                        for worker in telemetry["workers"]:
                            self.assertEqual(worker["processed"], worker["to"] - worker["from"])
                            self.assertEqual(worker["state"], "completed")
                            self.assertLessEqual(worker["start_ns"], worker["end_ns"])
                            self.assertLessEqual(worker["end_ns"], telemetry["joined_ns"])


if __name__ == "__main__":
    unittest.main()
