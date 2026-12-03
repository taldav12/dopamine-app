import { Injectable } from '@angular/core';

// The browser Media Session API. It isn't available in every environment (Android's WebView
// lacks it; there the native playback service provides lock screen controls), so every call
// checks for it first.
@Injectable({ providedIn: 'root' })
export class MediaSessionProxy {
    private get session(): MediaSession | undefined {
        return typeof window !== 'undefined' ? window.navigator?.mediaSession : undefined;
    }

    public setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler): void {
        this.session?.setActionHandler(action, handler);
    }

    public clearActionHandler(action: MediaSessionAction): void {
        this.session?.setActionHandler(action, () => undefined);
    }

    public setMetadata(title: string, artist: string, album: string, artwork: string): void {
        if (!this.session || typeof MediaMetadata === 'undefined') {
            return;
        }

        this.session.metadata = new MediaMetadata({
            title: title,
            artist: artist,
            album: album,
            artwork: [
                {
                    src: artwork,
                },
            ],
        });
    }

    public clearMetadata(): void {
        if (this.session) {
            this.session.metadata = null;
        }
    }

    public setPlaybackState(state: MediaSessionPlaybackState): void {
        if (this.session) {
            this.session.playbackState = state;
        }
    }

    public setPositionState(state?: MediaPositionState): void {
        if (this.session && typeof this.session.setPositionState === 'function') {
            this.session.setPositionState(state);
        }
    }
}
