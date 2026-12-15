#include "search.h"
#include <stdlib.h>
#include <string.h>

static unsigned char fold(unsigned char value) {
    return value >= 'A' && value <= 'Z' ? (unsigned char)(value + ('a' - 'A')) : value;
}

void prepare_pattern(Pattern *pattern, const char *query) {
    pattern->length = strlen(query);
    for (size_t i = 0; i < pattern->length; i++) pattern->bytes[i] = fold((unsigned char)query[i]);
    pattern->prefix[0] = 0;
    for (size_t i = 1, length = 0; i < pattern->length; i++) {
        while (length > 0 && pattern->bytes[i] != pattern->bytes[length]) length = pattern->prefix[length - 1];
        if (pattern->bytes[i] == pattern->bytes[length]) length++;
        pattern->prefix[i] = length;
    }
}

static bool append(Worker *worker, Match match) {
    if (worker->used == worker->capacity) {
        size_t capacity = worker->capacity ? 2 * worker->capacity : 10;
        Match *resized = realloc(worker->results, capacity * sizeof *resized);
        if (!resized) return false;
        worker->results = resized;
        worker->capacity = capacity;
    }
    worker->results[worker->used++] = match;
    return true;
}

void *search_worker(void *argument) {
    Worker *worker = argument;
    const Pattern *pattern = worker->pattern;
    worker->start = now_ns() - worker->origin;
    for (size_t index = worker->from; index < worker->to; index++) {
        Document text = worker->documents[index];
        size_t count = 0, first = 0, length = 0;
        for (size_t i = 0; i < text.length; i++) {
            unsigned char value = fold(text.bytes[i]);
            while (length > 0 && value != pattern->bytes[length]) length = pattern->prefix[length - 1];
            if (value == pattern->bytes[length]) length++;
            if (length == pattern->length) {
                if (count++ == 0) first = i + 1 - length;
                length = 0;
            }
        }
        if (count && !append(worker, (Match){index, count, first})) {
            worker->failed = true;
            break;
        }
        worker->matches += count;
        worker->processed++;
    }
    if (worker->totals && !worker->failed) {
        Totals *totals = worker->totals;
        if (pthread_mutex_lock(&totals->mutex)) worker->failed = true;
        else {
            totals->processed += worker->processed;
            totals->matches += worker->matches;
            if (pthread_mutex_unlock(&totals->mutex)) worker->failed = true;
        }
    }
    worker->end = now_ns() - worker->origin;
    return NULL;
}
