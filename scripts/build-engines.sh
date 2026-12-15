#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
mkdir -p build/java
javac --release 17 -encoding UTF-8 -d build/java java-engine/*.java
gcc -dumpfullversion -dumpversion | sed 's/^/GCC /' > build/c-toolchain.txt
for mode in sequential parallel; do
  gcc -std=c17 -D_POSIX_C_SOURCE=200809L -O3 -Wall -Wextra -Wpedantic -Werror -pthread \
    "c-engine/${mode}_search.c" c-engine/search_worker.c c-engine/search_engine.c -o "build/c-${mode}"
done
