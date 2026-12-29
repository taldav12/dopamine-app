import { Provider } from '@angular/core';
import { DesktopBase } from '../app/common/io/desktop.base';
import { ApplicationBase } from '../app/common/io/application.base';
import { FileMetadataFactoryBase } from '../app/common/metadata/file-metadata.factory.base';
import { ImageProcessor } from '../app/common/image-processor';
import { AppConfig } from '../environments/environment';
import { MobileDesktop } from './mobile-desktop';
import { MobileApplication } from './mobile-application';
import { MobileFileMetadataFactory } from './mobile-file-metadata.factory';
import { MobileImageProcessor } from './mobile-image-processor';
import { SmartPlaylistQueryBuilder } from '../app/services/playlist/smart-playlist-query-builder';
import { GenreTreeQueryBuilder } from './genre-tree-query-builder';

// Listed after the desktop providers in AppModule, so on Android these win.
export const MOBILE_PROVIDERS: Provider[] = AppConfig.mobile
    ? [
          { provide: DesktopBase, useClass: MobileDesktop },
          { provide: ApplicationBase, useClass: MobileApplication },
          { provide: FileMetadataFactoryBase, useClass: MobileFileMetadataFactory },
          { provide: ImageProcessor, useClass: MobileImageProcessor },
          { provide: SmartPlaylistQueryBuilder, useClass: GenreTreeQueryBuilder },
      ]
    : [];
