# Search Engine

Search local TXT documents, compare Java and C using measured timings, and see how native workers share a search. The interface has six pages: Search, Performance, Thread Visualizer, Correctness, Amdahl’s Law, and About.

## Run natively on Windows CMD

Prerequisites: Windows Python 3.11+ from python.org, Java JDK 17+, MinGW-w64 GCC with winpthreads (for example `C:\msys64\mingw64\bin`), and Node.js 20.19+ or 22.12+ with npm. These programs run directly on Windows; Bash and WSL are not needed.

Open CMD in this project directory and run:

```bat
scripts\run.bat
```

The launcher automatically creates `.venv`, installs dependencies, compiles the Java and C engines, builds the frontend, and starts the application at **http://127.0.0.1:8765**. Later launches reuse completed setup and rebuild changed sources. Press Ctrl+C to stop. `scripts\setup.bat` prepares the project without starting it; `scripts\build-engines.bat` rebuilds only the engines. The C executables statically link their runtime, including winpthreads.

If the default port is occupied, the launcher uses the next free port through 8775 and prints its URL. An explicitly configured `SEARCH_ENGINE_PORT` must be free.

Set `JAVA_HOME` or add tool executables to PATH if installed elsewhere. The launcher also detects JDKs under Program Files and Python under the current user's Programs directory. `SEARCH_ENGINE_PYTHON` selects a Windows Python executable, `SEARCH_ENGINE_VENV` selects the virtual environment, and `SEARCH_ENGINE_PORT` changes the port.

Verify the existing native engine and API tests with:

```bat
.venv\Scripts\python.exe -m unittest discover -s tests -v
```

## Existing Linux setup

On Windows, install an Ubuntu WSL distribution if you do not already have one (`wsl --install -d Ubuntu` from PowerShell), then run the following **inside Ubuntu**. A checkout under the Linux home directory is faster than one under `/mnt/c`, especially when generating large collections.

Prerequisites: Python 3.11+, Java JDK 17+, GCC with POSIX Pthreads, and Node.js 20.19+ or 22.12+ with npm. On Ubuntu, `sudo apt install build-essential openjdk-21-jdk-headless python3 python3-venv` provides the native toolchain on supported releases. Install a supported [Node.js](https://nodejs.org/) version inside Linux/WSL.

From this directory:

```bash
bash scripts/setup.sh
bash scripts/run.sh
```

Open **http://127.0.0.1:8765** in your desktop browser. The server binds to loopback. `SEARCH_ENGINE_PORT` changes the port; `SEARCH_ENGINE_VENV` selects a Python virtual environment. For a split Windows/WSL setup, build the frontend with `npm ci` and `npm run build` in `frontend/` using Windows Node, and run the Python service and `scripts/build-engines.sh` inside WSL.

Manual Linux setup is equivalent:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
bash scripts/build-engines.sh
npm --prefix frontend ci
npm --prefix frontend run build
bash scripts/run.sh
```

### A short demonstration

1. On **Search**, try `parallel processing`, then open a hit. The query is highlighted in both the preview and the opened document. Change the language or run sequentially in **Search Settings**, or import your own UTF-8 TXT files there.
2. On **Performance**, select 10,000 documents and 2, 4, 8 and 16 threads. Run the benchmark, select a row to inspect its metrics, switch chart views, and export CSV or JSON.
3. On **Thread Visualizer**, run a trace with one worker and again with four. Replay the trace and compare the intervals and assigned document counts.
4. On **Correctness**, run all ten fixtures. Each executes all four engine configurations.
5. On **Amdahl’s Law**, set an assumed 90% parallel fraction and four workers: the theoretical speedup is **3.08×**, with an asymptotic maximum of **10×**. A benchmark run in the same tab adds its measured curve.

### Datasets and matching

- The app generates 100, 1,000, 10,000, or 50,000 UTF-8 TXT documents on first use, with seed `42717`. Both engines read the same ordered manifest. Collections use the same deterministic generator; the smaller collections are prefixes of the largest.
- The standalone generator writes a new directory: `python3 datasets/generate.py --count 10000 --output datasets/local-10000`. Import it with the TXT picker for small groups or choose the corresponding generated collection in the app.
- Custom collections accept up to 1,000 TXT files, 2 MiB per file and 64 MiB combined. Import creates a local copy. The app rejects path components, duplicate names, and non-UTF-8 files. Set `SEARCH_ENGINE_DATA="$HOME/.cache/search-engine"` before running to keep generated and imported data in the Linux filesystem rather than on `/mnt/c`.
- Queries are literal substrings (words or phrases), up to 128 UTF-8 bytes. Only ASCII `A–Z` are folded to lowercase. Spaces and line breaks are literal, word boundaries are not required, and **matches do not overlap**: `aaaaa` contains two matches for `aa`. Results follow UTF-8 filename order, and the preview includes the first hit with bounded surrounding context.

### Verify and reproduce

```bash
.venv/bin/python -m unittest discover -s tests -v
```

With the app running, run browser tests and capture new evidence:

```bash
cd frontend
npx playwright install chromium
SEARCH_TEST_URL=http://127.0.0.1:8765 npm test
cd ..
.venv/bin/python scripts/collect-evidence.py --output benchmarks/reproduction
```

On Windows, run the browser suite from PowerShell with `$env:SEARCH_TEST_URL='http://127.0.0.1:8765'` and optionally `$env:SEARCH_TEST_CHANNEL='msedge'`, then `npm.cmd test` from `frontend/`. The default suite tests both target desktop resolutions and a 390 px mobile viewport. For UI development, `npm run dev` proxies `/api` to port 8765. Set `SEARCH_API_ORIGIN` for a different backend address.

## Project files

- [`frontend/`](frontend/) — React, TypeScript, Tailwind CSS, Recharts and Lucide.
- [`backend/`](backend/) — FastAPI, dataset management, job scheduling, and JSON/CSV export. API explorer: `/api/docs`.
- [`java-engine/`](java-engine/) and [`c-engine/`](c-engine/) — four runnable entry points with shared matching code within each language.
- [`datasets/`](datasets/), [`scripts/`](scripts/) and [`tests/`](tests/) — generator, build/run/evidence tools and automated checks.
- [`benchmarks/`](benchmarks/) — captured raw measurements, validation results and plots. The live UI uses the current run.
- [`docs/proposal.md`](docs/proposal.md), [`docs/architecture.md`](docs/architecture.md), [`docs/report.md`](docs/report.md), [`docs/validation.md`](docs/validation.md), [`docs/viva.md`](docs/viva.md) — university deliverables.
- [`docs/Search-Engine-Documentation.pdf`](docs/Search-Engine-Documentation.pdf) — printable guide, academic report, diagrams and viva preparation.
- [`docs/Search-Engine-Report.pdf`](docs/Search-Engine-Report.pdf) — standalone academic report.

Jobs are retained in memory (up to 12 recent runs) until the server restarts. Export results to keep them. Dataset files remain in the local data directory.

Interactive search reports one native scan. The benchmark runs warm-up iterations and reports medians, so timings can differ from the Search page even with the same configuration.
