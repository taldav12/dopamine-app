import { AppConfig } from '../../../environments/environment';
import { mobileFileUrl } from '../../../mobile/file-url';

// URL for showing a local image file (album covers, artist images).
export function toFileUrl(path: string): string {
    return AppConfig.mobile ? mobileFileUrl(path) : `file:///${path}`;
}
