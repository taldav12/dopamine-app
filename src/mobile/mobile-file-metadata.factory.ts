import { Injectable } from '@angular/core';
import { FileMetadataFactoryBase } from '../app/common/metadata/file-metadata.factory.base';
import { IFileMetadata } from '../app/common/metadata/i-file-metadata';
import { DopamineNative } from './native';
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const { TagLibFileMetadata } = require('./shims/media-file-metadata');

// Tags come from the phone's media scan. Embedded artwork is read on demand by the native side.
// Your music files are never written to: save() does nothing.
@Injectable()
export class MobileFileMetadataFactory implements FileMetadataFactoryBase {
    public async createAsync(path: string): Promise<IFileMetadata> {
        const metadata = new TagLibFileMetadata(path) as IFileMetadata;
        try {
            const result = await DopamineNative.getEmbeddedArtwork({ path });
            if (result.base64) {
                metadata.picture = Buffer.from(result.base64, 'base64');
            }
        } catch {
            // No artwork
        }
        return metadata;
    }
}
