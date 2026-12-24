import { DopamineNative } from '../native';

/**
 * A short tick you feel, for taps whose answer isn't always on screen:
 * - tap: play and pause
 * - toggle: a heart on or off
 * - pick / drop: a queue song lifted and let go
 * - threshold: swiped far enough that letting go will do it
 */
export type HapticKind = 'tap' | 'toggle' | 'pick' | 'drop' | 'threshold';

/** Android skips it when touch feedback is off in the phone's settings. */
export function haptic(kind: HapticKind): void {
    try {
        void DopamineNative.haptic({ kind }).catch(() => undefined);
    } catch {
        // No native side (browser preview).
    }
}
