public final class ParallelSearch {
    public static void main(String[] args) throws Exception {
        SearchEngine.run(args, true);
    }

    static void dispatch(SearchWorker[] workers) throws InterruptedException {
        Thread[] threads = new Thread[workers.length];
        int started = 0;
        try {
            for (int i = 0; i < workers.length; i++) {
                threads[i] = new Thread(workers[i], "search-" + (i + 1));
                threads[i].start();
                started++;
            }
        } finally {
            for (int i = 0; i < started; i++) threads[i].join();
        }
    }
}
