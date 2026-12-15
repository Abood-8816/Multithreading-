#include "search.h"

static bool dispatch(Worker *workers, size_t count) {
    (void)count;
    search_worker(&workers[0]); /* Calling thread, no creation or synchronization. */
    return true;
}

int main(int argc, char **argv) {
    return engine_main(argc, argv, false, dispatch);
}
