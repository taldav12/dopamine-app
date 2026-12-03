import { Injectable } from '@angular/core';
import { ImageProcessor } from '../app/common/image-processor';
import { FileAccessBase } from '../app/common/io/file-access.base';

// Resizes and re-encodes images with the WebView's own canvas, which is much faster on a
// phone than the pure-JavaScript fallback the desktop app uses.
@Injectable()
export class MobileImageProcessor extends ImageProcessor {
    public constructor(fileAccess: FileAccessBase) {
        super(fileAccess);
    }

    public override async convertOnlineImageToBufferAsync(imageUrl: string): Promise<Buffer> {
        const response: Response = await fetch(imageUrl);
        return Buffer.from(await response.arrayBuffer());
    }

    public override async toResizedJpegBufferAsync(imageBuffer: Buffer, maxWidth: number, maxHeight: number, jpegQuality: number): Promise<Buffer> {
        try {
            return await this.encode(imageBuffer, maxWidth, maxHeight, jpegQuality);
        } catch {
            return await super.toResizedJpegBufferAsync(imageBuffer, maxWidth, maxHeight, jpegQuality);
        }
    }

    public override async toJpegBufferAsync(imageBuffer: Buffer, jpegQuality: number): Promise<Buffer> {
        try {
            return await this.encode(imageBuffer, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, jpegQuality);
        } catch {
            return await super.toJpegBufferAsync(imageBuffer, jpegQuality);
        }
    }

    private async encode(imageBuffer: Buffer, maxWidth: number, maxHeight: number, quality: number): Promise<Buffer> {
        const bitmap: ImageBitmap = await createImageBitmap(new Blob([new Uint8Array(imageBuffer)]));
        const scale: number = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
        const w: number = Math.max(1, Math.round(bitmap.width * scale));
        const h: number = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
        bitmap.close();
        const q: number = quality > 1 ? quality / 100 : quality;
        const blob: Blob = await new Promise((resolve, reject) =>
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), 'image/jpeg', q),
        );
        return Buffer.from(await blob.arrayBuffer());
    }
}
