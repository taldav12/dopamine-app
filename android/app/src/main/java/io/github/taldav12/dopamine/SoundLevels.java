package io.github.taldav12.dopamine;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * How loud the music is from low to high notes, about 30 times a second, for the moving bars on
 * Now playing. The player hands its sound over a little before it's heard, so each picture carries
 * the moment of the song it belongs to and the app shows it right then. It works only while the
 * app keeps asking, so it costs nothing with the bars off or the screen dark.
 */
final class SoundLevels {
    static final int BARS = 32;
    private static final int PER_SECOND = 30;
    /** Pictures kept: two seconds, more than the player ever runs ahead. */
    private static final int KEPT = 64;
    private static final long ASKED_FOR_MS = 2000;
    private static final double LOWEST_HZ = 45;
    private static final double HIGHEST_HZ = 14000;
    /** Quieter than this is an empty bar, louder than the top a full one (dB, full scale = 0). */
    private static final double FLOOR_DB = -58;
    private static final double TOP_DB = -12;
    /** High notes carry less energy in nearly all music; lifted by this much for each octave. */
    private static final double LIFT_DB = 1.8;

    static final class Batch {
        /** Where the song is now, on the same clock as the times; negative when that isn't known. */
        double nowMs = -1;
        boolean moving;
        /** Changes when the player jumps: older pictures are worthless then. */
        int run;
        long last;
        double[] timesMs = new double[0];
        /** BARS bytes for each time, 0 to 255. */
        byte[] levels = new byte[0];
    }

    // Numbered across both players, so moving from one to the other counts as a jump.
    private static int runs = 0;

    private static synchronized int nextRun() {
        return ++runs;
    }

    private volatile long askedAt = -ASKED_FOR_MS;
    private int rate;
    private int channels;
    private int sampleBytes;
    private boolean floats;

    private int size;
    private int hop;
    private float[] recent = new float[0];
    private int at;
    private int filled;
    private int untilNext;
    private float[] window = new float[0];
    private float[] re = new float[0];
    private float[] im = new float[0];
    private final double[] edges = new double[BARS + 1];

    private int run = nextRun();
    private long count;
    private final long[] times = new long[KEPT];
    private final byte[][] pictures = new byte[KEPT][BARS];
    private long positionUs = -1;
    private long positionAt;
    private boolean moving;

    /** The sound that follows: sampleBytes 2, 3 or 4 per sample; 0 for sound that can't be read. */
    synchronized void configure(int rate, int channels, int sampleBytes, boolean floats) {
        boolean readable = rate > 0 && channels > 0 && sampleBytes >= 2 && sampleBytes <= 4;
        this.channels = channels;
        this.sampleBytes = readable ? sampleBytes : 0;
        this.floats = floats;
        filled = 0;
        if (!readable || rate == this.rate) return;
        this.rate = rate;
        // About 45 ms of sound at any rate.
        size = 1024;
        while (size < rate / 25) size *= 2;
        hop = rate / PER_SECOND;
        recent = new float[size];
        re = new float[size];
        im = new float[size];
        window = new float[size];
        for (int i = 0; i < size; i++) window[i] = (float) (0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
        double top = Math.min(HIGHEST_HZ, rate * 0.45);
        for (int i = 0; i <= BARS; i++) edges[i] = LOWEST_HZ * Math.pow(top / LOWEST_HZ, i / (double) BARS) * size / rate;
        at = 0;
    }

    /** Sound on its way to the speaker; it's only looked at, not used up. */
    synchronized void add(ByteBuffer sound, long timeUs, long nowMs) {
        if (sampleBytes == 0 || nowMs - askedAt >= ASKED_FOR_MS) {
            filled = 0;
            return;
        }
        if (filled == 0) untilNext = size;
        ByteBuffer in = sound.duplicate().order(ByteOrder.LITTLE_ENDIAN);
        int frame = channels * sampleBytes;
        for (int i = 0; in.remaining() >= frame; i++) {
            float sum = 0;
            for (int c = 0; c < channels; c++) sum += sample(in);
            recent[at] = sum / channels;
            at = at + 1 == size ? 0 : at + 1;
            if (filled < size) filled++;
            if (--untilNext == 0) {
                untilNext = hop;
                // It shows what's heard in the middle of the piece looked at.
                picture(timeUs + (i - size / 2) * 1_000_000L / rate);
            }
        }
    }

    private float sample(ByteBuffer in) {
        if (floats) return in.getFloat();
        if (sampleBytes == 2) return in.getShort() / 32768f;
        if (sampleBytes == 4) return in.getInt() / 2147483648f;
        int low = in.getShort() & 0xffff;
        return ((in.get() << 16) | low) / 8388608f;
    }

    private void picture(long timeUs) {
        for (int i = 0; i < size; i++) {
            re[i] = recent[(at + i) % size] * window[i];
            im[i] = 0;
        }
        transform(re, im);
        int slot = (int) (count % KEPT);
        times[slot] = timeUs;
        // A full-scale tone comes out as 1: the window halves it and it's split over two mirrored halves.
        double scale = 4.0 / size;
        for (int b = 0; b < BARS; b++) {
            double from = edges[b];
            double to = edges[b + 1];
            double energy = 0;
            // Each step of the spectrum counts for the part of it that's inside the bar.
            for (int k = (int) from; k < to && k < size / 2; k++) {
                double part = Math.min(to, k + 1) - Math.max(from, k);
                double x = re[k] * scale;
                double y = im[k] * scale;
                energy += part * (x * x + y * y);
            }
            double db = 10 * Math.log10(energy + 1e-12) + LIFT_DB * b * Math.log(edges[BARS] / edges[0]) / Math.log(2) / BARS;
            double level = (db - FLOOR_DB) / (TOP_DB - FLOOR_DB);
            pictures[slot][b] = (byte) Math.round(255 * Math.max(0, Math.min(1, level)));
        }
        count++;
    }

    /** Fast Fourier transform, in place; the length is a power of two. */
    static void transform(float[] re, float[] im) {
        int n = re.length;
        for (int i = 1, j = 0; i < n; i++) {
            int bit = n >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) {
                float t = re[i];
                re[i] = re[j];
                re[j] = t;
                t = im[i];
                im[i] = im[j];
                im[j] = t;
            }
        }
        for (int len = 2; len <= n; len <<= 1) {
            double angle = -2 * Math.PI / len;
            for (int k = 0; k < len / 2; k++) {
                float c = (float) Math.cos(angle * k);
                float s = (float) Math.sin(angle * k);
                for (int a = k; a < n; a += len) {
                    int b = a + len / 2;
                    float x = re[b] * c - im[b] * s;
                    float y = re[b] * s + im[b] * c;
                    re[b] = re[a] - x;
                    im[b] = im[a] - y;
                    re[a] += x;
                    im[a] += y;
                }
            }
        }
    }

    /** The song is at this point now (its time as heard). */
    synchronized void heard(long timeUs, long nowMs) {
        positionUs = timeUs;
        positionAt = nowMs;
    }

    synchronized void setMoving(boolean moving, long nowMs) {
        if (this.moving && !moving && positionUs >= 0) {
            positionUs = nowUs(nowMs);
        }
        this.moving = moving;
        positionAt = nowMs;
    }

    private long nowUs(long nowMs) {
        // The player says where it is many times a second; if it stops doing so, don't run on for long.
        return moving ? positionUs + Math.min(500, nowMs - positionAt) * 1000 : positionUs;
    }

    /** The player jumped to another spot or song: what was on its way is never heard. */
    synchronized void clear() {
        run = nextRun();
        filled = 0;
        count = 0;
        positionUs = -1;
    }

    /** The pictures after number `after` of this run (all of them when the app last saw another run). */
    synchronized Batch read(int seenRun, long after, long nowMs) {
        askedAt = nowMs;
        Batch b = new Batch();
        b.run = run;
        b.last = count;
        b.moving = moving;
        if (positionUs >= 0) b.nowMs = nowUs(nowMs) / 1000.0;
        long first = Math.max(seenRun == run ? after : 0, count - KEPT);
        int n = (int) Math.max(0, count - first);
        b.timesMs = new double[n];
        b.levels = new byte[n * BARS];
        for (int i = 0; i < n; i++) {
            int slot = (int) ((first + i) % KEPT);
            b.timesMs[i] = times[slot] / 1000.0;
            System.arraycopy(pictures[slot], 0, b.levels, i * BARS, BARS);
        }
        return b;
    }
}
