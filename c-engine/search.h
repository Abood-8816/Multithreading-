#ifndef SEARCH_H
#define SEARCH_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <pthread.h>

enum { MAX_THREADS = 16, MAX_QUERY = 128 };

typedef struct { unsigned char *bytes; size_t length; } Document;
typedef struct { unsigned char bytes[MAX_QUERY]; size_t prefix[MAX_QUERY], length; } Pattern;
typedef struct { size_t index, count, first; } Match;
typedef struct { pthread_mutex_t mutex; size_t processed; uint64_t matches; } Totals;
typedef struct {
    const Document *documents;
    const Pattern *pattern;
    Totals *totals;
    size_t from, to, processed, used, capacity;
    Match *results;
    uint64_t origin, start, end, matches;
    bool failed;
} Worker;

uint64_t now_ns(void);
void prepare_pattern(Pattern *pattern, const char *query);
void *search_worker(void *argument);
int engine_main(int argc, char **argv, bool parallel, bool (*dispatch)(Worker *, size_t));

#endif
