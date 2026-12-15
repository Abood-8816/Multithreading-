# Project proposal: Search Engine

## Problem and objective

Searching an entire collection of plain-text documents is naturally divisible: each document can be scanned in isolation. This project investigates when distributing that scan across native threads improves performance, how well it scales, and whether the implementations agree on the actual search results.

## Research questions

1. How does median search time change from the sequential baseline to 2, 4, 8 and 16 native threads?
2. How do speedup, efficiency and throughput differ between Java and C for the same workload?
3. Which costs can explain deviations from Amdahl’s ideal fixed-workload model?
4. Can different worker counts and language runtimes preserve deterministic results?

## Proposed implementation

Implement literal substring matching twice using Knuth–Morris–Pratt (KMP), once in Java and once in C. Provide distinct sequential and native-threaded entry points. Partition by contiguous document ranges, keep thread-local hit lists, synchronize shared totals once per worker, and join before merging. A FastAPI service runs the executables, and a React interface separates interactive search, benchmark results, thread timelines, correctness checks and an Amdahl calculator.

## Method and acceptance criteria

Use seeded UTF-8 datasets and an identical, ordered file manifest. Measure both implementations with monotonic clocks from partitioning through merging. Load files before the timed region, warm up the JVM, use multiple iterations and compare medians against each language’s own sequential baseline. Test the four engine configurations against hand-checked fixtures, including a zero-document collection and uneven partitions. The final deliverables include source, build instructions, raw measurements, correctness evidence, diagrams, an analysis report and viva preparation.

## Scope

The system scans local UTF-8 TXT files and uses literal, non-overlapping substring matching with ASCII case folding. Search ranking, document indexes, and network crawling are outside the scope of this experiment.
