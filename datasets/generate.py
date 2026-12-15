"""Create deterministic plain-text collections. No search code lives here."""
import argparse
from pathlib import Path
import random

SIZES = (100, 1_000, 10_000, 50_000)
SEED = 42717
TOPICS = (
    ("Thread scheduling", "A scheduler assigns runnable work to available cores and manages transitions between states."),
    ("Memory and caching", "The working set and the memory hierarchy influence the cost of reading frequently used data."),
    ("Task partitioning", "A batch of independent documents can be split into contiguous ranges before the scan begins."),
    ("Parallel processing", "Parallel processing allows several workers to scan different documents at the same time."),
    ("Data integrity", "Local collections can be combined after the coordinator has joined every worker."),
    ("Measurement protocol", "Use a monotonic clock and report the median of repeated measurements from the same workload."),
    ("Throughput analysis", "The amount of data processed per unit of time depends on both the algorithm and the workload."),
    ("Resource allocation", "A worker with no assigned documents still incurs creation, scheduling and joining overhead."),
)
SUBJECTS = ("scheduling", "memory", "partitioning", "parallel", "integrity", "measurement", "throughput", "resources")
NOTES = (
    "Record the observation and keep the inputs fixed when comparing runs.",
    "Small jobs are sensitive to startup costs and changes in the system load.",
    "Interpret each sample in the context of the dataset and runtime version.",
    "Repeat the experiment before drawing a conclusion about scaling.",
)


def generate(count: int, target: Path, seed: int = SEED) -> None:
    if count not in SIZES:
        raise ValueError(f"Dataset size must be one of {SIZES}")
    target.mkdir(parents=True, exist_ok=False)
    randomizer = random.Random(seed)
    for index in range(1, count + 1):
        topic = randomizer.randrange(len(TOPICS))
        title, introduction = TOPICS[topic]
        paragraphs = [f"{title} — lab note {index:05d}", "", introduction, ""]
        for line in range(randomizer.randint(9, 15)):
            _, body = TOPICS[randomizer.randrange(len(TOPICS))]
            paragraphs.append(f"{line + 1:02d}. {body} {randomizer.choice(NOTES)}")
        content = "\n".join(paragraphs) + "\n"
        (target / f"{index:05d}-{SUBJECTS[topic]}.txt").write_bytes(content.encode("utf-8"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, choices=SIZES, required=True)
    parser.add_argument("--output", type=Path, required=True, help="New output directory")
    parser.add_argument("--seed", type=int, default=SEED)
    args = parser.parse_args()
    generate(args.count, args.output, args.seed)
    print(f"Generated {args.count:,} UTF-8 documents with seed {args.seed} in {args.output}")
