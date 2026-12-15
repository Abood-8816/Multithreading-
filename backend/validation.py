from pathlib import Path
from tempfile import TemporaryDirectory

from .engines import execute, write_manifest

# Index/count oracles are hand-derived, not calculated with a second search algorithm.
CASES = (
    ("Single keyword", "kernel", ("The kernel schedules tasks.", "No matching term"), [(0, 1)], 2),
    ("Phrase search", "worker thread", ("One worker thread.", "worker\nthread", "worker threads"), [(0, 1), (2, 1)], 2),
    ("Case-insensitive search", "MUTEX", ("mutex Mutex MUTEX", "mutéx"), [(0, 3)], 2),
    ("Repeated keyword (no overlaps)", "aa", ("aaaaa", "AA-aa"), [(0, 2), (1, 2)], 4),
    ("No matching documents", "scheduler", ("memory and cache", "process"), [], 2),
    ("Empty dataset", "thread", (), [], 2),
    ("Uneven workload distribution", "signal", ("signal", "idle", "signal signal", "", "Signal!"), [(0, 1), (2, 2), (4, 1)], 4),
    ("More threads than documents", "queue", ("queue queue",), [(0, 2)], 16),
    ("Sequential and parallel consistency", "shared state", ("shared state", "SHARED STATE shared state", "shared  state"), [(0, 1), (1, 2)], 4),
    ("Java and C result consistency", "café", ("CAFé \"café\"\0", "CAFÉ", "é" * 36 + "CaFé\n\\ok"), [(0, 2), (2, 1)], 8),
)


def fixture(directory, texts):
    paths = []
    for i, text in enumerate(texts):
        path = Path(directory) / f"{i:02d}.txt"
        path.write_bytes(text.encode())
        paths.append(path)
    return write_manifest(directory, paths)


async def validate(job):
    cases = []
    for number, (name, query, texts, expected, workers) in enumerate(CASES, 1):
        job.message = f"Test {number}/{len(CASES)} · {name}"
        target = {"documents": len(expected), "matches": sum(count for _, count in expected)}
        actual, errors, signatures = {}, [], []
        with TemporaryDirectory() as directory:
            manifest = fixture(directory, texts)
            for language in ("java", "c"):
                for threads in (1, workers):
                    key = f"{language}_{'sequential' if threads == 1 else 'parallel'}"
                    try:
                        engine = await execute(language, manifest, query, threads)
                    except ValueError as error:
                        errors.append(f"{key}: {error}")
                        actual[key] = None
                        continue
                    actual[key] = {"documents": engine["matched_documents"], "matches": engine["matches"]}
                    signatures.append(engine["results"])
                    assigned = [index for w in engine["telemetry"]["workers"] for index in range(w["from"], w["to"])]
                    if (
                        actual[key] != target or [(r["index"], r["count"]) for r in engine["results"]] != expected
                        or assigned != list(range(len(texts))) or engine["scanned"] != len(texts)
                        or len(engine["telemetry"]["workers"]) != threads
                        or any(w["processed"] != w["to"] - w["from"] for w in engine["telemetry"]["workers"])
                    ):
                        errors.append(f"{key}: Incorrect results or worker assignments")
        if signatures and any(items != signatures[0] for items in signatures[1:]):
            errors.append("Result order, counts or previews differed between engines.")
        cases.append({
            "id": f"T{number:02d}", "name": name, "expected": target,
            "actual": actual, "threads": workers, "passed": not errors, "errors": errors,
        })
    passed = sum(case["passed"] for case in cases)
    return {"total": len(cases), "passed": passed, "failed": len(cases) - passed, "tests": cases}
