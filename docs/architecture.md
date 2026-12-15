# Application architecture and threading

## Architecture

```mermaid
flowchart LR
    User["Desktop browser: React + TypeScript"] <-->|"HTTP / JSON"| API["FastAPI · dataset library and single engine lane"]
    TXT[("Ordered UTF-8 TXT documents")] --> Manifest["Read-only manifest for this run"]
    API --> Manifest
    Manifest --> Java["Java sequential / java.lang.Thread"]
    Manifest --> C["C sequential / POSIX Pthreads"]
    API -->|"argv / start process"| Java
    API -->|"argv / start process"| C
    Java -->|"JSON stdout"| API
    C -->|"JSON stdout"| API
```

Java and C load the same ordered paths and independently scan their own byte buffers. FastAPI manages files, constructs argument arrays, starts processes and interprets engine output. It does not search document content. Jobs are serialized across languages and features so a trace or validation run cannot compete with a benchmark in the same server process. Run Uvicorn with one server worker for this invariant.

## Worker lifecycle

```mermaid
stateDiagram-v2
    [*] --> Ready: assign a range
    Ready --> Running: native thread begins
    Running --> Completed: publish totals and return
    Running --> Failed: worker or thread operation fails
    Completed --> Joined: coordinator joins
    Failed --> Joined: join started workers where possible
    Joined --> Merge: all workers succeeded
    Joined --> FailedRun: a worker failed
    Merge --> [*]
    FailedRun --> [*]
```

These are logical states, not a sample of OS scheduler states. A worker can be preempted or blocked during a measured interval. Sequential mode executes its single scan directly on the caller; no native worker is created or joined. Trace replay stretches observed timestamps and shows final per-thread counters after that worker’s measured interval. The engines do not emit continuous document-progress samples. Failed runs surface an error rather than completed results.

## Work partitioning

For `D` documents and `N` workers:

```text
base = floor(D / N)
remainder = D mod N
length[i] = base + (i < remainder ? 1 : 0)
start[i] = i × base + min(i, remainder)
range[i] = [start[i], start[i] + length[i])
```

Example: 11 documents, 4 workers, zero-based indexes:

```text
Manifest           0  1  2 | 3  4  5 | 6  7  8 | 9 10
Worker             T1        T2        T3        T4
Range              [0,3)     [3,6)     [6,9)     [9,11)
Thread-local hits  list A    list B    list C    list D
Coordinator        join every started worker → append A, B, C, D in range order
```

Ranges cover every document exactly once and differ in size by at most one. Excess workers get empty ranges. This balances **document counts**; differently sized files can still create unequal work.

## Concurrency and race prevention

- **Creation and lifetime:** Java uses `Thread.start()`/`Thread.join()`. C uses `pthread_create()`/`pthread_join()`. The C variant joins successfully created workers if a later create fails.
- **Concurrency** means independently scheduled workers make progress during overlapping intervals. **Parallelism** means workers execute simultaneously on distinct hardware execution contexts.
- **Shared memory:** Within a process, workers read document buffers and the precomputed KMP table. Neither is modified after dispatch. Hit lists, progress counters and timestamps are worker-owned until joining.
- **Genuinely shared mutation:** An aggregate document/occurrence total is updated once at the end of each parallel worker using a Java `synchronized` method or a C `pthread_mutex_t`. The scan loop never takes this lock. The coordinator reads the totals only after joining.
- **Completion and visibility:** `join` establishes the synchronization needed before reading each worker’s fields. Appending the already ordered ranges preserves deterministic order without a second sort.
- **Overhead and scaling:** Starting, scheduling and joining threads, synchronization, merging and shared memory-system pressure can offset the benefit of parallel work. Logical processors sharing a core do not behave like separate physical cores.

## API surface

| Method and path | Purpose |
|---|---|
| `GET /api/system` | CPU topology, OS and runtime versions |
| `GET /api/datasets` | List generated and imported collections |
| `POST /api/datasets` | Multipart import (`label`, repeated `files`) |
| `POST /api/search` | Start a search |
| `POST /api/telemetry` | Start a trace using the same search engine |
| `POST /api/benchmark` | Start a sequential-vs-parallel benchmark in both languages |
| `POST /api/validation` | Execute all correctness fixtures |
| `GET /api/jobs/{id}` / `DELETE /api/jobs/{id}` | Read status or cancel active work |
| `GET /api/search/{id}/results` | Page through matches |
| `GET /api/search/{id}/documents/{index}` | Open a document by manifest index |
| `GET /api/telemetry/{id}` | Fetch the completed search’s measured worker intervals |
| `GET /api/export/{id}/{format}` | Download completed benchmark as CSV or JSON |
| `GET /api/documentation/{name}` | Read project documentation |

Search/benchmark input contains a dataset ID, with no client-supplied local path. Uploads are validated and committed as independent local directories. The app passes the fixed executable and positional arguments directly, without a shell. An engine is killed on timeout (180 seconds per process) or cancellation, and the server waits for it to exit before starting another job. Cancelling during first-time dataset generation lets the local dataset commit finish, then exits before starting an engine.
