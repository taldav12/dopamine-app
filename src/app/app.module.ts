import 'reflect-metadata';
import '../polyfills';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { OverlayModule } from '@angular/cdk/overlay';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatRippleModule } from '@angular/material/core';
import { MatDialogModule } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatSortModule } from '@angular/material/sort';
import { MatTooltipModule } from '@angular/material/tooltip';
import { BrowserModule, HammerModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { AngularSplitModule } from 'angular-split';
import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { UserTranslations } from './services/translator/user-translations';
import { AddFolderComponent } from './ui/components/add-folder/add-folder.component';
import { BackButtonComponent } from './ui/components/back-button/back-button.component';
import { AlbumBrowserComponent } from './ui/components/collection/album-browser/album-browser.component';
import { AlbumComponent } from './ui/components/collection/album-browser/album/album.component';
import { CollectionAlbumsComponent } from './ui/components/collection/collection-albums/collection-albums.component';
import { ArtistBrowserComponent } from './ui/components/collection/collection-artists/artist-browser/artist-browser.component';
import { ArtistComponent } from './ui/components/collection/collection-artists/artist/artist.component';
import { CollectionArtistsComponent } from './ui/components/collection/collection-artists/collection-artists.component';
import { CollectionFoldersComponent } from './ui/components/collection/collection-folders/collection-folders.component';
import { CollectionGenresComponent } from './ui/components/collection/collection-genres/collection-genres.component';
import { GenreBrowserComponent } from './ui/components/collection/collection-genres/genre-browser/genre-browser.component';
import { GenreComponent } from './ui/components/collection/collection-genres/genre/genre.component';
import { CollectionPlaybackPaneComponent } from './ui/components/collection/collection-playback-pane/collection-playback-pane.component';
import { CollectionPlaylistsComponent } from './ui/components/collection/collection-playlists/collection-playlists.component';
import { PlaylistBrowserComponent } from './ui/components/collection/collection-playlists/playlist-browser/playlist-browser.component';
import { PlaylistComponent } from './ui/components/collection/collection-playlists/playlist-browser/playlist/playlist.component';
import { PlaylistFolderBrowserComponent } from './ui/components/collection/collection-playlists/playlist-folder-browser/playlist-folder-browser.component';
import { PlaylistTrackBrowserComponent } from './ui/components/collection/collection-playlists/playlist-track-browser/playlist-track-browser.component';
import { CollectionTracksTableHeaderComponent } from './ui/components/collection/collection-tracks/collection-tracks-table/collection-tracks-table-header/collection-tracks-table-header.component';
import { CollectionTracksTableComponent } from './ui/components/collection/collection-tracks/collection-tracks-table/collection-tracks-table.component';
import { CollectionTracksComponent } from './ui/components/collection/collection-tracks/collection-tracks.component';
import { CollectionComponent } from './ui/components/collection/collection.component';
import { SemanticZoomButtonComponent } from './ui/components/collection/semantic-zoom/semantic-zoom-button/semantic-zoom-button.component';
import { SemanticZoomComponent } from './ui/components/collection/semantic-zoom/semantic-zoom.component';
import { TotalsComponent } from './ui/components/collection/totals/totals.component';
import { TrackBrowserComponent } from './ui/components/collection/track-browser/track-browser.component';
import { TrackComponent } from './ui/components/collection/track/track.component';
import { ConfirmationDialogComponent } from './ui/components/dialogs/confirmation-dialog/confirmation-dialog.component';
import { DialogHeaderComponent } from './ui/components/dialogs/dialog-header/dialog-header.component';
import { EditColumnsDialogComponent } from './ui/components/dialogs/edit-columns-dialog/edit-columns-dialog.component';
import { EqualizerDialogComponent } from './ui/components/dialogs/equalizer-dialog/equalizer-dialog.component';
import { EditPlaylistDialogComponent } from './ui/components/dialogs/edit-playlist-dialog/edit-playlist-dialog.component';
import { ErrorDialogComponent } from './ui/components/dialogs/error-dialog/error-dialog.component';
import { InputDialogComponent } from './ui/components/dialogs/input-dialog/input-dialog.component';
import { LicenseDialogComponent } from './ui/components/dialogs/license-dialog/license-dialog.component';
import { AboutComponent } from './ui/components/information/about/about.component';
import { ComponentsComponent } from './ui/components/information/components/components.component';
import { InformationComponent } from './ui/components/information/information.component';
import { LoadingComponent } from './ui/components/loading/loading.component';
import { LogoFullComponent } from './ui/components/logo-full/logo-full.component';
import { LogoSmallComponent } from './ui/components/logo-small/logo-small.component';
import { LoveComponent } from './ui/components/love/love.component';
import { MainMenuComponent } from './ui/components/main-menu/main-menu.component';
import { ManageAlbumsComponent } from './ui/components/manage-collection/manage-albums/manage-albums.component';
import { ManageCollectionComponent } from './ui/components/manage-collection/manage-collection.component';
import { ManageMusicComponent } from './ui/components/manage-collection/manage-music/manage-music.component';
import { ManageRefreshComponent } from './ui/components/manage-collection/manage-refresh/manage-refresh.component';
import { NowPlayingArtistInfoComponent } from './ui/components/now-playing/now-playing-artist-info/now-playing-artist-info.component';
import { SimilarArtistComponent } from './ui/components/now-playing/now-playing-artist-info/similar-artist/similar-artist.component';
import { NowPlayingLyricsComponent } from './ui/components/now-playing/now-playing-lyrics/now-playing-lyrics.component';
import { PlainLyricsComponent } from './ui/components/now-playing/now-playing-lyrics/plain-lyrics/plain-lyrics.component';
import { RichLyricsComponent } from './ui/components/now-playing/now-playing-lyrics/rich-lyrics/rich-lyrics.component';
import { NowPlayingPlaybackPaneComponent } from './ui/components/now-playing/now-playing-playback-pane/now-playing-playback-pane.component';
import { NowPlayingShowcaseComponent } from './ui/components/now-playing/now-playing-showcase/now-playing-showcase.component';
import { NowPlayingComponent } from './ui/components/now-playing/now-playing.component';
import { PlaybackControlsComponent } from './ui/components/playback-controls/playback-controls.component';
import { PlaybackSpeedControlComponent } from './ui/components/playback-speed-control/playback-speed-control.component';
import { CoverSizeControlComponent } from './ui/components/cover-size-control/cover-size-control.component';
import { PlaybackCoverArtComponent } from './ui/components/playback-cover-art/playback-cover-art.component';
import { PlaybackIndicatorComponent } from './ui/components/playback-indicator/playback-indicator.component';
import { PlaybackInformationComponent } from './ui/components/playback-information/playback-information.component';
import { PlaybackProgressComponent } from './ui/components/playback-progress/playback-progress.component';
import { PlaybackQueueComponent } from './ui/components/playback-queue/playback-queue.component';
import { PlaybackTimeComponent } from './ui/components/playback-time/playback-time.component';
import { RatingComponent } from './ui/components/rating/rating.component';
import { SearchBoxComponent } from './ui/components/search-box/search-box.component';
import { AdvancedSettingsComponent } from './ui/components/settings/advanced-settings/advanced-settings.component';
import { AppearanceSettingsComponent } from './ui/components/settings/appearance-settings/appearance-settings.component';
import { BehaviorSettingsComponent } from './ui/components/settings/behavior-settings/behavior-settings.component';
import { OnlineSettingsComponent } from './ui/components/settings/online-settings/online-settings.component';
import { SettingsComponent } from './ui/components/settings/settings.component';
import { SliderComponent } from './ui/components/slider/slider.component';
import { StepIndicatorComponent } from './ui/components/step-indicator/step-indicator.component';
import { ThemeSwitcherComponent } from './ui/components/theme-switcher/theme-switcher.component';
import { VolumeControlComponent } from './ui/components/volume-control/volume-control.component';
import { WelcomeComponent } from './ui/components/welcome/welcome.component';
import { WindowControlsComponent } from './ui/components/window-controls/window-controls.component';
import { CdkVirtualScrollViewportPatchDirective } from './ui/directives/cdk-virtual-scroll-viewport-patch-directive';
import { WebviewDirective } from './ui/directives/webview.directive';
import { AlbumsFilterPipe } from './ui/pipes/albums-filter.pipe';
import { FolderNamePipe } from './ui/pipes/folder-name.pipe';
import { FormatPlaybackTimePipe } from './ui/pipes/format-playback-time';
import { FormatTicksToDateTimeStringPipe } from './ui/pipes/format-ticks-to-date-time-string.pipe';
import { FormatTotalDurationPipe } from './ui/pipes/format-total-duration.pipe';
import { FormatTotalFileSizePipe } from './ui/pipes/format-total-file-size.pipe';
import { FormatTrackDurationPipe } from './ui/pipes/format-track-duration.pipe';
import { FormatTrackNumberPipe } from './ui/pipes/format-track-number.pipe';
import { GenresFilterPipe } from './ui/pipes/genres-filter.pipe';
import { ImageToFilePathPipe } from './ui/pipes/image-to-file-path.pipe';
import { PlaylistsFilterPipe } from './ui/pipes/playlists-filter';
import { SubfolderNamePipe } from './ui/pipes/subfolder-name.pipe';
import { SubfoldersFilterPipe } from './ui/pipes/subfolders-filter.pipe';
import { TracksFilterPipe } from './ui/pipes/tracks-filter.pipe';
import { ZeroToBlankPipe } from './ui/pipes/zero-to-blank.pipe';
import { ArtistsFilterPipe } from './ui/pipes/artists-filter.pipe';
import { NowPlayingNothingPlayingComponent } from './ui/components/now-playing/now-playing-nothing-playing/now-playing-nothing-playing.component';
import { SubMenuComponent } from './ui/components/sub-menu/sub-menu.component';
import { SubMenuItemComponent } from './ui/components/sub-menu/sub-menu-item/sub-menu-item.component';
import { MetroPageContainerComponent } from './ui/components/metro-page-container/metro-page-container.component';
import { MetroPageComponent } from './ui/components/metro-page-container/metro-page/metro-page.component';
import { WelcomeGreetingComponent } from './ui/components/welcome/welcome-greeting/welcome-greeting.component';
import { WelcomeLanguageComponent } from './ui/components/welcome/welcome-language/welcome-language.component';
import { WelcomeAppearanceComponent } from './ui/components/welcome/welcome-appearance/welcome-appearance.component';
import { WelcomeMusicComponent } from './ui/components/welcome/welcome-music/welcome-music.component';
import { WelcomeOnlineComponent } from './ui/components/welcome/welcome-online/welcome-online.component';
import { WelcomeDoneComponent } from './ui/components/welcome/welcome-done/welcome-done.component';
import { WelcomeNavigationButtonsComponent } from './ui/components/welcome/welcome-navigation-buttons/welcome-navigation-buttons';
import { AccentButtonComponent } from './ui/components/controls/accent-button/accent-button.component';
import { TransparentButtonComponent } from './ui/components/controls/transparent-button/transparent-button.component';
import { IconTextButtonComponent } from './ui/components/controls/icon-text-button/icon-text-button.component';
import { BigIconButtonComponent } from './ui/components/controls/big-icon-button/big-icon-button.component';
import { ToggleSwitchComponent } from './ui/components/controls/toggle-switch/toggle-switch.component';
import { IconButtonComponent } from './ui/components/controls/icon-button/icon-button.component';
import { NotificationBarComponent } from './ui/components/notification-bar/notification-bar.component';
import { TextIconSecondaryButtonComponent } from './ui/components/controls/text-icon-secondary-button/text-icon-secondary-button.component';
import { CoverPlayerComponent } from './ui/components/mini-players/cover-player/cover-player.component';
import { SwitchPlayerButtonComponent } from './ui/components/switch-player-button/switch-player-button.component';
import { CoverPlayerPlaybackQueueComponent } from './ui/components/mini-players/cover-player/cover-player-playback-queue/cover-player-playback-queue.component';
import { MatBottomSheetModule } from '@angular/material/bottom-sheet';
import { CoverPlayerVolumeControlComponent } from './ui/components/mini-players/cover-player/cover-player-volume-control/cover-player-volume-control.component';
import { VolumeIconComponent } from './ui/components/volume-icon/volume-icon.component';
import { EditTracksDialogComponent } from './ui/components/dialogs/edit-tracks-dialog/edit-tracks-dialog.component';
import { InfoDialogComponent } from './ui/components/dialogs/info-dialog/info-dialog.component';
import { IterableMenuComponent } from './ui/components/common/iterable-menu.component';
import { HighlightsComponent } from './ui/components/highlights/highlights.component';
import { AlbumPlaceholderComponent } from './ui/components/highlights/album-placeholder.component';
import { EditSmartPlaylistDialogComponent } from './ui/components/dialogs/edit-smart-playlist-dialog/edit-smart-playlist-dialog.component';
import { HighlightsPlaybackPaneComponent } from './ui/components/highlights/highlights-playback-pane/highlights-playback-pane.component';
import { WindowDraggableDirective } from './ui/directives/window-draggable.directive';
import { ControlsVisibilityDirective, ControlTooltipDirective } from './ui/directives/controls-visibility.directive';
import { EditAlbumDialogComponent } from './ui/components/dialogs/edit-album-dialog/edit-album-dialog.component';
import { EditArtistDialogComponent } from './ui/components/dialogs/edit-artist-dialog/edit-artist-dialog.component';
import { APP_PROVIDERS } from './app.providers';

@NgModule({
    declarations: [
        AppComponent,
        WebviewDirective,
        WindowDraggableDirective,
        ControlsVisibilityDirective,
        ControlTooltipDirective,
        CdkVirtualScrollViewportPatchDirective,
        WelcomeComponent,
        CollectionComponent,
        WindowControlsComponent,
        LogoFullComponent,
        LogoSmallComponent,
        StepIndicatorComponent,
        ThemeSwitcherComponent,
        AddFolderComponent,
        DialogHeaderComponent,
        ConfirmationDialogComponent,
        InputDialogComponent,
        ErrorDialogComponent,
        InfoDialogComponent,
        LicenseDialogComponent,
        EditColumnsDialogComponent,
        EqualizerDialogComponent,
        ManageCollectionComponent,
        ManageMusicComponent,
        ManageRefreshComponent,
        ManageAlbumsComponent,
        LoadingComponent,
        MainMenuComponent,
        BackButtonComponent,
        SettingsComponent,
        InformationComponent,
        AppearanceSettingsComponent,
        AdvancedSettingsComponent,
        OnlineSettingsComponent,
        BehaviorSettingsComponent,
        AboutComponent,
        ComponentsComponent,
        CollectionFoldersComponent,
        CollectionPlaybackPaneComponent,
        HighlightsPlaybackPaneComponent,
        VolumeControlComponent,
        SliderComponent,
        SwitchPlayerButtonComponent,
        FolderNamePipe,
        SubfolderNamePipe,
        FormatTrackNumberPipe,
        FormatTrackDurationPipe,
        FormatTotalDurationPipe,
        FormatTotalFileSizePipe,
        FormatPlaybackTimePipe,
        ArtistsFilterPipe,
        AlbumsFilterPipe,
        GenresFilterPipe,
        TracksFilterPipe,
        SubfoldersFilterPipe,
        PlaylistsFilterPipe,
        ImageToFilePathPipe,
        ZeroToBlankPipe,
        FormatTicksToDateTimeStringPipe,
        CollectionPlaylistsComponent,
        CollectionArtistsComponent,
        CollectionAlbumsComponent,
        CollectionTracksComponent,
        CollectionGenresComponent,
        PlaybackControlsComponent,
        PlaybackSpeedControlComponent,
        CoverSizeControlComponent,
        PlaybackProgressComponent,
        PlaybackTimeComponent,
        PlaybackInformationComponent,
        PlaybackCoverArtComponent,
        TrackComponent,
        ArtistComponent,
        GenreComponent,
        TotalsComponent,
        PlaybackIndicatorComponent,
        AlbumComponent,
        ArtistBrowserComponent,
        GenreBrowserComponent,
        AlbumBrowserComponent,
        TrackBrowserComponent,
        PlaybackQueueComponent,
        NowPlayingComponent,
        HighlightsComponent,
        AlbumPlaceholderComponent,
        NowPlayingPlaybackPaneComponent,
        SearchBoxComponent,
        PlaylistFolderBrowserComponent,
        PlaylistBrowserComponent,
        PlaylistComponent,
        EditPlaylistDialogComponent,
        EditSmartPlaylistDialogComponent,
        PlaylistTrackBrowserComponent,
        RatingComponent,
        LoveComponent,
        SemanticZoomComponent,
        SemanticZoomButtonComponent,
        CollectionTracksTableComponent,
        CollectionTracksTableHeaderComponent,
        NowPlayingShowcaseComponent,
        NowPlayingArtistInfoComponent,
        NowPlayingLyricsComponent,
        PlainLyricsComponent,
        RichLyricsComponent,
        SimilarArtistComponent,
        NowPlayingNothingPlayingComponent,
        SubMenuComponent,
        SubMenuItemComponent,
        MetroPageContainerComponent,
        MetroPageComponent,
        WelcomeGreetingComponent,
        WelcomeLanguageComponent,
        WelcomeAppearanceComponent,
        WelcomeMusicComponent,
        WelcomeOnlineComponent,
        WelcomeDoneComponent,
        WelcomeNavigationButtonsComponent,
        AccentButtonComponent,
        TransparentButtonComponent,
        IconTextButtonComponent,
        BigIconButtonComponent,
        ToggleSwitchComponent,
        IconButtonComponent,
        TextIconSecondaryButtonComponent,
        NotificationBarComponent,
        CoverPlayerComponent,
        CoverPlayerPlaybackQueueComponent,
        CoverPlayerVolumeControlComponent,
        VolumeIconComponent,
        EditTracksDialogComponent,
        EditAlbumDialogComponent,
        IterableMenuComponent,
        EditArtistDialogComponent,
    ],
    bootstrap: [AppComponent],
    imports: [
        BrowserAnimationsModule,
        BrowserModule,
        MatSidenavModule,
        MatProgressSpinnerModule,
        MatFormFieldModule,
        MatInputModule,
        MatSelectModule,
        MatTooltipModule,
        MatRippleModule,
        MatDialogModule,
        MatMenuModule,
        MatDividerModule,
        MatSortModule,
        MatBottomSheetModule,
        DragDropModule,
        OverlayModule,
        HammerModule,
        FormsModule,
        ReactiveFormsModule,
        AppRoutingModule,
        AngularSplitModule,
        ScrollingModule,
        TranslateModule.forRoot({
            loader: {
                provide: TranslateLoader,
                useExisting: UserTranslations,
            },
        }),
    ],
    providers: [...APP_PROVIDERS],
})
export class AppModule {}
