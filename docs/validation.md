# Correctness validation report

**Reference execution: 10 passed, 0 failed.** The captured [validation results](../benchmarks/correctness.json) record all four observations for each case. The UI displays pass/fail only after a new run produces evidence.

| ID | Case | Expected matching documents | Expected occurrences | Parallel workers | Reference status |
|---|---|---:|---:|---:|---|
| T01 | Single keyword | 1 | 1 | 2 | Passed |
| T02 | Phrase search | 2 | 2 | 2 | Passed |
| T03 | Case-insensitive search | 1 | 3 | 2 | Passed |
| T04 | Repeated keyword, no overlap | 2 | 4 | 4 | Passed |
| T05 | No matching documents | 0 | 0 | 2 | Passed |
| T06 | Empty dataset | 0 | 0 | 2 | Passed |
| T07 | Uneven workload distribution | 3 | 4 | 4 | Passed |
| T08 | More threads than documents | 1 | 2 | 16 | Passed |
| T09 | Sequential and parallel consistency | 2 | 3 | 4 | Passed |
| T10 | Java and C result consistency | 2 | 3 | 8 | Passed |

## Procedure

Each fixture has an independently derived list of matching indexes and occurrence counts. The runner executes Java sequential, Java parallel, C sequential and C parallel independently. It compares expected matching indexes and counts, verifies that worker ranges cover each document once, and requires identical sorted results and previews. T10 includes accented UTF-8 text, escaped characters and a preview that starts within a long multibyte context. T03 and T10 guard against accidentally introducing Unicode case folding. T04 explicitly catches overlapping-match implementations.

The integration tests also exercise real search and trace processes, uploaded UTF-8 text and filenames under an ASCII host locale, a zero-result search, pagination, document reading, cancellation, dataset generation, benchmark formulas, and CSV/JSON export. On a separate 50,000-document smoke check, C and Java at 16 workers both returned 87,535 occurrences across 40,850 documents. Run the suite from the repository root with `.venv/bin/python -m unittest discover -s tests -v`.
