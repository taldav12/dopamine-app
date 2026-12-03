import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { DesktopBase } from '../app/common/io/desktop.base';
import { DopamineNative } from './native';

export const MOBILE_APP_DATA = '/dopamine';
// Empty on purpose: Dopamine then keeps playlists in the app's own storage, a stable place.
export const MOBILE_MUSIC_DIR = '';

@Injectable()
export class MobileDesktop implements DesktopBase {
    private accentColorChanged: Subject<void> = new Subject();
    private nativeThemeUpdated: Subject<void> = new Subject();
    private media: MediaQueryList = window.matchMedia('(prefers-color-scheme: dark)');

    public constructor() {
        this.media.addEventListener('change', () => this.nativeThemeUpdated.next());
    }

    public accentColorChanged$: Observable<void> = this.accentColorChanged.asObservable();
    public nativeThemeUpdated$: Observable<void> = this.nativeThemeUpdated.asObservable();

    // There are no file pickers here: folders come from the phone's media scan.
    public async showSelectFolderDialogAsync(): Promise<string> {
        return '';
    }

    public async showSelectFileDialogAsync(): Promise<string> {
        return '';
    }

    public async showSaveFileDialogAsync(): Promise<string> {
        return '';
    }

    public async openLinkAsync(url: string): Promise<void> {
        await DopamineNative.openUrl({ url });
    }

    public async openPathAsync(): Promise<void> {}

    public showFileInDirectory(): void {}

    public shouldUseDarkColors(): boolean {
        return this.media.matches;
    }

    public getAccentColor(): string {
        return '';
    }

    public async moveFileToTrashAsync(): Promise<void> {}

    public getMusicDirectory(): string {
        return MOBILE_MUSIC_DIR;
    }

    public getApplicationDataDirectory(): string {
        return MOBILE_APP_DATA;
    }

    public getBundledTranslationsDirectory(): string {
        return '/bundled-translations-unused';
    }

    public setWindowAlwaysOnTop(): void {}
}
