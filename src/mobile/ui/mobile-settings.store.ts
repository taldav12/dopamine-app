import { Injectable } from '@angular/core';
import { CarTab, cleanCarTabs } from './car-library';
import { DopamineNative } from '../native';
import { GenreMoves } from './genre-tree';
import { cleanSongSort, SongSort } from './song-sort';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');

export const MOBILE_SETTINGS_FILE = '/dopamine/mobile-settings.json';
const FILE = MOBILE_SETTINGS_FILE;

interface MobileSettingsData {
    fillMissingAlbumArtists: boolean;
    fillMissingYearAndGenre: boolean;
    onlineWifiOnly: boolean;
    // Look for the lyrics of songs that have none in their files.
    findLyricsOnline: boolean;
    // Folders to take music from. Empty means all music on the phone.
    musicFolders: string[];
    // Home screen widget background, 0 (see-through) to 100 (solid).
    widgetOpacity: number;
    // A speaker and the level next to songs whose own volume was changed.
    songVolumeBadges: boolean;
    // Now playing takes its colors from the album cover.
    artColors: boolean;
    // Bars under the cover on Now playing that move with the music.
    visualizer: boolean;
    // Mono audio: the same sound in both ears, for when you wear one earbud.
    monoAudio: boolean;
    // Crossfade: the end of a song blends into the next one, for this many seconds.
    crossfade: boolean;
    crossfadeSeconds: number;
    // ... but not between songs that follow each other on an album.
    crossfadeKeepAlbums: boolean;
    // When the last backup was saved (ms since epoch), 0 for never.
    lastBackupAt: number;
    // The sleep timer's last choice: minutes, 'custom', 'song' or 'queue'; the custom length; fade out.
    sleepTimerChoice: number | 'custom' | 'song' | 'queue';
    sleepTimerCustomMinutes: number;
    sleepTimerFade: boolean;
    // Android Auto: the tabs on the car screen, in order (up to four).
    carTabs: string[];
    // Home's "Top charts" shelf: the worldwide or the Israel chart.
    trendingRegion: 'global' | 'il' | 'us';
    // ... and which chart: today's, this week's or the year's.
    trendingPeriod: 'day' | 'week' | 'year';
    // ... and for the worldwide year list, which year (0: this year).
    trendingYear: number;
    // ... and for the US year list (Billboard Year-End Hot 100), which year (0: this year).
    trendingYearUs: number;
    // ... and for Israel's year lists, which year (0: the newest) and whose songs.
    trendingYearIl: number;
    trendingSongsIl: 'he' | 'in';
    // The order of the Songs list.
    songSort: SongSort;
    // Genres put under another main genre than the tree's own.
    genreMoves: GenreMoves;
    // The year whose recap card was closed on Home (0: none).
    recapCardHidden: number;
}

const DEFAULTS: MobileSettingsData = {
    fillMissingAlbumArtists: true,
    fillMissingYearAndGenre: false,
    onlineWifiOnly: true,
    findLyricsOnline: true,
    musicFolders: [],
    widgetOpacity: 95,
    songVolumeBadges: true,
    artColors: true,
    visualizer: true,
    monoAudio: false,
    crossfade: false,
    crossfadeSeconds: 5,
    crossfadeKeepAlbums: true,
    lastBackupAt: 0,
    sleepTimerChoice: 30,
    sleepTimerCustomMinutes: 25,
    sleepTimerFade: true,
    carTabs: ['recent', 'playlists', 'albums', 'artists'],
    trendingRegion: 'global',
    trendingPeriod: 'day',
    trendingYear: 0,
    trendingYearUs: 0,
    trendingYearIl: 0,
    trendingSongsIl: 'he',
    songSort: 'title',
    genreMoves: {},
    recapCardHidden: 0,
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

    public get widgetOpacity(): number {
        return this.data.widgetOpacity ?? 95;
    }

    public set widgetOpacity(v: number) {
        this.data.widgetOpacity = Math.max(0, Math.min(100, Math.round(v)));
        this.save();
    }

    public get songVolumeBadges(): boolean {
        return this.data.songVolumeBadges ?? true;
    }

    public set songVolumeBadges(v: boolean) {
        this.data.songVolumeBadges = v;
        this.save();
    }

    public get artColors(): boolean {
        return this.data.artColors ?? true;
    }

    public set artColors(v: boolean) {
        this.data.artColors = v;
        this.save();
    }

    public get visualizer(): boolean {
        return this.data.visualizer ?? true;
    }

    public set visualizer(v: boolean) {
        this.data.visualizer = v;
        this.save();
    }

    public get monoAudio(): boolean {
        return this.data.monoAudio ?? false;
    }

    public set monoAudio(v: boolean) {
        this.data.monoAudio = v;
        this.save();
        this.applyMono();
    }

    /** The player mixes the sound down itself, also when the app is asleep. */
    public applyMono(): void {
        try {
            void DopamineNative.playerSetMono({ enabled: this.monoAudio }).catch(() => undefined);
        } catch {
            // Nothing to tell the player about (no native side).
        }
    }

    public get crossfade(): boolean {
        return this.data.crossfade ?? false;
    }

    public set crossfade(v: boolean) {
        this.data.crossfade = v;
        this.save();
        this.applyCrossfade();
    }

    /** 1 to 12. */
    public get crossfadeSeconds(): number {
        const s = Math.round(Number(this.data.crossfadeSeconds));
        return s >= 1 && s <= 12 ? s : DEFAULTS.crossfadeSeconds;
    }

    public set crossfadeSeconds(v: number) {
        this.data.crossfadeSeconds = v;
        this.save();
        this.applyCrossfade();
    }

    public get crossfadeKeepAlbums(): boolean {
        return this.data.crossfadeKeepAlbums ?? true;
    }

    public set crossfadeKeepAlbums(v: boolean) {
        this.data.crossfadeKeepAlbums = v;
        this.save();
        this.applyCrossfade();
    }

    /** The player blends the songs itself, also when the app is asleep. Sent at start too, for a restored backup. */
    public applyCrossfade(): void {
        try {
            void DopamineNative.playerSetCrossfade({
                seconds: this.crossfade ? this.crossfadeSeconds : 0,
                keepAlbums: this.crossfadeKeepAlbums,
            }).catch(() => undefined);
        } catch {
            // Nothing to tell the player about (no native side).
        }
    }

    public get trendingRegion(): 'global' | 'il' | 'us' {
        const r = this.data.trendingRegion;
        return r === 'il' || r === 'us' ? r : 'global';
    }

    public set trendingRegion(v: 'global' | 'il' | 'us') {
        this.data.trendingRegion = v;
        this.save();
    }

    public get trendingPeriod(): 'day' | 'week' | 'year' {
        const p = this.data.trendingPeriod;
        return p === 'week' || p === 'year' ? p : 'day';
    }

    public set trendingPeriod(v: 'day' | 'week' | 'year') {
        this.data.trendingPeriod = v;
        this.save();
    }

    /** 0 means this year. */
    public get trendingYear(): number {
        const y = Number(this.data.trendingYear);
        return Number.isInteger(y) && y >= 2005 && y <= new Date().getFullYear() ? y : 0;
    }

    public set trendingYear(v: number) {
        this.data.trendingYear = v;
        this.save();
    }

    /** 0 means this year. */
    public get trendingYearUs(): number {
        const y = Number(this.data.trendingYearUs);
        return Number.isInteger(y) && y >= 1960 && y <= new Date().getFullYear() ? y : 0;
    }

    public set trendingYearUs(v: number) {
        this.data.trendingYearUs = v;
        this.save();
    }

    /** 0 means the newest year there is. */
    public get trendingYearIl(): number {
        const y = Number(this.data.trendingYearIl);
        return Number.isInteger(y) && y >= 1962 && y <= new Date().getFullYear() ? y : 0;
    }

    public set trendingYearIl(v: number) {
        this.data.trendingYearIl = v;
        this.save();
    }

    public get trendingSongsIl(): 'he' | 'in' {
        return this.data.trendingSongsIl === 'in' ? 'in' : 'he';
    }

    public set trendingSongsIl(v: 'he' | 'in') {
        this.data.trendingSongsIl = v;
        this.save();
    }

    public get songSort(): SongSort {
        return cleanSongSort(this.data.songSort);
    }

    public set songSort(v: SongSort) {
        this.data.songSort = v;
        this.save();
    }

    public get genreMoves(): GenreMoves {
        const moves = this.data.genreMoves ?? {};
        return Object.fromEntries(Object.entries(moves).filter(([, main]) => typeof main === 'string'));
    }

    public set genreMoves(v: GenreMoves) {
        this.data.genreMoves = { ...v };
        this.save();
    }

    public get recapCardHidden(): number {
        return this.data.recapCardHidden ?? 0;
    }

    public set recapCardHidden(v: number) {
        this.data.recapCardHidden = v;
        this.save();
    }

    public get onlineWifiOnly(): boolean {
        return this.data.onlineWifiOnly;
    }

    public set onlineWifiOnly(v: boolean) {
        this.data.onlineWifiOnly = v;
        this.save();
    }

    public get findLyricsOnline(): boolean {
        return this.data.findLyricsOnline ?? true;
    }

    public set findLyricsOnline(v: boolean) {
        this.data.findLyricsOnline = v;
        this.save();
    }

    public get lastBackupAt(): number {
        return this.data.lastBackupAt ?? 0;
    }

    public set lastBackupAt(v: number) {
        this.data.lastBackupAt = v;
        this.save();
    }

    public get sleepTimerChoice(): number | 'custom' | 'song' | 'queue' {
        return this.data.sleepTimerChoice ?? DEFAULTS.sleepTimerChoice;
    }

    public set sleepTimerChoice(v: number | 'custom' | 'song' | 'queue') {
        this.data.sleepTimerChoice = v;
        this.save();
    }

    public get sleepTimerCustomMinutes(): number {
        return this.data.sleepTimerCustomMinutes ?? DEFAULTS.sleepTimerCustomMinutes;
    }

    public set sleepTimerCustomMinutes(v: number) {
        this.data.sleepTimerCustomMinutes = v;
        this.save();
    }

    public get sleepTimerFade(): boolean {
        return this.data.sleepTimerFade ?? true;
    }

    public set sleepTimerFade(v: boolean) {
        this.data.sleepTimerFade = v;
        this.save();
    }

    public get carTabs(): CarTab[] {
        return cleanCarTabs(this.data.carTabs);
    }

    public set carTabs(v: CarTab[]) {
        this.data.carTabs = cleanCarTabs(v);
        this.save();
    }
}
