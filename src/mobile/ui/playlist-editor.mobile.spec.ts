import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { SmartPlaylistParser } from '../../app/services/playlist/smart-playlist-parser';
import { PlaylistEditorService } from './playlist-editor.service';
import { newDraft } from './smart-rules';

jest.mock('@angular/core', () => ({ Injectable: () => () => undefined }));

const folder = '/Music/Dopamine/Playlists';

describe('playlist editor', () => {
    let files: Map<string, string>;
    let editor: PlaylistEditorService;
    const base = (p: string): string => p.split('/').pop()!;
    const noExtension = (p: string): string => p.replace(/\.[^./]+$/, '');
    const model = (name: string, extension: string, picture: string = ''): PlaylistModel =>
        new PlaylistModel(name, '', `${folder}/${name}${extension}`, picture, extension === '.dspl');

    beforeEach(() => {
        files = new Map([
            [`${folder}/Rock.m3u`, 'a.mp3\n'],
            [`${folder}/Rock 2.m3u`, 'b.mp3\n'],
            [`${folder}/Fresh.dspl`, ''],
        ]);
        const fileAccess = {
            pathExists: () => true,
            createFullDirectoryPathIfDoesNotExist: () => undefined,
            combinePath: (parts: string[]) => parts.join('/'),
            createFile: (p: string) => files.set(p, ''),
            writeToFile: (p: string, text: string) => files.set(p, text),
            getFileContentAsString: (p: string) => files.get(p)!,
            getFilesInDirectory: () => [...files.keys()],
            getFileExtension: (p: string) => p.match(/\.[^./]+$/)?.[0] ?? '',
            getFileNameWithoutExtension: (p: string) => noExtension(base(p)),
            getPathWithoutExtension: noExtension,
            changeFileName: (p: string, name: string) => `${folder}/${name}${p.match(/\.[^./]+$/)![0]}`,
            renameFileOrDirectory: (from: string, to: string) => {
                files.set(to, files.get(from)!);
                files.delete(from);
            },
        };
        const service = { playlistsParentFolderPath: folder, notifyPlaylistsChanged: () => undefined, notifyPlaylistTracksChanged: () => undefined };
        editor = new PlaylistEditorService(service as never, fileAccess as never, new SmartPlaylistParser(fileAccess as never));
    });

    it('makes a playlist, without what a file name cannot have', () => {
        expect(editor.create(' AC/DC: best ')).toBe(`${folder}/ACDC best.m3u`);
        expect(files.get(`${folder}/ACDC best.m3u`)).toBe('');
        expect(editor.isNameUsable(' ?/ ')).toBe(false);
        expect(editor.isNameUsable('שנות ה2000🍾')).toBe(true);
    });

    it('knows a name that is in use, by a smart playlist too, but not by itself', () => {
        expect(editor.isNameTaken('rock ')).toBe(true);
        expect(editor.isNameTaken('fresh')).toBe(true);
        expect(editor.isNameTaken('ROCK', model('Rock', '.m3u'))).toBe(false);
        expect(editor.isNameTaken('Jazz')).toBe(false);
    });

    it('renames a playlist with its songs and its picture', () => {
        files.set(`${folder}/Rock-1-.jpg`, 'picture');
        expect(editor.rename(model('Rock', '.m3u', `${folder}/Rock-1-.jpg`), 'Hard rock')).toBe(`${folder}/Hard rock.m3u`);
        expect(files.get(`${folder}/Hard rock.m3u`)).toBe('a.mp3\n');
        expect(files.get(`${folder}/Hard rock-1-.jpg`)).toBe('picture');
        expect(files.has(`${folder}/Rock.m3u`)).toBe(false);
        expect(files.has(`${folder}/Rock 2.m3u`)).toBe(true);
    });

    it('changes a smart playlist in place, or under a new name', () => {
        const draft = { ...newDraft(), rules: [{ field: 'genre', operator: 'is', value: 'Pop' }] };
        const playlist = model('Fresh', '.dspl');
        expect(editor.saveSmart('Fresh', draft, playlist)).toBe(playlist.path);
        expect(editor.readSmart(playlist)).toEqual(draft);
        expect(editor.saveSmart('Pop', draft, playlist)).toBe(`${folder}/Pop.dspl`);
        expect(files.has(playlist.path)).toBe(false);
        expect(editor.readSmart(model('Pop', '.dspl'))).toEqual(draft);
    });
});
