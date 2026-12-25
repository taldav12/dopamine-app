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

startAsync().catch((err) => {
    console.error(err);
    // Without its stored files the app doesn't start: say so instead of leaving the screen empty.
    const message = document.createElement('p');
    message.style.cssText = 'padding: 96px 32px; font: 16px/1.5 sans-serif; color: #888; text-align: center;';
    message.textContent = "Dopamine couldn't start. Your music and history are still there. Close the app and open it again.";
    document.body.append(message);
});
