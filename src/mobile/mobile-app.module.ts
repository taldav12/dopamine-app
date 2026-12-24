import { NgModule } from '@angular/core';
import { MatDialogModule } from '@angular/material/dialog';
import { BrowserModule, REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { RouterModule, Routes } from '@angular/router';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { APP_PROVIDERS } from '../app/app.providers';
import { UserTranslations } from '../app/services/translator/user-translations';
import { LoadingComponent } from '../app/ui/components/loading/loading.component';
import { MobileRootComponent } from './mobile-root.component';
import { MobileShellComponent } from './ui/mobile-shell.component';

// The phone app only ever shows the loading screen and then the phone UI. Any other place the shared
// navigation code asks for (collection, now playing, settings...) belongs to the phone UI.
const routes: Routes = [
    { path: 'loading', component: LoadingComponent },
    { path: 'mobile', component: MobileShellComponent },
    { path: '**', redirectTo: 'mobile' },
];

/**
 * Root module of the Android build. Same services as the desktop AppModule, but none of the
 * desktop screens, so they're left out of the APK.
 */
@NgModule({
    imports: [
        BrowserModule,
        BrowserAnimationsModule,
        MatDialogModule,
        MobileRootComponent,
        RouterModule.forRoot(routes, { useHash: true }),
        TranslateModule.forRoot({
            loader: {
                provide: TranslateLoader,
                useExisting: UserTranslations,
            },
        }),
    ],
    providers: [
        ...APP_PROVIDERS,
        // A closing sheet slides out as a copy after its component is gone, so its styles have to stay.
        { provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false },
    ],
    bootstrap: [MobileRootComponent],
})
export class MobileAppModule {}
