"""Capture real results from the local Search Engine API for the academic report."""
import argparse
from html import escape
import json
import math
from pathlib import Path
from time import monotonic, sleep

import httpx2

ROOT = Path(__file__).resolve().parents[1]


def run(client, endpoint, payload=None):
    response = client.post(f"/api/{endpoint}", json=payload)
    response.raise_for_status()
    job = response.json()["id"]
    deadline = monotonic() + 1800
    last = None
    while monotonic() < deadline:
        response = client.get(f"/api/jobs/{job}")
        response.raise_for_status()
        state = response.json()
        if state["status"] == "completed":
            return job, state["result"]
        if state["status"] in ("failed", "cancelled"):
            raise RuntimeError(state["message"])
        if state["message"] != last:
            last = state["message"]
            print(last, flush=True)
        sleep(0.25)
    client.delete(f"/api/jobs/{job}").raise_for_status()
    raise TimeoutError(f"{endpoint} did not complete")


def graph(path, title, unit, groups, subtitle):
    width, height = 820, 314
    maximum = max(point[1] for _, _, series in groups for point in series)
    tick = 10 ** math.floor(math.log10(maximum / 4))
    tick *= next(factor for factor in (1, 2, 2.5, 5, 10) if factor * tick >= maximum / 4)
    ymax = tick * 4
    threads = sorted({point[0] for _, _, series in groups for point in series})
    x = {n: 88 + i * 670 / max(1, len(threads) - 1) for i, n in enumerate(threads)}
    y = lambda value: 235 - 155 * value / ymax
    lines = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" role="img" aria-label="{escape(title)}">',
             '<rect width="100%" height="100%" rx="14" fill="#f3f2ee"/>',
             f'<g font-family="Arial, sans-serif" fill="#171717"><text x="36" y="34" font-size="21" font-weight="bold">{escape(title)}</text>',
             f'<text x="36" y="56" font-size="13" fill="#595959">{escape(subtitle)}</text>']
    for i in range(5):
        point = tick * i
        lines.extend([f'<line x1="88" x2="758" y1="{y(point):.2f}" y2="{y(point):.2f}" stroke="#dddbd3"/>',
                      f'<text x="76" y="{y(point) + 4:.2f}" font-size="12" text-anchor="end">{point:g}{unit}</text>'])
    for n in threads:
        lines.append(f'<text x="{x[n]:.2f}" y="259" font-size="12" text-anchor="middle">{n}</text>')
    lines.append('<text x="422" y="280" font-size="12" text-anchor="middle">Worker count</text>')
    for i, (label, color, series) in enumerate(groups):
        polyline = " ".join(f"{x[n]:.2f},{y(value):.2f}" for n, value in series)
        lines.append(f'<polyline points="{polyline}" fill="none" stroke="{color}" stroke-width="3"/>')
        for n, value in series:
            lines.append(f'<circle cx="{x[n]:.2f}" cy="{y(value):.2f}" r="4" fill="{color}"><title>{label} · {n}: {value:.3f}{unit}</title></circle>')
        legend = 58 + i * 170
        lines.append(f'<circle cx="{legend}" cy="293" r="4" fill="{color}"/><text x="{legend + 12}" y="297" font-size="12">{label}</text>')
    path.write_text("\n".join([*lines, "</g></svg>"]) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8765")
    parser.add_argument("--dataset", default="demo-10000")
    parser.add_argument("--repetitions", default=9, type=int)
    parser.add_argument("--output", type=Path, default=ROOT / "benchmarks")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with httpx2.Client(base_url=args.url, timeout=15) as client:
        job, report = run(client, "benchmark", {
            "query": "parallel processing", "dataset": args.dataset, "threads": [2, 4, 8, 16],
            "repetitions": args.repetitions,
        })
        for format in ("json", "csv"):
            data = client.get(f"/api/export/{job}/{format}")
            data.raise_for_status()
            (args.output / f"reference-benchmark.{format}").write_bytes(data.content + (b"\n" if format == "json" else b""))
        _, correctness = run(client, "validation")
        (args.output / "correctness.json").write_text(json.dumps(correctness, indent=2) + "\n", encoding="utf-8")
    colors = (("Java", "#282725"), ("C", "#c08a18"))
    description = f'{report["scanned"]:,} documents · {report["repetitions"]} samples per configuration'
    metrics = (
        ("execution-time", "Execution time", " ms", "median_ns", 1e6),
        ("speedup", "Speedup", "×", "speedup", 1),
        ("efficiency", "Parallel efficiency", "%", "efficiency", 1),
        ("amdahl", "Amdahl’s Law and measured speedup", "×", "speedup", 1),
    )
    for filename, title, unit, key, divisor in metrics:
        groups = [(language, color, [(row["threads"], row[key] / divisor) for row in report["rows"]
                                    if row["language"] == language.lower()]) for language, color in colors]
        if filename == "amdahl":
            groups.insert(0, ("Theory (assumed P = 90%)", "#737373", [(n, 1 / (0.1 + 0.9 / n)) for n in (1, 2, 4, 8, 16, 32)]))
        graph(args.output / f"{filename}.svg", title, unit, groups, description)
    print(f"Captured {len(report['rows'])} configurations and {correctness['passed']}/{correctness['total']} passed tests.")


if __name__ == "__main__":
    main()
