import { EnvironmentProviders, Provider, ErrorHandler, Injector, inject, provideAppInitializer } from '@angular/core';
import { MOBILE_PROVIDERS } from '../mobile/mobile-providers';
import { LOCATION_INITIALIZED } from '@angular/common';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { MAT_TOOLTIP_DEFAULT_OPTIONS, MatTooltipDefaultOptions } from '@angular/material/tooltip';
import { TranslateService } from '@ngx-translate/core';
import { FanartApi } from './common/api/fanart/fanart.api';
import { GitHubApi } from './common/api/git-hub/git-hub.api';
import { LastfmApi } from './common/api/lastfm/lastfm.api';
import { AlbumKeyGenerator } from './data/album-key-generator';
import { DatabaseFactory } from './data/database-factory';
import { DatabaseMigrator } from './data/database-migrator';
import { FolderRepository } from './data/repositories/folder-repository';
import { TrackRepository } from './data/repositories/track-repository';
import { DateTime } from './common/date-time';
import { GuidFactory } from './common/guid.factory';
import { Hacks } from './common/hacks';
import { ImageProcessor } from './common/image-processor';
import { Application } from './common/io/application';
import { DateProxy } from './common/io/date-proxy';
import { DocumentProxy } from './common/io/document-proxy';
import { FileAccess } from './common/io/file-access';
import { IpcProxy } from './common/io/ipc-proxy';
import { LogViewer } from './common/io/log-viewer';
import { TranslateServiceProxy } from './common/io/translate-service-proxy';
import { UserTranslations } from './services/translator/user-translations';
import { Logger } from './common/logger';
import { MathExtensions } from './common/math-extensions';
import { FileMetadataFactory } from './common/metadata/file-metadata.factory';
import { MetadataPatcher } from './common/metadata/metadata-patcher';
import { MimeTypes } from './common/metadata/mime-types';
import { NativeElementProxy } from './common/native-element-proxy';
import { Scheduler } from './common/scheduling/scheduler';
import { SemanticZoomHeaderAdder } from './common/semantic-zoom-header-adder';
import { SettingsBase } from './common/settings/settings.base';
import { Settings } from './common/settings/settings';
import { Shuffler } from './common/shuffler';
import { TextSanitizer } from './common/text-sanitizer';
import { AddToPlaylistMenu } from './ui/components/add-to-playlist-menu';
import { AlbumRowsGetter } from './ui/components/collection/album-browser/album-rows-getter';
import { AlbumsAlbumsPersister } from './ui/components/collection/collection-albums/albums-albums-persister';
import { AlbumsTracksPersister } from './ui/components/collection/collection-albums/albums-tracks-persister';
import { ArtistsAlbumsPersister } from './ui/components/collection/collection-artists/artists-albums-persister';
import { ArtistsPersister } from './ui/components/collection/collection-artists/artists-persister';
import { ArtistsTracksPersister } from './ui/components/collection/collection-artists/artists-tracks-persister';
import { FolderTracksPersister } from './ui/components/collection/collection-folders/folder-tracks-persister';
import { FoldersPersister } from './ui/components/collection/collection-folders/folders-persister';
import { GenresAlbumsPersister } from './ui/components/collection/collection-genres/genres-albums-persister';
import { GenresPersister } from './ui/components/collection/collection-genres/genres-persister';
import { GenresTracksPersister } from './ui/components/collection/collection-genres/genres-tracks-persister';
import { PlaylistRowsGetter } from './ui/components/collection/collection-playlists/playlist-folder-browser/playlist-rows-getter';
import { PlaylistFoldersPersister } from './ui/components/collection/collection-playlists/playlist-folders-persister';
import { PlaylistsPersister } from './ui/components/collection/collection-playlists/playlists-persister';
import { PlaylistsTracksPersister } from './ui/components/collection/collection-playlists/playlists-tracks-persister';
import { ItemSpaceCalculator } from './ui/components/collection/item-space-calculator';
import { GlobalErrorHandler } from './globalErrorHandler';
import { AlbumService } from './services/album/album-service';
import { AppearanceService } from './services/appearance/appearance.service';
import { DefaultThemesCreator } from './services/appearance/default-themes-creator';
import { ApplicationService } from './services/application/application.service';
import { ArtistInformationFactory } from './services/artist-information/artist-information-factory';
import { ArtistInformationService } from './services/artist-information/artist-information.service';
import { ArtistService } from './services/artist/artist.service';
import { CollectionService } from './services/collection/collection.service';
import { DialogService } from './services/dialog/dialog.service';
import { ElectronService } from './services/electron.service';
import { FileService } from './services/file/file.service';
import { FolderService } from './services/folder/folder.service';
import { GenreService } from './services/genre/genre.service';
import { CachedAlbumArtworkGetter } from './services/metadata/cached-album-artwork-getter';
import { NavigationService } from './services/navigation/navigation.service';
import { NowPlayingNavigationService } from './services/now-playing-navigation/now-playing-navigation.service';
import { PlaybackIndicationService } from './services/playback-indication/playback-indication.service';
import { PlaylistFolderModelFactory } from './services/playlist-folder/playlist-folder-model-factory';
import { PlaylistFolderService } from './services/playlist-folder/playlist-folder.service';
import { PlaylistDecoder } from './services/playlist/playlist-decoder';
import { SmartPlaylistParser } from './services/playlist/smart-playlist-parser';
import { SmartPlaylistQueryBuilder } from './services/playlist/smart-playlist-query-builder';
import { PlaylistFileManager } from './services/playlist/playlist-file-manager';
import { PlaylistModelFactory } from './services/playlist/playlist-model-factory';
import { PlaylistService } from './services/playlist/playlist.service';
import { SearchService } from './services/search/search.service';
import { SemanticZoomService } from './services/semantic-zoom/semantic-zoom.service';
import { TracksColumnsOrdering } from './services/track-columns/tracks-columns-ordering';
import { TracksColumnsService } from './services/track-columns/tracks-columns.service';
import { TrackModelFactory } from './services/track/track-model-factory';
import { TrackService } from './services/track/track.service';
import { TranslatorService } from './services/translator/translator.service';
import { TrayService } from './services/tray/tray.service';
import { UpdateService } from './services/update/update.service';
import { LyricsService } from './services/lyrics/lyrics.service';
import { EmbeddedLyricsGetter } from './services/lyrics/embedded-lyrics-getter';
import { LrcLyricsGetter } from './services/lyrics/lrc-lyrics-getter';
import { OnlineLyricsGetter } from './services/lyrics/online-lyrics-getter';
import { IntegrationTestRunner } from './testing/integration-test-runner';
import { EventListenerService } from './services/event-listener/event-listener.service';
import { Desktop } from './common/io/desktop';
import { EventListenerServiceBase } from './services/event-listener/event-listener.service.base';
import { LyricsServiceBase } from './services/lyrics/lyrics.service.base';
import { ArtistInformationServiceBase } from './services/artist-information/artist-information.service.base';
import { NowPlayingNavigationServiceBase } from './services/now-playing-navigation/now-playing-navigation.service.base';
import { TracksColumnsServiceBase } from './services/track-columns/tracks-columns.service.base';
import { SemanticZoomServiceBase } from './services/semantic-zoom/semantic-zoom.service.base';
import { TrayServiceBase } from './services/tray/tray.service.base';
import { FileServiceBase } from './services/file/file.service.base';
import { FolderServiceBase } from './services/folder/folder.service.base';
import { AppearanceServiceBase } from './services/appearance/appearance.service.base';
import { PlaylistFolderServiceBase } from './services/playlist-folder/playlist-folder.service.base';
import { PlaylistServiceBase } from './services/playlist/playlist.service.base';
import { SearchServiceBase } from './services/search/search.service.base';
import { PlaybackIndicationServiceBase } from './services/playback-indication/playback-indication.service.base';
import { CollectionServiceBase } from './services/collection/collection.service.base';
import { AlbumServiceBase } from './services/album/album-service.base';
import { TrackServiceBase } from './services/track/track.service.base';
import { GenreServiceBase } from './services/genre/genre.service.base';
import { ArtistServiceBase } from './services/artist/artist.service.base';
import { DialogServiceBase } from './services/dialog/dialog.service.base';
import { EqualizerServiceBase } from './services/equalizer/equalizer.service.base';
import { EqualizerService } from './services/equalizer/equalizer.service';
import { UpdateServiceBase } from './services/update/update.service.base';
import { TranslatorServiceBase } from './services/translator/translator.service.base';
import { IndexingService } from './services/indexing/indexing.service';
import { NavigationServiceBase } from './services/navigation/navigation.service.base';
import { ApplicationServiceBase } from './services/application/application.service.base';
import { AZLyricsApi } from './common/api/lyrics/a-z-lyrics.api';
import { ChartLyricsApi } from './common/api/lyrics/chart-lyrics.api';
import { TrackRepositoryBase } from './data/repositories/track-repository.base';
import { FolderRepositoryBase } from './data/repositories/folder-repository.base';
import { DatabaseMigratorBase } from './data/database-migrator.base';
import { ApplicationBase } from './common/io/application.base';
import { IpcProxyBase } from './common/io/ipc-proxy.base';
import { TranslateServiceProxyBase } from './common/io/translate-service-proxy.base';
import { DesktopBase } from './common/io/desktop.base';
import { FileAccessBase } from './common/io/file-access.base';
import { FileMetadataFactoryBase } from './common/metadata/file-metadata.factory.base';
import { SchedulerBase } from './common/scheduling/scheduler.base';
import { ContextMenuOpener } from './ui/components/context-menu-opener';
import { PathValidator } from './common/validation/path-validator';
import { FileValidator } from './common/validation/file-validator';
import { AudioVisualizer } from './services/playback/audio-visualizer';
import { AudioVisualizerServiceBase } from './services/audio-visualizer/audio-visualizer.service.base';
import { AudioVisualizerService } from './services/audio-visualizer/audio-visualizer.service';
import { OnlineArtistImageGetter } from './services/artist-information/online-artist-image-getter';
import { WelcomeService } from './services/welcome/welcome.service';
import { WelcomeServiceBase } from './services/welcome/welcome.service.base';
import { NotificationServiceBase } from './services/notification/notification.service.base';
import { NotificationService } from './services/notification/notification.service';
import { TrackFiller } from './services/indexing/track-filler';
import { TrackFieldCreator } from './services/indexing/track-field-creator';
import { AlbumArtworkGetter } from './services/indexing/album-artwork-getter';
import { EmbeddedAlbumArtworkGetter } from './services/indexing/embedded-album-artwork-getter';
import { OnlineAlbumArtworkGetter } from './services/indexing/online-album-artwork-getter';
import { ExternalAlbumArtworkGetter } from './services/indexing/external-album-artwork-getter';
import { ExternalArtworkPathGetter } from './services/indexing/external-artwork-path-getter';
import { AlbumArtworkRepositoryBase } from './data/repositories/album-artwork-repository.base';
import { AlbumArtworkRepository } from './data/repositories/album-artwork-repository';
import { AlbumArtworkCacheService } from './services/album-artwork-cache/album-artwork-cache.service';
import { AlbumArtworkCacheServiceBase } from './services/album-artwork-cache/album-artwork-cache.service.base';
import { QueuedTrackRepositoryBase } from './data/repositories/queued-track-repository.base';
import { QueuedTrackRepository } from './data/repositories/queued-track-repository';
import { PlaylistSessionRepositoryBase } from './data/repositories/playlist-session-repository.base';
import { PlaylistSessionRepository } from './data/repositories/playlist-session-repository';
import { SrtLyricsGetter } from './services/lyrics/srt-lyrics-getter';
import { ListenbrainzApi } from './common/api/listenbrainz/listenbrainz.api';
import { ArtistArtworkRepositoryBase } from './data/repositories/artist-artwork-repository.base';
import { ArtistArtworkRepository } from './data/repositories/artist-artwork-repository';
import { OnlineArtistArtworkGetter } from './services/indexing/online-artist-artwork-getter';
import { ArtistArtworkCacheServiceBase } from './services/artist-artwork-cache/artist-artwork-cache.service.base';
import { ArtistArtworkCacheService } from './services/artist-artwork-cache/artist-artwork-cache.service';
import { ArtistModelFactory } from './services/artist/artist-model-factory';
import { ArtistsKeyGenerator } from './data/artists-key-generator';
import { MusicBrainzApi } from './common/api/musicbrainz/musicbrainz.api';

/** Custom options the configure the tooltip's default show/hide delays. */
export const CustomTooltipDefaults: MatTooltipDefaultOptions = {
    showDelay: 500,
    hideDelay: 0,
    touchendHideDelay: 0,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function appInitializerFactory(translate: TranslateService, injector: Injector): () => Promise<any> {
    return () =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        new Promise<any>((resolve: any) => {
            const locationInitialized = injector.get(LOCATION_INITIALIZED, Promise.resolve(undefined));
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            locationInitialized.then(() => {
                const languageToSet: string = 'en';
                translate.setDefaultLang(languageToSet);
                translate.use(languageToSet).subscribe(
                    // eslint-disable-next-line @typescript-eslint/no-empty-function
                    () => {},
                    // eslint-disable-next-line @typescript-eslint/no-empty-function, @typescript-eslint/no-unused-vars
                    (err) => {},
                    () => {
                        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                        resolve(undefined);
                    },
                );
            });
        });
}

export function settingsInitializerFactory(settings: SettingsBase) {
    return async () => {
        await settings.initializeAsync();
    };
}

/**
 * Everything the app injects: shared by the desktop AppModule and the phone's MobileAppModule.
 */
export const APP_PROVIDERS: (Provider | EnvironmentProviders)[] = [
    UserTranslations,
    provideAppInitializer(() => {
        const initializerFn = appInitializerFactory(inject(TranslateService), inject(Injector));
        return initializerFn();
    }),
    ElectronService,
    DatabaseFactory,
    FileMetadataFactory,
    AlbumKeyGenerator,
    ArtistsKeyGenerator,
    MimeTypes,
    ImageProcessor,
    CachedAlbumArtworkGetter,
    LastfmApi,
    ListenbrainzApi,
    Logger,
    Hacks,
    Shuffler,
    MathExtensions,
    PathValidator,
    AlbumRowsGetter,
    ItemSpaceCalculator,
    NativeElementProxy,
    DocumentProxy,
    GitHubApi,
    FanartApi,
    ChartLyricsApi,
    AZLyricsApi,
    MusicBrainzApi,
    MetadataPatcher,
    TracksColumnsOrdering,
    SemanticZoomHeaderAdder,
    DefaultThemesCreator,
    ArtistsPersister,
    ArtistsAlbumsPersister,
    ArtistsTracksPersister,
    GenresPersister,
    GenresAlbumsPersister,
    GenresTracksPersister,
    AlbumsAlbumsPersister,
    AlbumsTracksPersister,
    FoldersPersister,
    PlaylistFoldersPersister,
    FolderTracksPersister,
    TextSanitizer,
    ContextMenuOpener,
    PlaylistFolderModelFactory,
    PlaylistModelFactory,
    PlaylistRowsGetter,
    PlaylistsPersister,
    PlaylistsTracksPersister,
    PlaylistFileManager,
    AddToPlaylistMenu,
    TrackModelFactory,
    PlaylistDecoder,
    SmartPlaylistParser,
    SmartPlaylistQueryBuilder,
    FileValidator,
    DateProxy,
    DateTime,
    LogViewer,
    ArtistInformationFactory,
    GuidFactory,
    EmbeddedLyricsGetter,
    LrcLyricsGetter,
    SrtLyricsGetter,
    OnlineLyricsGetter,
    IntegrationTestRunner,
    AudioVisualizer,
    OnlineArtistImageGetter,
    TrackFiller,
    TrackFieldCreator,
    AlbumArtworkGetter,
    EmbeddedAlbumArtworkGetter,
    ExternalAlbumArtworkGetter,
    OnlineAlbumArtworkGetter,
    ExternalArtworkPathGetter,
    OnlineArtistArtworkGetter,
    IndexingService,
    ArtistModelFactory,
    { provide: MAT_TOOLTIP_DEFAULT_OPTIONS, useValue: CustomTooltipDefaults },
    { provide: FileAccessBase, useClass: FileAccess },
    { provide: TrackRepositoryBase, useClass: TrackRepository },
    { provide: FolderRepositoryBase, useClass: FolderRepository },
    { provide: AlbumArtworkRepositoryBase, useClass: AlbumArtworkRepository },
    { provide: ArtistArtworkRepositoryBase, useClass: ArtistArtworkRepository },
    { provide: QueuedTrackRepositoryBase, useClass: QueuedTrackRepository },
    { provide: PlaylistSessionRepositoryBase, useClass: PlaylistSessionRepository },
    { provide: ApplicationServiceBase, useClass: ApplicationService },
    { provide: NavigationServiceBase, useClass: NavigationService },
    { provide: AlbumArtworkCacheServiceBase, useClass: AlbumArtworkCacheService },
    { provide: ArtistArtworkCacheServiceBase, useClass: ArtistArtworkCacheService },
    { provide: TranslatorServiceBase, useClass: TranslatorService },
    { provide: UpdateServiceBase, useClass: UpdateService },
    { provide: NotificationServiceBase, useClass: NotificationService },
    { provide: DialogServiceBase, useClass: DialogService },
    { provide: EqualizerServiceBase, useClass: EqualizerService },
    { provide: ArtistServiceBase, useClass: ArtistService },
    { provide: GenreServiceBase, useClass: GenreService },
    { provide: TrackServiceBase, useClass: TrackService },
    { provide: AlbumServiceBase, useClass: AlbumService },
    { provide: CollectionServiceBase, useClass: CollectionService },
    { provide: PlaybackIndicationServiceBase, useClass: PlaybackIndicationService },
    { provide: SearchServiceBase, useClass: SearchService },
    { provide: PlaylistServiceBase, useClass: PlaylistService },
    { provide: PlaylistFolderServiceBase, useClass: PlaylistFolderService },
    { provide: AppearanceServiceBase, useClass: AppearanceService },
    { provide: FolderServiceBase, useClass: FolderService },
    { provide: FileServiceBase, useClass: FileService },
    { provide: TrayServiceBase, useClass: TrayService },
    { provide: SemanticZoomServiceBase, useClass: SemanticZoomService },
    { provide: TracksColumnsServiceBase, useClass: TracksColumnsService },
    { provide: NowPlayingNavigationServiceBase, useClass: NowPlayingNavigationService },
    { provide: ArtistInformationServiceBase, useClass: ArtistInformationService },
    { provide: WelcomeServiceBase, useClass: WelcomeService },
    { provide: LyricsServiceBase, useClass: LyricsService },
    { provide: EventListenerServiceBase, useClass: EventListenerService },
    { provide: AudioVisualizerServiceBase, useClass: AudioVisualizerService },
    { provide: SettingsBase, useClass: Settings },
    provideAppInitializer(() => {
        const initializerFn = settingsInitializerFactory(inject(SettingsBase));
        return initializerFn();
    }),
    { provide: DatabaseMigratorBase, useClass: DatabaseMigrator },
    { provide: SchedulerBase, useClass: Scheduler },
    { provide: ApplicationBase, useClass: Application },
    { provide: IpcProxyBase, useClass: IpcProxy },
    { provide: TranslateServiceProxyBase, useClass: TranslateServiceProxy },
    { provide: DesktopBase, useClass: Desktop },
    { provide: FileMetadataFactoryBase, useClass: FileMetadataFactory },
    {
        provide: ErrorHandler,
        useClass: GlobalErrorHandler,
    },
    provideHttpClient(withInterceptorsFromDi()),
    ...MOBILE_PROVIDERS,
];
