import { Injectable } from '@angular/core';
import { FileFormats } from '../../app/common/application/file-formats';
import { FileAccessBase } from '../../app/common/io/file-access.base';
import { PlaylistModel } from '../../app/services/playlist/playlist-model';
import { PlaylistServiceBase } from '../../app/services/playlist/playlist.service.base';
import { safeFileName } from '../../app/services/playlist/playlist-transfer';
import { SmartPlaylistParser } from '../../app/services/playlist/smart-playlist-parser';
import { draftFrom, SmartPlaylistDraft, smartPlaylistXml } from './smart-rules';

/** Makes, renames and changes playlists. A playlist's name is its file's name. */
@Injectable({ providedIn: 'root' })
export class PlaylistEditorService {
    public constructor(
        private playlistService: PlaylistServiceBase,
        private fileAccess: FileAccessBase,
        private parser: SmartPlaylistParser,
    ) {}

    /** Whether anything is left of the name once what a file name can't have is taken out. */
    public isNameUsable(name: string): boolean {
        return /[^\\/:*?"<>|.\s\u0000-\u001f]/.test(name);
    }

    /** Whether a playlist other than `except` has this name. */
    public isNameTaken(name: string, except?: PlaylistModel): boolean {
        const lower = safeFileName(name).toLocaleLowerCase();
        return this.playlistFiles().some(
            (p) => p !== except?.path && this.fileAccess.getFileNameWithoutExtension(p).toLocaleLowerCase() === lower,
        );
    }

    /** Makes an empty playlist and returns its path. */
    public create(name: string): string {
        const path = this.newPath(name, FileFormats.m3u);
        this.fileAccess.createFile(path);
        this.playlistService.notifyPlaylistsChanged();
        return path;
    }

    /** Renames a playlist and returns its new path. */
    public rename(playlist: PlaylistModel, name: string): string {
        const path = this.move(playlist, name);
        this.playlistService.notifyPlaylistsChanged();
        return path;
    }

    public readSmart(playlist: PlaylistModel): SmartPlaylistDraft {
        return draftFrom(this.parser.parse(playlist.path));
    }

    /** Saves a smart playlist, new or changed, and returns its path. */
    public saveSmart(name: string, draft: SmartPlaylistDraft, playlist?: PlaylistModel): string {
        const path = playlist ? this.move(playlist, name) : this.newPath(name, FileFormats.dspl);
        this.fileAccess.writeToFile(path, smartPlaylistXml(safeFileName(name), draft));
        this.playlistService.notifyPlaylistsChanged();
        this.playlistService.notifyPlaylistTracksChanged();
        return path;
    }

    private newPath(name: string, extension: string): string {
        const folder = this.playlistService.playlistsParentFolderPath;
        this.fileAccess.createFullDirectoryPathIfDoesNotExist(folder);
        return this.fileAccess.combinePath([folder, `${safeFileName(name)}${extension}`]);
    }

    private move(playlist: PlaylistModel, name: string): string {
        const fileName = safeFileName(name);
        if (fileName === playlist.name) return playlist.path;
        const path = this.fileAccess.changeFileName(playlist.path, fileName);
        this.fileAccess.renameFileOrDirectory(playlist.path, path);
        this.movePicture(playlist, path);
        return path;
    }

    /** A picture chosen in the desktop app is found by the playlist's name, so it's renamed along. */
    private movePicture(playlist: PlaylistModel, path: string): void {
        const before = `${this.fileAccess.getPathWithoutExtension(playlist.path)}-`;
        if (!playlist.imagePath.startsWith(before)) return;
        const picture = `${this.fileAccess.getPathWithoutExtension(path)}-${playlist.imagePath.slice(before.length)}`;
        this.fileAccess.renameFileOrDirectory(playlist.imagePath, picture);
    }

    private playlistFiles(): string[] {
        const folder = this.playlistService.playlistsParentFolderPath;
        if (!folder || !this.fileAccess.pathExists(folder)) return [];
        return this.fileAccess
            .getFilesInDirectory(folder, true)
            .filter((p) => FileFormats.supportedPlaylistExtensions.includes(this.fileAccess.getFileExtension(p).toLowerCase()));
    }
}
