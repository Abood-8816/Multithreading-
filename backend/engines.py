import asyncio
from datetime import datetime, timezone
from functools import lru_cache
import json
import os
from pathlib import Path
import platform
import subprocess
from tempfile import TemporaryDirectory
from statistics import median

from .storage import ROOT

BUILD = ROOT / "build"
THREADS = (1, 2, 4, 8, 16)
WINDOWS = os.name == "nt"


def command_version(*command):
    try:
        return subprocess.check_output(command, stderr=subprocess.STDOUT, text=True, timeout=5).splitlines()[0]
    except (OSError, subprocess.SubprocessError, IndexError):
        return "Unavailable"


@lru_cache(maxsize=1)
def system_info():
    cc = BUILD / "c-toolchain.txt"
    runtime = {
        "java": command_version("java", "-version"),
        "compiler": cc.read_text(encoding="utf-8").strip() if cc.exists() else command_version("gcc", "--version"),
        "python": platform.python_version(),
    }
    if WINDOWS:
        import winreg
        import psutil

        model = platform.processor() or platform.machine()
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
                model = winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()
        except OSError:
            pass
        release, version, _, _ = platform.win32_ver()
        return {
            "os": "Windows", "distribution": f"Windows {release}", "kernel": version, "cpu": model,
            "logical_cpus": psutil.cpu_count(), "reported_cores": psutil.cpu_count(logical=False),
            "memory_mib": psutil.virtual_memory().total // (1024 * 1024),
            "libc": "MinGW-w64 / winpthreads", **runtime,
        }

    kernel = platform.release()
    wsl = "microsoft" in kernel.lower()
    model = platform.processor() or platform.machine()
    cores = set()
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                model = line.partition(":")[2].strip()
                break
        visible = os.sched_getaffinity(0)
        for cpu in visible:
            topology = Path(f"/sys/devices/system/cpu/cpu{cpu}/topology")
            package = (topology / "physical_package_id").read_text().strip()
            core = (topology / "core_id").read_text().strip()
            cores.add((package, core))
    except (OSError, AttributeError):
        pass
    memory_mib = None
    try:
        memory_mib = int(Path("/proc/meminfo").read_text().splitlines()[0].split()[1]) // 1024
    except (OSError, ValueError, IndexError):
        pass
    try:
        distro = platform.freedesktop_os_release()["PRETTY_NAME"]
    except (OSError, KeyError):
        distro = platform.system()
    return {
        "os": "Linux (WSL)" if wsl else platform.system(), "distribution": distro, "kernel": kernel,
        "cpu": model, "logical_cpus": len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count(),
        "reported_cores": len(cores) or None, "memory_mib": memory_mib,
        "libc": command_version("ldd", "--version"), **runtime,
    }


def write_manifest(directory, paths):
    manifest = Path(directory) / "manifest.txt"
    manifest.write_text("".join(f"{path}\n" for path in paths), encoding="utf-8", newline="\n")
    return manifest


async def execute(language, manifest, query, threads, repetitions=1, warmup=0, detail=True):
    sequential = threads == 1
    mode = "sequential" if sequential else "parallel"
    suffix = ".exe" if WINDOWS else ""
    command = (
        ["java", "-cp", str(BUILD / "java"), "SequentialSearch" if sequential else "ParallelSearch"]
        if language == "java" else [str(BUILD / f"c-{mode}{suffix}")]
    )
    # ASCII arguments preserve UTF-8 text across Windows and Java command-line encodings.
    args = [str(manifest).encode().hex(), query.encode().hex(), str(threads),
            str(repetitions), str(warmup), "detail" if detail else "summary", "utf8-hex"]
    process = None
    try:
        # Shield spawn so cancellation cannot lose the handle to an already-created process.
        spawn = asyncio.create_task(asyncio.create_subprocess_exec(
            *command, *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            env=None if WINDOWS else {**os.environ, "LC_ALL": "C.UTF-8"},
        ))
        try:
            process = await asyncio.shield(spawn)
        except asyncio.CancelledError:
            process = await spawn
            raise
        stdout, stderr = await asyncio.wait_for(process.communicate(), timeout=180)
    except (asyncio.CancelledError, TimeoutError) as error:
        if process is not None and process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
            await process.communicate()
        if isinstance(error, TimeoutError):
            raise ValueError("The engine timed out. Try a smaller dataset or fewer repetitions.") from None
        raise
    except FileNotFoundError:
        raise ValueError(r"The engine is missing. Rebuild it with scripts\build-engines.bat.") from None
    if process.returncode:
        # Leave machine-specific details in local logs, not in the API response.
        print(f"{language} engine exited {process.returncode}: {stderr.decode(errors='replace')[:800]}", flush=True)
        raise ValueError(f"The {language.upper() if language == 'c' else 'Java'} engine failed. Check the server log.")
    try:
        return json.loads(stdout)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise ValueError("The engine returned invalid JSON. Rebuild the engines and try again.") from None


async def benchmark(request, meta, paths, job):
    rows = []
    hardware = await asyncio.to_thread(system_info)
    total = 2 * (1 + len(request.threads))
    reference = None
    with TemporaryDirectory() as directory:
        manifest = await asyncio.to_thread(write_manifest, directory, paths)
        for language, warmup in (("java", 10), ("c", 3)):
            for workers in (1, *sorted(request.threads)):
                job.message = f"{'Java' if language == 'java' else 'C'} · {workers} {'worker' if workers == 1 else 'workers'} ({len(rows) + 1}/{total})"
                engine = await execute(language, manifest, request.query, workers, request.repetitions, warmup, detail=False)
                signature = (engine["scanned"], engine["matches"], engine["matched_documents"])
                if reference is None:
                    reference = signature
                if signature != reference:
                    raise ValueError("The engines disagreed on the benchmark results. Run correctness validation.")
                typical = median(engine["samples_ns"])
                if workers == 1:
                    baseline = typical
                if typical <= 0 or baseline <= 0:
                    raise ValueError("The timer did not resolve this run. Use a larger dataset.")
                speedup = baseline / typical
                rows.append({
                    "language": language, "mode": "sequential" if workers == 1 else "parallel", "threads": workers,
                    "median_ns": typical, "speedup": speedup, "efficiency": speedup / workers * 100,
                    "throughput": engine["scanned"] * 1e9 / typical, "improvement": (baseline - typical) / baseline * 100,
                    "samples_ns": engine["samples_ns"], "load_ns": engine["load_ns"], "warmups": warmup,
                })
    return {
        "query": request.query, "dataset": meta, "repetitions": request.repetitions, "rows": rows,
        "system": hardware, "scanned": reference[0], "matches": reference[1], "matched_documents": reference[2],
        "measured_at": datetime.now(timezone.utc).isoformat(),
    }
