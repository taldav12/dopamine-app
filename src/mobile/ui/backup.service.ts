import { Injectable } from '@angular/core';
import { DopamineNative } from '../native';
import { applyBackup, BackupFile, createBackup, DATABASE_FILE, dropMissingArtwork, FileStore, parseBackup } from './backup';
import { MOBILE_SETTINGS_FILE } from './mobile-settings.store';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const vfs = require('../shims/vfs');
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const Database = require('../shims/better-sqlite3');

/** Saves everything the person made in the app to one file, and puts it back from one. */
@Injectable({ providedIn: 'root' })
export class BackupService {
    /** Writes a backup to Downloads/Dopamine and returns its file name. */
    public async exportAsync(): Promise<string> {
        // Unsaved database changes go to the file store first.
        Database.saveAll();
        const backup = createBackup(vfs as FileStore);
        const date = new Date().toISOString().substring(0, 10);
        const fileName = `Dopamine backup ${date}.json`;
        await DopamineNative.saveToDownloads({ fileName, mimeType: 'application/json', text: JSON.stringify(backup) });
        return fileName;
    }

    /** Reads a picked file. Throws an Error with a message for the person if it isn't a backup. */
    public async readAsync(file: File): Promise<BackupFile> {
        return parseBackup(await file.text());
    }

    /**
     * Replaces the app's data with the backup's, then restarts the app so every screen reads it
     * fresh. Music playing in the background keeps playing.
     */
    public async restoreAsync(backup: BackupFile): Promise<void> {
        // When the last backup was made is about this phone, not about the backup: keep it.
        const lastBackupAt = this.readLastBackupAt();

        // The open databases hold the old data in memory: drop them so they can't write it back.
        Database.discardAll();
        applyBackup(vfs as FileStore, backup);
        this.writeLastBackupAt(lastBackupAt);

        const db = new Database(DATABASE_FILE);
        dropMissingArtwork(db, (path: string) => vfs.exists(path));
        db.save();
        Database.discardAll();

        await vfs.flush();
        location.reload();
    }

    private readLastBackupAt(): number {
        try {
            const v = JSON.parse(vfs.readFile(MOBILE_SETTINGS_FILE, 'utf-8')).lastBackupAt;
            return typeof v === 'number' ? v : 0;
        } catch {
            return 0;
        }
    }

    private writeLastBackupAt(at: number): void {
        if (!at) return;
        let data: Record<string, unknown> = {};
        try {
            if (vfs.exists(MOBILE_SETTINGS_FILE)) data = JSON.parse(vfs.readFile(MOBILE_SETTINGS_FILE, 'utf-8'));
        } catch {
            data = {};
        }
        vfs.writeFile(MOBILE_SETTINGS_FILE, JSON.stringify({ ...data, lastBackupAt: at }));
    }
}
