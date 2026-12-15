import java.util.ArrayList;
import java.util.List;

final class SearchWorker implements Runnable {
    record Match(int index, int count, int first) {}

    static final class Totals {
        int processed;
        long matches;

        synchronized void publish(int documents, long occurrences) {
            processed += documents;
            matches += occurrences;
        }
    }

    static final class Pattern {
        final byte[] bytes;
        final int[] prefix;

        Pattern(byte[] query) {
            bytes = query;
            prefix = new int[query.length];
            for (int i = 0; i < bytes.length; i++) bytes[i] = fold(bytes[i]);
            for (int i = 1, length = 0; i < bytes.length; i++) {
                while (length > 0 && bytes[i] != bytes[length]) length = prefix[length - 1];
                if (bytes[i] == bytes[length]) length++;
                prefix[i] = length;
            }
        }
    }

    static byte fold(byte value) {
        return value >= 'A' && value <= 'Z' ? (byte) (value + ('a' - 'A')) : value;
    }

    final int from, to;
    final List<Match> results = new ArrayList<>();
    private final byte[][] documents;
    private final Pattern pattern;
    private final Totals totals;
    private final long origin;
    int processed;
    long matches, start, end;
    Throwable failure;

    SearchWorker(int from, int to, byte[][] documents, Pattern pattern, Totals totals, long origin) {
        this.from = from;
        this.to = to;
        this.documents = documents;
        this.pattern = pattern;
        this.totals = totals;
        this.origin = origin;
    }

    @Override
    public void run() {
        start = System.nanoTime() - origin;
        try {
            for (int index = from; index < to; index++) {
                byte[] text = documents[index];
                int count = 0, first = -1, length = 0;
                for (int i = 0; i < text.length; i++) {
                    byte value = fold(text[i]);
                    while (length > 0 && value != pattern.bytes[length]) length = pattern.prefix[length - 1];
                    if (value == pattern.bytes[length]) length++;
                    if (length == pattern.bytes.length) {
                        if (count++ == 0) first = i + 1 - length;
                        length = 0; // resume after the entire match
                    }
                }
                if (count > 0) results.add(new Match(index, count, first));
                matches += count;
                processed++;
            }
            if (totals != null) totals.publish(processed, matches);
        } catch (Throwable error) {
            failure = error;
        } finally {
            end = System.nanoTime() - origin;
        }
    }
}
