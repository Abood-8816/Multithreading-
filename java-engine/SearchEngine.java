import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

final class SearchEngine {
    private record Run(long elapsed, long partitioned, long joined, int scanned, long matches,
                       SearchWorker[] workers, List<SearchWorker.Match> results) {}

    private static Run measure(byte[][] documents, SearchWorker.Pattern pattern, int count, boolean parallel)
            throws InterruptedException {
        long origin = System.nanoTime();
        var workers = new SearchWorker[count];
        var totals = parallel ? new SearchWorker.Totals() : null;
        int base = documents.length / count, remainder = documents.length % count;
        for (int i = 0, from = 0; i < count; i++) {
            int to = from + base + (i < remainder ? 1 : 0);
            workers[i] = new SearchWorker(from, to, documents, pattern, totals, origin);
            from = to;
        }
        long partitioned = System.nanoTime() - origin;
        if (parallel) ParallelSearch.dispatch(workers);
        else SequentialSearch.dispatch(workers);
        long joined = System.nanoTime() - origin;
        List<SearchWorker.Match> results = new ArrayList<>();
        for (SearchWorker worker : workers) {
            if (worker.failure != null) throw new IllegalStateException("Worker failed", worker.failure);
            results.addAll(worker.results);
        }
        int scanned = parallel ? totals.processed : workers[0].processed;
        long matches = parallel ? totals.matches : workers[0].matches;
        return new Run(System.nanoTime() - origin, partitioned, joined, scanned, matches, workers, results);
    }

    static void run(String[] args, boolean parallel) throws Exception {
        boolean encoded = args.length == 7 && args[6].equals("utf8-hex");
        if (args.length != 6 && !encoded)
            throw new IllegalArgumentException("manifest query threads repetitions warmups detail|summary [utf8-hex]");
        String manifest = encoded ? new String(HexFormat.of().parseHex(args[0]), StandardCharsets.UTF_8) : args[0];
        byte[] query = encoded ? HexFormat.of().parseHex(args[1]) : args[1].getBytes(StandardCharsets.UTF_8);
        int count = Integer.parseInt(args[2]), repetitions = Integer.parseInt(args[3]), warmups = Integer.parseInt(args[4]);
        boolean detail = args[5].equals("detail");
        if (query.length == 0 || query.length > 128 || (parallel ? count < 2 || count > 16 : count != 1)
                || repetitions < 1 || repetitions > 31 || warmups < 0 || warmups > 30
                || (!detail && !args[5].equals("summary"))) throw new IllegalArgumentException("Invalid engine configuration");
        long loadStart = System.nanoTime();
        List<String> paths = Files.readAllLines(Path.of(manifest), StandardCharsets.UTF_8);
        byte[][] documents = new byte[paths.size()][];
        for (int i = 0; i < documents.length; i++) documents[i] = Files.readAllBytes(Path.of(paths.get(i)));
        long load = System.nanoTime() - loadStart;
        var pattern = new SearchWorker.Pattern(query);
        for (int i = 0; i < warmups; i++) measure(documents, pattern, count, parallel);

        Run last = null;
        var json = new StringBuilder("{\"load_ns\":").append(load).append(",\"samples_ns\":[");
        for (int i = 0; i < repetitions; i++) {
            last = measure(documents, pattern, count, parallel);
            if (i > 0) json.append(',');
            json.append(last.elapsed);
        }
        json.append("],\"scanned\":").append(last.scanned).append(",\"matches\":").append(last.matches)
            .append(",\"matched_documents\":").append(last.results.size());
        if (detail) {
            json.append(",\"telemetry\":{\"partitioned_ns\":").append(last.partitioned)
                .append(",\"joined_ns\":").append(last.joined)
                .append(",\"end_ns\":").append(last.elapsed).append(",\"workers\":[");
            for (int i = 0; i < count; i++) {
                SearchWorker worker = last.workers[i];
                if (i > 0) json.append(',');
                json.append("{\"id\":").append(i + 1).append(",\"from\":").append(worker.from)
                    .append(",\"to\":").append(worker.to).append(",\"processed\":").append(worker.processed)
                    .append(",\"matches\":").append(worker.matches).append(",\"start_ns\":").append(worker.start)
                    .append(",\"end_ns\":").append(worker.end).append(",\"state\":\"completed\"}");
            }
            json.append("]},\"results\":[");
            boolean comma = false;
            for (SearchWorker.Match match : last.results) {
                if (comma) json.append(',');
                comma = true;
                json.append("{\"index\":").append(match.index()).append(",\"count\":").append(match.count())
                    .append(",\"preview\":");
                byte[] text = documents[match.index()];
                int from = Math.max(0, match.first() - 44);
                int to = Math.min(text.length, match.first() + query.length + 80);
                while ((text[from] & 0xc0) == 0x80) from--;
                while (to < text.length && (text[to] & 0xc0) == 0x80) to++;
                String snippet = (from > 0 ? "…" : "") + new String(text, from, to - from, StandardCharsets.UTF_8)
                    + (to < text.length ? "…" : "");
                appendString(json, snippet);
                json.append('}');
            }
            json.append(']');
        }
        System.out.write(json.append("}\n").toString().getBytes(StandardCharsets.UTF_8));
        System.out.flush();
    }

    private static void appendString(StringBuilder out, String value) {
        out.append('"');
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 32) out.append("\\u00").append(Character.forDigit(c >> 4, 16))
                 .append(Character.forDigit(c & 15, 16));
            else out.append(c);
        }
        out.append('"');
    }
}
