#include "search.h"
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif

typedef struct {
    uint64_t elapsed, partitioned, joined, matches;
    size_t scanned, used;
    Match *results;
    Worker workers[MAX_THREADS];
} Run;

static void fail(const char *message) {
    fputs(message, stderr);
    fputc('\n', stderr);
    exit(EXIT_FAILURE);
}

uint64_t now_ns(void) {
    struct timespec stamp;
    if (clock_gettime(CLOCK_MONOTONIC, &stamp)) fail("clock_gettime failed");
    return (uint64_t)stamp.tv_sec * UINT64_C(1000000000) + (uint64_t)stamp.tv_nsec;
}

static FILE *open_input(const char *name) {
#ifdef _WIN32
    int length = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, name, -1, NULL, 0);
    if (!length) fail("Invalid UTF-8 path");
    wchar_t *wide = malloc((size_t)length * sizeof *wide);
    if (!wide) fail("Out of memory");
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, name, -1, wide, length))
        fail("Cannot decode path");
    FILE *file = _wfopen(wide, L"rb");
    free(wide);
    return file;
#else
    return fopen(name, "rb");
#endif
}

static Document read_document(const char *name) {
    FILE *file = open_input(name);
    if (!file || fseek(file, 0, SEEK_END)) fail("Cannot open document");
    long length = ftell(file);
    if (length < 0 || fseek(file, 0, SEEK_SET)) fail("Cannot size document");
    unsigned char *bytes = malloc(length ? (size_t)length : 1);
    if (!bytes || fread(bytes, 1, (size_t)length, file) != (size_t)length) fail("Cannot read document");
    fclose(file);
    return (Document){bytes, (size_t)length};
}

static bool read_path(FILE *manifest, char **line, size_t *capacity) {
    size_t length = 0;
    int byte;
    while ((byte = fgetc(manifest)) != EOF && byte != '\n') {
        if (length + 1 >= *capacity) {
            *capacity = *capacity ? 2 * *capacity : 256;
            char *grown = realloc(*line, *capacity);
            if (!grown) fail("Out of memory");
            *line = grown;
        }
        (*line)[length++] = (char)byte;
    }
    if (!length && byte == EOF) return false;
    if (!length || (length == 1 && (*line)[0] == '\r')) fail("Empty path in manifest");
    if ((*line)[length - 1] == '\r') length--;
    (*line)[length] = '\0';
    return true;
}

static Document *load_documents(const char *path, size_t *count) {
    FILE *manifest = open_input(path);
    if (!manifest) fail("Cannot open manifest");
    Document *documents = NULL;
    char *line = NULL;
    size_t capacity = 0, line_size = 0;
    while (read_path(manifest, &line, &line_size)) {
        if (*count == capacity) {
            capacity = capacity ? 2 * capacity : 128;
            Document *resized = realloc(documents, capacity * sizeof *resized);
            if (!resized) fail("Out of memory");
            documents = resized;
        }
        documents[(*count)++] = read_document(line);
    }
    if (ferror(manifest)) fail("Cannot read manifest");
    free(line);
    fclose(manifest);
    return documents;
}

static void measure(Run *run, const Document *documents, size_t count, const Pattern *pattern,
                    size_t threads, bool parallel, bool (*dispatch)(Worker *, size_t)) {
    uint64_t origin = now_ns();
    *run = (Run){0};
    Totals totals = {0};
    if (parallel && pthread_mutex_init(&totals.mutex, NULL)) fail("Cannot initialize mutex");
    size_t base = count / threads, remainder = count % threads;
    for (size_t i = 0, from = 0; i < threads; i++) {
        size_t to = from + base + (i < remainder);
        run->workers[i] = (Worker){
            .documents = documents, .pattern = pattern, .totals = parallel ? &totals : NULL,
            .from = from, .to = to, .origin = origin,
        };
        from = to;
    }
    run->partitioned = now_ns() - origin;
    if (!dispatch(run->workers, threads)) fail("Unable to start all workers");
    run->joined = now_ns() - origin;
    for (size_t i = 0; i < threads; i++) {
        if (run->workers[i].failed) fail("Worker failed");
        run->used += run->workers[i].used;
    }
    if (run->used) {
        run->results = malloc(run->used * sizeof *run->results);
        if (!run->results) fail("Out of memory");
        for (size_t i = 0, next = 0; i < threads; i++) {
            Worker *worker = &run->workers[i];
            if (worker->used) memcpy(run->results + next, worker->results, worker->used * sizeof *run->results);
            next += worker->used;
        }
    }
    run->scanned = parallel ? totals.processed : run->workers[0].processed;
    run->matches = parallel ? totals.matches : run->workers[0].matches;
    if (parallel && pthread_mutex_destroy(&totals.mutex)) fail("Cannot destroy mutex");
    run->elapsed = now_ns() - origin;
    for (size_t i = 0; i < threads; i++) free(run->workers[i].results);
}

static void print_detail(const Run *run, const Document *documents, size_t threads, size_t query_length) {
    printf(",\"telemetry\":{\"partitioned_ns\":%" PRIu64 ",\"joined_ns\":%" PRIu64
           ",\"end_ns\":%" PRIu64 ",\"workers\":[", run->partitioned, run->joined, run->elapsed);
    for (size_t i = 0; i < threads; i++) {
        const Worker *w = &run->workers[i];
        printf("%s{\"id\":%zu,\"from\":%zu,\"to\":%zu,\"processed\":%zu,\"matches\":%" PRIu64
               ",\"start_ns\":%" PRIu64 ",\"end_ns\":%" PRIu64 ",\"state\":\"completed\"}",
               i ? "," : "", i + 1, w->from, w->to, w->processed, w->matches, w->start, w->end);
    }
    fputs("]},\"results\":[", stdout);
    for (size_t i = 0; i < run->used; i++) {
        Match match = run->results[i];
        Document text = documents[match.index];
        size_t from = match.first > 44 ? match.first - 44 : 0;
        size_t to = match.first + query_length + 80;
        if (to > text.length) to = text.length;
        while ((text.bytes[from] & 0xc0) == 0x80) from--;
        while (to < text.length && (text.bytes[to] & 0xc0) == 0x80) to++;
        printf("%s{\"index\":%zu,\"count\":%zu,\"preview\":\"", i ? "," : "", match.index, match.count);
        if (from) fputs("…", stdout);
        for (size_t j = from; j < to; j++) {
            unsigned char value = text.bytes[j];
            if (value == '"' || value == '\\') { putchar('\\'); putchar(value); }
            else if (value < 32) printf("\\u%04x", (unsigned int)value);
            else putchar(value);
        }
        if (to < text.length) fputs("…", stdout);
        fputs("\"}", stdout);
    }
    putchar(']');
}

static long number(const char *text, long minimum, long maximum) {
    char *end;
    long value = strtol(text, &end, 10);
    if (end == text || *end || value < minimum || value > maximum) fail("Invalid numeric argument");
    return value;
}

static int hex_digit(unsigned char character) {
    if (character >= '0' && character <= '9') return character - '0';
    if (character >= 'a' && character <= 'f') return character - 'a' + 10;
    if (character >= 'A' && character <= 'F') return character - 'A' + 10;
    return -1;
}

static void decode_argument(char *text) {
    size_t length = strlen(text);
    if (length % 2) fail("Invalid encoded argument");
    for (size_t i = 0; i < length; i += 2) {
        int high = hex_digit((unsigned char)text[i]);
        int low = hex_digit((unsigned char)text[i + 1]);
        if (high < 0 || low < 0 || (high == 0 && low == 0)) fail("Invalid encoded argument");
        text[i / 2] = (char)(16 * high + low);
    }
    text[length / 2] = '\0';
}

int engine_main(int argc, char **argv, bool parallel, bool (*dispatch)(Worker *, size_t)) {
    if (argc == 8 && !strcmp(argv[7], "utf8-hex")) {
        decode_argument(argv[1]);
        decode_argument(argv[2]);
    } else if (argc != 7) fail("manifest query threads repetitions warmups detail|summary [utf8-hex]");
    size_t threads = (size_t)number(argv[3], parallel ? 2 : 1, parallel ? MAX_THREADS : 1);
    long repetitions = number(argv[4], 1, 31), warmups = number(argv[5], 0, 30);
    bool detail = !strcmp(argv[6], "detail");
    if ((!detail && strcmp(argv[6], "summary")) || !*argv[2] || strlen(argv[2]) > MAX_QUERY)
        fail("Invalid engine configuration");
    size_t count = 0;
    uint64_t load_start = now_ns();
    Document *documents = load_documents(argv[1], &count);
    uint64_t load = now_ns() - load_start;
    Pattern pattern;
    prepare_pattern(&pattern, argv[2]);
    Run run;
    for (long i = 0; i < warmups; i++) {
        measure(&run, documents, count, &pattern, threads, parallel, dispatch);
        free(run.results);
    }
    printf("{\"load_ns\":%" PRIu64 ",\"samples_ns\":[", load);
    for (long i = 0; i < repetitions; i++) {
        measure(&run, documents, count, &pattern, threads, parallel, dispatch);
        printf("%s%" PRIu64, i ? "," : "", run.elapsed);
        if (i + 1 < repetitions) free(run.results);
    }
    printf("],\"scanned\":%zu,\"matches\":%" PRIu64 ",\"matched_documents\":%zu",
           run.scanned, run.matches, run.used);
    if (detail) print_detail(&run, documents, threads, pattern.length);
    puts("}");
    free(run.results);
    for (size_t i = 0; i < count; i++) free(documents[i].bytes);
    free(documents);
    return EXIT_SUCCESS;
}
