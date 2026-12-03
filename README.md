# Dopamine for Android

A personal Android version of [Dopamine](https://github.com/digimezzo/dopamine), the desktop music player by Digimezzo. Like the original, it's licensed under GPL-3.0 (see `LICENSE`).

## Getting the app

Every push to `main` builds a new APK. Download **Dopamine.apk** from the [latest release](../../releases/tag/latest) and open it on your phone. To update, install the new APK over the old one: your library, playlists and play history are kept.

## What's different from the desktop app

- Runs on Android through Capacitor, with playback in a native background service (lock screen and notification controls)
- Music library comes from Android's media scan; your music files are never modified
- Home screen widgets: 2×2, and a 4×1 player that expands to 4×2 when dragged taller

## Where things live

- `src/mobile/` – Android-specific app code and the stand-ins for desktop-only modules
- `android/` – the native Android project (plugin, playback service, widgets)
- `.github/workflows/android.yml` – builds the APK
