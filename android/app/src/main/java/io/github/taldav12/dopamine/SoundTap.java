package io.github.taldav12.dopamine;

import android.os.SystemClock;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.ForwardingAudioSink;

import java.nio.ByteBuffer;

/**
 * Sits in front of the player's sound output and shows what passes to SoundLevels, along with
 * where in the song the speaker is. The sound itself goes on untouched.
 */
@OptIn(markerClass = UnstableApi.class)
final class SoundTap extends ForwardingAudioSink {
    private final SoundLevels levels;
    /** Offered to the output but not taken yet: it comes again, and must not count twice. */
    @Nullable
    private ByteBuffer waiting;

    SoundTap(AudioSink sink, SoundLevels levels) {
        super(sink);
        this.levels = levels;
    }

    @Override
    public void configure(@NonNull Format format, int specifiedBufferSize, @Nullable int[] outputChannels) throws ConfigurationException {
        super.configure(format, specifiedBufferSize, outputChannels);
        levels.configure(format.sampleRate, format.channelCount,
            MimeTypes.AUDIO_RAW.equals(format.sampleMimeType) ? sampleBytes(format.pcmEncoding) : 0,
            format.pcmEncoding == C.ENCODING_PCM_FLOAT);
    }

    private static int sampleBytes(int encoding) {
        switch (encoding) {
            case C.ENCODING_PCM_16BIT:
                return 2;
            case C.ENCODING_PCM_24BIT:
                return 3;
            case C.ENCODING_PCM_32BIT:
            case C.ENCODING_PCM_FLOAT:
                return 4;
            default:
                return 0;
        }
    }

    @Override
    public boolean handleBuffer(@NonNull ByteBuffer buffer, long presentationTimeUs, int encodedAccessUnitCount)
        throws InitializationException, WriteException {
        if (buffer != waiting) levels.add(buffer, presentationTimeUs, SystemClock.elapsedRealtime());
        waiting = buffer;
        boolean taken = super.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount);
        if (taken) waiting = null;
        return taken;
    }

    @Override
    public long getCurrentPositionUs(boolean sourceEnded) {
        long position = super.getCurrentPositionUs(sourceEnded);
        if (position != CURRENT_POSITION_NOT_SET) levels.heard(position, SystemClock.elapsedRealtime());
        return position;
    }

    @Override
    public void play() {
        levels.setMoving(true, SystemClock.elapsedRealtime());
        super.play();
    }

    @Override
    public void pause() {
        levels.setMoving(false, SystemClock.elapsedRealtime());
        super.pause();
    }

    @Override
    public void flush() {
        waiting = null;
        super.flush();
        levels.clear();
    }

    @Override
    public void reset() {
        waiting = null;
        super.reset();
        levels.clear();
    }
}
