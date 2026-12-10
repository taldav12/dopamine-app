// Playlist export and import: file formats, matching songs, and saving through the service.

jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));

import {
    buildJsonExport,
    buildM3u8Export,
    LibraryTrack,
    matchTracks,
    parsePlaylistFile,
    renameSmartPlaylistXml,
    safeFileName,
    toTransferTrack,
    uniquePlaylistName,
} from './playlist-transfer';
import { PlaylistTransferService } from './playlist-transfer.service';

function lib(path: string, title: string, artists: string[], durationMs: number, album: string = ''): LibraryTrack {
    return { path, rawTitle: title, rawArtists: artists, rawAlbumTitle: album, durationInMilliseconds: durationMs };
}

const library: LibraryTrack[] = [
    lib('/storage/emulated/0/Music/M83/Midnight City.mp3', 'Midnight City', ['M83'], 243000, 'Hurry Up'),
    lib('/storage/emulated/0/Music/Fleetwood Mac/Dreams.flac', 'Dreams', ['Fleetwood Mac'], 257000, 'Rumours'),
    lib('/storage/emulated/0/Music/Other/Dreams.mp3', 'Dreams', ['The Cranberries'], 271000),
    lib('/storage/emulated/0/Music/Beyoncé/Halo.mp3', 'Halo', ['Beyoncé'], 261000),
    lib('/storage/emulated/0/Music/Live/Dreams (live).mp3', 'Dreams', ['Fleetwood Mac'], 300000),
];

describe('playlist export formats', () => {
    it('writes and reads back a Dopamine playlist', () => {
        const tracks = library.slice(0, 2).map(toTransferTrack);
        const text = buildJsonExport('Road trip', tracks, new Date('2026-12-10T10:00:00Z'));
        const parsed = parsePlaylistFile(text, 'whatever.json');

        expect(parsed.name).toBe('Road trip');
        expect(parsed.tracks).toEqual(tracks);
        expect(parsed.smartPlaylistXml).toBeUndefined();
        expect(tracks[0]).toEqual({
            path: '/storage/emulated/0/Music/M83/Midnight City.mp3',
            title: 'Midnight City',
            artist: 'M83',
            album: 'Hurry Up',
            durationMs: 243000,
        });
    });

    it('keeps smart playlist rules instead of songs', () => {
        const xml = '<smartplaylist><name>Unplayed</name><match>all</match><rule field="playcount" operator="is">0</rule></smartplaylist>';
        const parsed = parsePlaylistFile(buildJsonExport('Unplayed', [], new Date(), xml), 'Unplayed.json');
        expect(parsed.smartPlaylistXml).toBe(xml);
        expect(parsed.tracks).toEqual([]);
    });

    it('writes extended M3U that other players and Dopamine can read', () => {
        const text = buildM3u8Export('Road trip', library.slice(0, 1).map(toTransferTrack));
        expect(text).toBe('#EXTM3U\n#PLAYLIST:Road trip\n#EXTINF:243,M83 - Midnight City\n/storage/emulated/0/Music/M83/Midnight City.mp3\n');

        const parsed = parsePlaylistFile(text, 'x.m3u8');
        expect(parsed.name).toBe('Road trip');
        expect(parsed.tracks[0]).toEqual({ path: '/storage/emulated/0/Music/M83/Midnight City.mp3', title: 'Midnight City', artist: 'M83', album: '', durationMs: 243000 });
    });

    it('reads a plain M3U from another app, named after the file', () => {
        const parsed = parsePlaylistFile('\uFEFFC:\\Music\\a.mp3\r\n\r\nfile:///C:/Music/b%20c.mp3\r\n', 'Gym.m3u');
        expect(parsed.name).toBe('Gym');
        expect(parsed.tracks.map((t) => t.path)).toEqual(['C:\\Music\\a.mp3', 'C:/Music/b c.mp3']);
    });

    it('reads a .dspl smart playlist file', () => {
        const parsed = parsePlaylistFile('<?xml version="1.0"?>\n<smartplaylist><name>Rock &amp; roll</name></smartplaylist>', 'x.dspl');
        expect(parsed.name).toBe('Rock & roll');
        expect(parsed.smartPlaylistXml).toContain('<smartplaylist>');
    });

    it('explains files that are not playlists', () => {
        expect(() => parsePlaylistFile('{"kind":"dopamine-android-backup"}', 'backup.json')).toThrow("This file isn't a Dopamine playlist.");
        expect(() => parsePlaylistFile('{oops', 'x.json')).toThrow("This file isn't a playlist.");
        expect(() => parsePlaylistFile('#EXTM3U\n', 'empty.m3u')).toThrow(/no songs/);
    });
});

describe('finding songs in the library', () => {
    it('matches by path first, then title and artist, and lists the rest as missing', () => {
        const entries = [
            { path: '/storage/emulated/0/Music/M83/Midnight City.mp3', title: '', artist: '', album: '', durationMs: 0 },
            // Different folder on the computer it came from.
            { path: 'D:\\Music\\Rumours\\02 Dreams.flac', title: 'Dreams', artist: 'Fleetwood Mac', album: 'Rumours', durationMs: 257500 },
            { path: 'D:\\Music\\halo.mp3', title: 'HALO', artist: 'Beyonce', album: '', durationMs: 261000 },
            { path: 'D:\\Music\\Queen\\Bohemian Rhapsody.mp3', title: 'Bohemian Rhapsody', artist: 'Queen', album: '', durationMs: 354000 },
        ];
        const { found, missing } = matchTracks(entries, library);

        expect(found.map((t) => t.path)).toEqual([
            '/storage/emulated/0/Music/M83/Midnight City.mp3',
            // Not the live version, which is longer, and not the other artist's song.
            '/storage/emulated/0/Music/Fleetwood Mac/Dreams.flac',
            '/storage/emulated/0/Music/Beyoncé/Halo.mp3',
        ]);
        expect(missing.map((t) => t.title)).toEqual(['Bohemian Rhapsody']);
    });

    it('accepts any one of several artists', () => {
        const { found } = matchTracks([{ path: '', title: 'Dreams', artist: 'Stevie Nicks, Fleetwood Mac', album: '', durationMs: 257000 }], library);
        expect(found[0].path).toBe('/storage/emulated/0/Music/Fleetwood Mac/Dreams.flac');
    });

    it('falls back to the file name and length for plain M3U files', () => {
        const { found, missing } = matchTracks(
            [
                { path: 'C:\\Music\\Midnight City.mp3', title: '', artist: '', album: '', durationMs: 0 },
                { path: 'C:\\Music\\Dreams.mp3', title: '', artist: '', album: '', durationMs: 271000 },
                { path: 'C:\\Music\\Dreams.mp3', title: '', artist: '', album: '', durationMs: 0 },
            ],
            library,
        );
        expect(found.map((t) => t.path)).toEqual(['/storage/emulated/0/Music/M83/Midnight City.mp3', '/storage/emulated/0/Music/Other/Dreams.mp3']);
        // Two songs called Dreams.* and no length to tell them apart.
        expect(missing).toHaveLength(1);
    });

    it('needs the length to agree when there is only a title', () => {
        const { found } = matchTracks([{ path: '', title: 'Halo', artist: '', album: '', durationMs: 120000 }], library);
        expect(found).toEqual([]);
    });
});

describe('names', () => {
    it('finds a free name', () => {
        expect(uniquePlaylistName('Road trip', ['road TRIP', 'Road trip (2)'])).toBe('Road trip (3)');
        expect(uniquePlaylistName('Gym', ['Road trip'])).toBe('Gym');
    });

    it('makes names safe for files', () => {
        expect(safeFileName('  AC/DC: best?  ')).toBe('ACDC best');
        expect(safeFileName('...')).toBe('Imported playlist');
    });

    it('renames smart playlist XML', () => {
        expect(renameSmartPlaylistXml('<smartplaylist><name>Old</name></smartplaylist>', 'R&B')).toBe('<smartplaylist><name>R&amp;B</name></smartplaylist>');
    });
});

describe('PlaylistTransferService', () => {
    let files: Map<string, string>;
    let changed: number;
    let service: PlaylistTransferService;
    const folder = '/music/Dopamine/Playlists';

    beforeEach(() => {
        files = new Map([[`${folder}/Road trip.m3u`, '/old/song.mp3\n']]);
        changed = 0;
        const ext = (p: string): string => (p.lastIndexOf('.') > p.lastIndexOf('/') ? p.substring(p.lastIndexOf('.')) : '');
        const fileAccess: any = {
            combinePath: (parts: string[]) => parts.join('/'),
            pathExists: (p: string) => p === folder || files.has(p),
            getFilesInDirectory: (d: string) => [...files.keys()].filter((p) => p.startsWith(d + '/')),
            getFileExtension: ext,
            getFileNameWithoutExtension: (p: string) => p.substring(p.lastIndexOf('/') + 1, p.length - ext(p).length),
            createFullDirectoryPathIfDoesNotExist: () => undefined,
            createFile: (p: string) => files.set(p, ''),
            writeToFile: (p: string, t: string) => files.set(p, t),
            getFileContentAsString: (p: string) => files.get(p) ?? '',
            deleteFileIfExistsAsync: async (p: string) => void files.delete(p),
            appendTextToFileAsync: async (p: string, t: string) => void files.set(p, (files.get(p) ?? '') + t + '\n'),
            replaceMultiLineTextInFileAsync: async (p: string, lines: string[]) => void files.set(p, lines.join('\n') + '\n'),
        };
        const playlistService: any = {
            notifyPlaylistsChanged: () => changed++,
            notifyPlaylistTracksChanged: () => undefined,
            getTracksAsync: async () => ({ tracks: library.slice(0, 2) }),
        };
        service = new PlaylistTransferService(playlistService, fileAccess);
    });

    function previewOf(text: string): ReturnType<PlaylistTransferService['preview']> {
        return service.preview(text, 'Road trip.json', library, folder);
    }

    const file = buildJsonExport(
        'Road trip',
        [toTransferTrack(library[0]), { path: '/x/Queen - Heroes.mp3', title: 'Heroes', artist: 'Queen', album: '', durationMs: 1 }],
        new Date(),
    );

    it('previews what was found and sees the name clash', () => {
        const preview = previewOf(file);
        expect(preview.total).toBe(2);
        expect(preview.found).toHaveLength(1);
        expect(preview.missing).toHaveLength(1);
        expect(service.isNameTaken(preview, ' road trip ')).toBe(true);
        expect(service.isNameTaken(preview, 'Gym')).toBe(false);
    });

    it('keeps both under a new name', async () => {
        const name = await service.importAsync(previewOf(file), 'Road trip', 'keepBoth', false, folder);
        expect(name).toBe('Road trip (2)');
        expect(files.get(`${folder}/Road trip (2).m3u`)).toBe(`${library[0].path}\n`);
        expect(files.get(`${folder}/Road trip.m3u`)).toBe('/old/song.mp3\n');
        expect(changed).toBe(1);
    });

    it('adds to the existing playlist, keeping missing songs when asked', async () => {
        await service.importAsync(previewOf(file), 'Road trip', 'add', true, folder);
        expect(files.get(`${folder}/Road trip.m3u`)).toBe(`/old/song.mp3\n${library[0].path}\n/x/Queen - Heroes.mp3\n`);
    });

    it('replaces the existing playlist', async () => {
        await service.importAsync(previewOf(file), 'Road trip', 'replace', false, folder);
        expect(files.get(`${folder}/Road trip.m3u`)).toBe(`${library[0].path}\n`);
    });

    it('imports a smart playlist with its new name', async () => {
        const xml = '<smartplaylist><name>Road trip</name><match>all</match></smartplaylist>';
        const name = await service.importAsync(previewOf(buildJsonExport('Road trip', [], new Date(), xml)), 'Road trip', 'add', false, folder);
        expect(name).toBe('Road trip (2)');
        expect(files.get(`${folder}/Road trip (2).dspl`)).toContain('<name>Road trip (2)</name>');
    });

    it('exports a playlist as JSON and a smart playlist as its rules', async () => {
        const plain: any = { name: 'Mix', path: `${folder}/Mix.m3u`, isSmartPlaylist: false };
        const out = await service.exportAsync(plain, 'json');
        expect(out.fileName).toBe('Mix.json');
        expect(JSON.parse(out.text).tracks).toHaveLength(2);

        files.set(`${folder}/Smart.dspl`, '<smartplaylist><name>Smart</name></smartplaylist>');
        const smart: any = { name: 'Smart', path: `${folder}/Smart.dspl`, isSmartPlaylist: true };
        const rules = await service.exportAsync(smart, 'json');
        expect(JSON.parse(rules.text).smartPlaylistXml).toContain('<name>Smart</name>');
        const frozen = await service.exportAsync(smart, 'm3u8');
        expect(frozen.fileName).toBe('Smart.m3u8');
        expect(frozen.text.split('\n').filter((l) => l.startsWith('/'))).toHaveLength(2);
    });
});
