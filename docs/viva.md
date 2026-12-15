# Expected viva questions and answers

**Why is this task suitable for parallelism?** Documents are independent. A worker can scan its range without reading or writing another worker’s hit list. Merging is required only after the scans complete.

**How do the C and Java programs create threads?** Java calls `Thread.start()` on a `Runnable` worker and then calls `Thread.join()` on each started thread. C uses `pthread_create()` with a worker function and joins each started thread with `pthread_join()`. The sequential programs invoke the same worker kernel directly on the caller.

**Why is calling Java `run()` insufficient for concurrency?** Calling `run()` directly executes the method on the current thread. `start()` causes the Java runtime to schedule a new platform thread for that `Runnable`.

**What would happen without synchronization?** Simultaneous read-modify-write operations on the shared totals could lose increments. The Java monitor and POSIX mutex make each publication mutually exclusive. Worker-local writes do not need a shared lock.

**Why is joining required if there is already a mutex?** The mutex protects the brief aggregate update. It does not wait for every worker or make an arbitrary partially built hit list safe to read. Joining gives the coordinator completion and memory visibility.

**Can two overlapping bars prove both workers ran simultaneously?** No. Bars show elapsed lifetimes inside the worker function, including possible preemption or waits. They demonstrate overlapping intervals, while hardware performance counters or scheduler tracing would be needed to prove simultaneous CPU execution.

**What is the time complexity?** A KMP prefix table takes `O(m)` for a query of `m` bytes. KMP scanning visits `B` input bytes with `O(B)` total work before result storage. Contiguous static partitioning bounds imbalance in document counts, but a few very large files can still dominate elapsed time.

**Does `aa` occur four times in `aaaaa`?** Overlapping semantics would give four, but the engine counts two. It resets the matched prefix after a complete match. This is identical in both languages.

**Why use a monotonic clock and medians?** A monotonic elapsed clock is unaffected by wall-clock changes. A median is less sensitive to occasional scheduling spikes than a mean. Warm-up reduces the influence of JVM compilation and startup on timed trials.

**How do you calculate speedup and efficiency?** Divide the same language’s sequential median by its parallel median to get speedup. Divide speedup by the number of workers and multiply by 100 for efficiency. Efficiency says how closely scaling approaches ideal linear speedup; it is not CPU utilization.

**Why does Java’s measured baseline differ from C’s?** Timed work is defined comparably, but allocation, runtime optimization, machine code, and overhead differ. Comparing each language against its own baseline separates scaling from baseline performance.

**What is the theoretical maximum when the serial fraction is 10%?** The limit as `N → ∞` is `1 / 0.10 = 10×`. At four workers and `P = 0.90`, the formula is `1 / (0.10 + 0.90/4) ≈ 3.08×`. At 32 workers it is approximately `7.80×`, still below the limit.

**Why can 16 threads be slower than 8?** Additional creation, scheduling and joining overhead, concurrent access to the memory hierarchy, SMT resource sharing and uneven work can exceed the gain from smaller partitions. The C reference run shows this; it does not prove which individual cost dominated.

**What part would you change for a production-scale engine?** A persistent index would avoid rescanning each file, and a reusable thread pool could eliminate creation overhead. This project intentionally measures native thread creation and joining for each scan.
