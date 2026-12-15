public final class SequentialSearch {
    public static void main(String[] args) throws Exception {
        SearchEngine.run(args, false);
    }

    static void dispatch(SearchWorker[] workers) {
        workers[0].run(); // execute on the calling thread
    }
}
