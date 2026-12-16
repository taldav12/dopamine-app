// Entry point of the Android build (angular.json "mobile" configurations). Bootstraps MobileAppModule
// instead of the desktop AppModule, so the desktop screens aren't bundled into the APK.
import { enableProdMode, provideZoneChangeDetection } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';
import 'reflect-metadata';
import './polyfills';
import { AppConfig } from './environments/environment';
import { MobileAppModule } from './mobile/mobile-app.module';

if (AppConfig.production) {
    enableProdMode();
}

async function startAsync(): Promise<void> {
    const mobile = await import('./mobile/mobile-init');
    await mobile.initializeMobileAsync();

    await platformBrowserDynamic().bootstrapModule(MobileAppModule, {
        applicationProviders: [provideZoneChangeDetection()],
        preserveWhitespaces: false,
    });
}

startAsync().catch((err) => console.error(err));
