interface Limited {
    duration?: number;
    fileSize?: number;
}

const BYTES_PER_MB = 1024 * 1024;

/**
 * Keeps the songs, in order, that fit a smart playlist's limit in minutes, MB or GB. A limit in
 * songs is part of the database query already.
 */
export function limitTracks<T extends Limited>(tracks: T[], limitType: string | undefined, limitValue: number | undefined): T[] {
    if (limitValue == undefined || !(limitValue > 0)) return tracks;

    let sizeOf: (track: T) => number;
    let room: number;
    switch (limitType) {
        case 'minutes':
            sizeOf = (t) => t.duration ?? 0;
            room = limitValue * 60000;
            break;
        case 'MB':
            sizeOf = (t) => t.fileSize ?? 0;
            room = limitValue * BYTES_PER_MB;
            break;
        case 'GB':
            sizeOf = (t) => t.fileSize ?? 0;
            room = limitValue * BYTES_PER_MB * 1024;
            break;
        default:
            return tracks;
    }

    const kept: T[] = [];
    for (const track of tracks) {
        room -= sizeOf(track);
        if (room < 0) break;
        kept.push(track);
    }
    return kept;
}
