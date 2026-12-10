import { Injectable } from '@angular/core';
import { FileFormats } from '../../common/application/file-formats';
import { FileAccessBase } from '../../common/io/file-access.base';
import { PlaylistModel } from './playlist-model';
import { PlaylistServiceBase } from './playlist.service.base';
import {
    buildJsonExport,
    buildM3u8Export,
    ExportFormat,
    exportFileName,
    LibraryTrack,
    matchTracks,
    parsePlaylistFile,
    renameSmartPlaylistXml,
    safeFileName,
    toTransferTrack,
    TransferTrack,
    uniquePlaylistName,
} from './playlist-transfer';

export interface PlaylistExport {
    fileName: string;
    mimeType: string;
    text: string;
    trackCount: number;
}

/** A picked playlist file, checked against the library. Nothing is saved yet. */
export interface PlaylistImportPreview<T extends LibraryTrack = LibraryTrack> {
    fileName: string;
    name: string;
    total: number;
    found: T[];
    missing: TransferTrack[];
    smartPlaylistXml?: string;
    /** Names of the playlists already in the folder the import goes to. */
    existingNames: string[];
}

/** keepBoth: save under a free name. add: append to the playlist with that name. replace: overwrite it. */
export type ImportMode = 'keepBoth' | 'add' | 'replace';

@Injectable({ providedIn: 'root' })
export class PlaylistTransferService {
    public constructor(
        private playlistService: PlaylistServiceBase,
        private fileAccess: FileAccessBase,
    ) {}

    public async exportAsync(playlist: PlaylistModel, format: ExportFormat): Promise<PlaylistExport> {
        const fileName = exportFileName(playlist.name, format);

        // A smart playlist travels as its rules, so it keeps filling itself on the other device.
        if (playlist.isSmartPlaylist && format === 'json') {
            const xml = this.fileAccess.getFileContentAsString(playlist.path);
            return { fileName, mimeType: 'application/json', text: buildJsonExport(playlist.name, [], new Date(), xml), trackCount: 0 };
        }

        const tracks = (await this.playlistService.getTracksAsync([playlist])).tracks.map((t) => toTransferTrack(t));
        const text = format === 'json' ? buildJsonExport(playlist.name, tracks, new Date()) : buildM3u8Export(playlist.name, tracks);
        return { fileName, mimeType: format === 'json' ? 'application/json' : 'audio/x-mpegurl', text, trackCount: tracks.length };
    }

    /** Throws an Error with a message for the person when the file isn't a playlist. */
    public preview<T extends LibraryTrack>(text: string, fileName: string, library: T[], folderPath: string): PlaylistImportPreview<T> {
        const parsed = parsePlaylistFile(text, fileName);
        const { found, missing } = parsed.smartPlaylistXml != undefined ? { found: [] as T[], missing: [] } : matchTracks(parsed.tracks, library);
        return {
            fileName,
            name: parsed.name,
            total: parsed.tracks.length,
            found,
            missing,
            smartPlaylistXml: parsed.smartPlaylistXml,
            existingNames: this.playlistNamesIn(folderPath),
        };
    }

    public isNameTaken(preview: PlaylistImportPreview, name: string): boolean {
        const lower = name.trim().toLocaleLowerCase();
        return preview.existingNames.some((n) => n.toLocaleLowerCase() === lower);
    }

    /** Saves the playlist and returns the name it was saved under. */
    public async importAsync(
        preview: PlaylistImportPreview,
        name: string,
        mode: ImportMode,
        keepMissing: boolean,
        folderPath: string,
    ): Promise<string> {
        let finalName = safeFileName(name);
        const existing = this.findPlaylistFile(folderPath, finalName);
        this.fileAccess.createFullDirectoryPathIfDoesNotExist(folderPath);

        if (preview.smartPlaylistXml != undefined) {
            // Rules can't be added to another playlist, so "add" keeps both.
            if (existing != undefined && mode === 'replace') await this.fileAccess.deleteFileIfExistsAsync(existing);
            else if (existing != undefined) finalName = uniquePlaylistName(finalName, preview.existingNames);
            const path = this.fileAccess.combinePath([folderPath, `${finalName}${FileFormats.dspl}`]);
            this.fileAccess.writeToFile(path, renameSmartPlaylistXml(preview.smartPlaylistXml, finalName));
            this.playlistService.notifyPlaylistsChanged();
            return finalName;
        }

        const paths = preview.found.map((t) => t.path);
        if (keepMissing) paths.push(...preview.missing.map((t) => t.path).filter((p) => p));

        if (existing != undefined && existing.toLowerCase().endsWith(FileFormats.dspl)) {
            // Songs can't go into a smart playlist: save beside it instead.
            mode = 'keepBoth';
        }

        if (existing != undefined && mode === 'add') {
            for (const p of paths) await this.fileAccess.appendTextToFileAsync(existing, p);
        } else if (existing != undefined && mode === 'replace') {
            await this.fileAccess.replaceMultiLineTextInFileAsync(existing, paths);
        } else {
            if (existing != undefined) finalName = uniquePlaylistName(finalName, preview.existingNames);
            const path = this.fileAccess.combinePath([folderPath, `${finalName}${FileFormats.m3u}`]);
            if (paths.length > 0) await this.fileAccess.replaceMultiLineTextInFileAsync(path, paths);
            else this.fileAccess.createFile(path);
        }

        this.playlistService.notifyPlaylistsChanged();
        this.playlistService.notifyPlaylistTracksChanged();
        return finalName;
    }

    private playlistNamesIn(folderPath: string): string[] {
        return this.playlistFilesIn(folderPath).map((p) => this.fileAccess.getFileNameWithoutExtension(p));
    }

    private findPlaylistFile(folderPath: string, name: string): string | undefined {
        const lower = name.toLocaleLowerCase();
        return this.playlistFilesIn(folderPath).find((p) => this.fileAccess.getFileNameWithoutExtension(p).toLocaleLowerCase() === lower);
    }

    private playlistFilesIn(folderPath: string): string[] {
        if (!folderPath || !this.fileAccess.pathExists(folderPath)) return [];
        try {
            return this.fileAccess
                .getFilesInDirectory(folderPath, true)
                .filter((p) => FileFormats.supportedPlaylistExtensions.includes(this.fileAccess.getFileExtension(p).toLowerCase()));
        } catch {
            return [];
        }
    }
}
