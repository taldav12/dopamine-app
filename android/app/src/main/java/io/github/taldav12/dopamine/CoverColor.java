package io.github.taldav12.dopamine;

import android.graphics.Bitmap;
import android.graphics.Color;

import java.util.HashMap;
import java.util.Map;

/**
 * The player widget's background color from the cover: the same rule as the app's mini player
 * and now playing screen (src/mobile/ui/art-colors.ts), so white text stays readable on it.
 */
final class CoverColor {
    private CoverColor() {
    }

    /** A dark color in the cover's main hue, or the fallback when the cover can't be read. */
    static int background(Bitmap cover, int fallback) {
        float[] hsl = mainColor(cover);
        if (hsl == null) return fallback;
        // Grey covers stay grey; colorful ones keep their hue, never shouting.
        float s = hsl[1] < 0.12f ? 0f : Math.min(hsl[1], 0.7f);
        float l = Math.min(0.27f, Math.max(0.18f, hsl[2] * 0.55f));
        int color = hslToColor(hsl[0], s, l);
        // White text stays at 7:1 or more.
        for (int i = 0; i < 100 && luminance(color) > 0.1; i++) {
            l = Math.max(0f, l - 0.01f);
            color = hslToColor(hsl[0], s, l);
        }
        return color;
    }

    /** The cover's main color as {hue 0–360, saturation 0–1, lightness 0–1}, favoring vivid colors. */
    private static float[] mainColor(Bitmap cover) {
        try {
            Bitmap small = Bitmap.createScaledBitmap(cover, 32, 32, true);
            int[] px = new int[32 * 32];
            small.getPixels(px, 0, 32, 0, 0, 32, 32);
            Map<Integer, double[]> buckets = new HashMap<>();
            for (int p : px) {
                if (Color.alpha(p) < 128) continue;
                int r = Color.red(p), g = Color.green(p), b = Color.blue(p);
                float[] hsl = rgbToHsl(r, g, b);
                double edge = hsl[2] < 0.08f || hsl[2] > 0.94f ? 0.05 : 1;
                double w = edge * (0.15 + hsl[1] * hsl[1] * 2);
                int key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
                double[] bucket = buckets.get(key);
                if (bucket == null) buckets.put(key, bucket = new double[4]);
                bucket[0] += w;
                bucket[1] += r * w;
                bucket[2] += g * w;
                bucket[3] += b * w;
            }
            double[] best = null;
            for (double[] bucket : buckets.values()) if (best == null || bucket[0] > best[0]) best = bucket;
            if (best == null || best[0] <= 0) return null;
            return rgbToHsl((int) (best[1] / best[0]), (int) (best[2] / best[0]), (int) (best[3] / best[0]));
        } catch (Exception e) {
            return null;
        }
    }

    private static float[] rgbToHsl(int r8, int g8, int b8) {
        float r = r8 / 255f, g = g8 / 255f, b = b8 / 255f;
        float max = Math.max(r, Math.max(g, b)), min = Math.min(r, Math.min(g, b));
        float l = (max + min) / 2f;
        float h = 0f, s = 0f;
        if (max != min) {
            float d = max - min;
            s = l > 0.5f ? d / (2f - max - min) : d / (max + min);
            if (max == r) h = (g - b) / d + (g < b ? 6f : 0f);
            else if (max == g) h = (b - r) / d + 2f;
            else h = (r - g) / d + 4f;
            h *= 60f;
        }
        return new float[] {h, s, l};
    }

    private static int hslToColor(float h, float s, float l) {
        float c = (1f - Math.abs(2f * l - 1f)) * s;
        float x = c * (1f - Math.abs((h / 60f) % 2f - 1f));
        float m = l - c / 2f;
        float r, g, b;
        if (h < 60) { r = c; g = x; b = 0; }
        else if (h < 120) { r = x; g = c; b = 0; }
        else if (h < 180) { r = 0; g = c; b = x; }
        else if (h < 240) { r = 0; g = x; b = c; }
        else if (h < 300) { r = x; g = 0; b = c; }
        else { r = c; g = 0; b = x; }
        return Color.rgb(Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255));
    }

    /** Relative luminance (0 black … 1 white), as used for contrast ratios. */
    private static double luminance(int color) {
        double[] ch = {Color.red(color) / 255.0, Color.green(color) / 255.0, Color.blue(color) / 255.0};
        for (int i = 0; i < 3; i++) ch[i] = ch[i] <= 0.03928 ? ch[i] / 12.92 : Math.pow((ch[i] + 0.055) / 1.055, 2.4);
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    }
}
