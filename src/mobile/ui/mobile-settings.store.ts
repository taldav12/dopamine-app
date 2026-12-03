import { Injectable } from '@angular/core';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');

export const MOBILE_SETTINGS_FILE = '/dopamine/mobile-settings.json';
const FILE = MOBILE_SETTINGS_FILE;

interface MobileSettingsData {
    fillMissingAlbumArtists: boolean;
    fillMissingYearAndGenre: boolean;
    onlineWifiOnly: boolean;
    // Folders to take music from. Empty means all music on the phone.
    musicFolders: string[];
}

const DEFAULTS: MobileSettingsData = {
    fillMissingAlbumArtists: true,
    fillMissingYearAndGenre: false,
    onlineWifiOnly: true,
    musicFolders: [],
};

/** Settings that only exist in the Android version. */
@Injectable({ providedIn: 'root' })
export class MobileSettingsStore {
    private data: MobileSettingsData = { ...DEFAULTS };

    public constructor() {
        try {
            if (vfs.exists(FILE)) this.data = { ...DEFAULTS, ...JSON.parse(vfs.readFile(FILE, 'utf-8')) };
        } catch {
            this.data = { ...DEFAULTS };
        }
    }

    private save(): void {
        vfs.writeFile(FILE, JSON.stringify(this.data));
    }

    public get fillMissingAlbumArtists(): boolean {
        return this.data.fillMissingAlbumArtists;
    }

    public set fillMissingAlbumArtists(v: boolean) {
        this.data.fillMissingAlbumArtists = v;
        this.save();
    }

    public get fillMissingYearAndGenre(): boolean {
        return this.data.fillMissingYearAndGenre;
    }

    public set fillMissingYearAndGenre(v: boolean) {
        this.data.fillMissingYearAndGenre = v;
        this.save();
    }

    public get musicFolders(): string[] {
        return [...(this.data.musicFolders ?? [])];
    }

    public set musicFolders(v: string[]) {
        this.data.musicFolders = [...v];
        this.save();
    }

    public get onlineWifiOnly(): boolean {
        return this.data.onlineWifiOnly;
    }

    public set onlineWifiOnly(v: boolean) {
        this.data.onlineWifiOnly = v;
        this.save();
    }
}
