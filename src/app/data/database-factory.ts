/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-return */
import { Injectable } from '@angular/core';
import Database from 'better-sqlite3';
import { FileAccessBase } from '../common/io/file-access.base';
import { DesktopBase } from '../common/io/desktop.base';

@Injectable()
export class DatabaseFactory {
    public constructor(
        private fileAccess: FileAccessBase,
        private desktop: DesktopBase,
    ) {}

    public create(): any {
        const databaseFile: string = this.fileAccess.combinePath([this.desktop.getApplicationDataDirectory(), 'Dopamine.db']);
        return new Database(databaseFile);
    }

    /** Every listen of one calendar year, once it's too old for the main database. Close it when done. */
    public createListenArchive(year: number): any {
        const folder: string = this.fileAccess.combinePath([this.desktop.getApplicationDataDirectory(), 'ListenArchive']);
        this.fileAccess.createFullDirectoryPathIfDoesNotExist(folder);
        return new Database(this.fileAccess.combinePath([folder, `${year}.db`]));
    }
}
