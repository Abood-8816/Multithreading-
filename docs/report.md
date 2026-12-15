# Search Engine: multithreading and performance analysis

## Abstract

This project compares four local text-search implementations: sequential and native-threaded Java and C. Searches use identical literal substring semantics, and parallel workers operate on contiguous ranges. On a 10,000-document reference dataset, the best observed speedups were **3.66× for Java at 16 workers** and **3.69× for C at 8 workers**. All ten correctness fixtures agreed across the four implementations.

## Implementation

The UI uses React/TypeScript and FastAPI orchestrates the native engines. Each engine independently uses Knuth–Morris–Pratt over UTF-8 bytes with ASCII-only case folding. It counts non-overlapping matches, retains the first offset for the preview and merges deterministically in manifest order. Read-only inputs and worker-local results avoid races in the hot loop. A single synchronized publication per parallel worker protects shared totals. See the [architecture, lifecycle and partitioning diagrams](architecture.md).

## Methodology

- **Input:** 10,000 generated UTF-8 TXT files (`demo-10000`, seed `42717`), query `parallel processing`. All configurations reported 17,434 occurrences in 8,170 documents.
- **Configurations:** One calling thread, then 2, 4, 8 and 16 worker threads. The controls submit both languages with the same files and query.
- **Warm-up and repeats:** Each configuration used a separate process. Each Java JVM performed 10 untimed iterations of that same configuration; C performed 3. Nine timed iterations followed, and the median was calculated from the raw nanosecond samples.
- **Timing boundaries:** `System.nanoTime()` in Java and `clock_gettime(CLOCK_MONOTONIC)` in C. The timed region begins at partition/worker setup and ends after dispatch, the scan, completion/join and merging. It includes thread creation, synchronization and result collection. Documents are loaded and the pattern is prepared before timing. Preview construction, JSON serialization, subprocess startup, transfer and rendering are excluded from search time.
- **Separate I/O measurement:** Each invocation measured its one manifest read and file load before warm-up. `load_ns` is preserved in the export; it is not an end-to-end latency or a controlled cold-cache experiment.
- **Order and isolation:** A single engine lane ran Java configurations followed by C configurations, one process at a time. This controls app-level contention. It does not control host load, thermals, cache state or fixed-order bias.

### Test environment

Reference recorded at `2026-12-14T03:50:48Z`. AMD Ryzen 7 7435HS, 8 cores reported by topology, 16 logical CPUs available, WSL guest memory 7,849 MiB; Ubuntu 26.04.1 LTS under WSL 2, kernel `6.18.58.1-microsoft-standard-WSL2`. OpenJDK 21.0.13.1 (`javac --release 17`), GCC 15.2.0 (`-O3 -pthread`, C17), glibc 2.43, Python 3.14.4. The full metadata is in the [JSON export](../benchmarks/reference-benchmark.json).

## Measurements

| Language | Workers | Median (ms) | Speedup | Efficiency | Docs/s | Improvement |
|---|---:|---:|---:|---:|---:|---:|
| Java | 1 | 19.749 | 1.000× | 100.00% | 506,348 | 0.00% |
| Java | 2 | 13.774 | 1.434× | 71.69% | 726,020 | 30.26% |
| Java | 4 | 9.212 | 2.144× | 53.59% | 1,085,485 | 53.35% |
| Java | 8 | 6.523 | 3.028× | 37.85% | 1,533,037 | 66.97% |
| Java | 16 | 5.402 | 3.656× | 22.85% | 1,851,274 | 72.65% |
| C | 1 | 22.135 | 1.000× | 100.00% | 451,767 | 0.00% |
| C | 2 | 12.036 | 1.839× | 91.95% | 830,823 | 45.62% |
| C | 4 | 6.647 | 3.330× | 83.25% | 1,504,440 | 69.97% |
| C | 8 | 5.991 | 3.695× | 46.18% | 1,669,107 | 72.93% |
| C | 16 | 6.479 | 3.416× | 21.35% | 1,543,432 | 70.73% |

[Raw CSV](../benchmarks/reference-benchmark.csv) · [Raw JSON and hardware metadata](../benchmarks/reference-benchmark.json)

![Java vs C median execution time](../benchmarks/execution-time.svg)

![Java vs C speedup](../benchmarks/speedup.svg)

![Java vs C parallel efficiency](../benchmarks/efficiency.svg)

### Example calculations

Using C with four workers and unrounded timings:

| Metric | Calculation | Result |
|---|---|---:|
| Speedup | `22,135,281 ns / 6,646,993 ns` | `3.3301×` |
| Parallel efficiency | `3.3301195 / 4 × 100%` | `83.253%` |
| Throughput | `10,000 / 0.006646993 s` | `1,504,440 documents/s` |
| Improvement | `(22,135,281 − 6,646,993) / 22,135,281 × 100%` | `69.971%` |

Efficiency is the ratio of observed speedup to ideal linear speedup. The experiment does not measure CPU utilization. Throughput here describes the timed in-memory work and excludes loading and transport.

### Comparison

C had a slower sequential baseline and a faster median at 2, 4 and 8 workers. The shortest median in this run was Java at 16 workers. C’s median rose from 5.991 ms at 8 to 6.479 ms at 16, even though each worker had fewer documents. Both languages lost parallel efficiency as worker count increased. Scheduling and joining overhead, allocation behavior, static partition imbalance, SMT resource sharing and memory bandwidth can contribute. This run did not isolate those causes.

## Amdahl’s Law

For fixed work with an **assumed** parallelizable fraction `P`, `S(N) = 1 / ((1 − P) + P/N)`. With `P = 0.90`, `S(4) = 1 / (0.10 + 0.225) ≈ 3.08×`, giving ideal-model efficiency `3.0769 / 4 ≈ 76.92%`. `S(32) ≈ 7.80×`. The limit `S(∞) = 1 / (1 − P)` equals **10×** because the serial fraction is 10%.

![Assumed Amdahl curve vs measured Java and C speedup](../benchmarks/amdahl.svg)

The theoretical line uses a chosen fraction, not an experimental estimate. At four workers Java measured 2.14× and C 3.33×; individual measurements can fall below or above this assumed curve. Runtime overhead, scheduling and hardware effects are absent from the ideal model. A fraction inferred from one point would mix those effects with genuinely serial work and need not predict another thread count.

## Correctness and limitations

All ten fixtures passed across Java sequential, Java parallel, C sequential and C parallel. See the [validation report](validation.md). Identical counts and previews verify consistency for the exercised cases; the fixture suite does not establish correctness for all conceivable input.

The benchmark covers one machine, runtime set, dataset and query. The input is synthetic. The JVM receives a fixed warm-up, so the result is a controlled warmed run rather than a claim that compilation or GC has fully stabilized. JIT, GC, memory allocators, background load, and WSL and host scheduling can move medians. The reported 16 logical processors are not 16 physical cores. Other machines, file-size distributions, queries and timing orders can favor different worker counts.

## Conclusion

Native threads reduced search computation time for every tested parallel configuration on this workload, but the returns diminished and C stopped improving beyond eight workers. The experiment demonstrates scalable work partitioning, shared-memory synchronization, joining, and the practical difference between an ideal speedup model and a measured system. Reproduce it with the [README](../README.md) and compare the resulting samples rather than expecting the same absolute times.
