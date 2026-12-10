package io.github.taldav12.dopamine;

import android.content.Context;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor.AudioFormat;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;

/**
 * Mono audio: mixes the left and right channel into one and plays it in both ears, so nothing is
 * lost when you wear a single earbud. It sits in the player's audio chain all the time and only
 * mixes while switched on, so turning it on or off needs no restart of the song.
 */
@OptIn(markerClass = UnstableApi.class)
final class MonoAudioProcessor extends BaseAudioProcessor {
    private static final String PREFS = "dopamine_audio";
    private static final String KEY = "mono";

    private static volatile boolean enabled;

    /** Turns mono on or off, and remembers it for when the player starts without the app. */
    static void set(Context context, boolean on) {
        enabled = on;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY, on).apply();
    }

    /** Reads the saved choice (when the music service starts). */
    static void load(Context context) {
        enabled = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, false);
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat inputAudioFormat) {
        // Only stereo is mixed down. Anything else (mono files, surround) plays as it is.
        boolean pcm = inputAudioFormat.encoding == C.ENCODING_PCM_16BIT || inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT;
        return inputAudioFormat.channelCount == 2 && pcm ? inputAudioFormat : AudioFormat.NOT_SET;
    }

    @Override
    public void queueInput(ByteBuffer input) {
        int size = input.remaining();
        if (size == 0) return;
        ByteBuffer out = replaceOutputBuffer(size);
        if (!enabled) {
            out.put(input);
        } else if (inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT) {
            while (input.remaining() >= 8) {
                float mixed = (input.getFloat() + input.getFloat()) * 0.5f;
                out.putFloat(mixed);
                out.putFloat(mixed);
            }
        } else {
            while (input.remaining() >= 4) {
                short mixed = (short) ((input.getShort() + input.getShort()) >> 1);
                out.putShort(mixed);
                out.putShort(mixed);
            }
        }
        if (input.hasRemaining()) out.put(input);
        out.flip();
    }
}
