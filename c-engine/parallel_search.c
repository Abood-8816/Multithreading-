#include "search.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static bool dispatch(Worker *workers, size_t count) {
    pthread_t threads[MAX_THREADS];
    size_t started = 0;
    for (; started < count; started++) {
        int status = pthread_create(&threads[started], NULL, search_worker, &workers[started]);
        if (status) {
            fprintf(stderr, "pthread_create: %s\n", strerror(status));
            break;
        }
    }
    for (size_t i = 0; i < started; i++) {
        int status = pthread_join(threads[i], NULL);
        if (status) {
            fprintf(stderr, "pthread_join: %s\n", strerror(status));
            exit(EXIT_FAILURE); /* Do not release memory a worker may still own. */
        }
    }
    return started == count;
}

int main(int argc, char **argv) {
    return engine_main(argc, argv, true, dispatch);
}
