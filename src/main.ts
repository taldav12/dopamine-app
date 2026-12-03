import { enableProdMode, provideZoneChangeDetection } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';
import { AppModule } from './app/app.module';
import { AppConfig } from './environments/environment';

if (AppConfig.production) {
    enableProdMode();
}

async function startAsync(): Promise<void> {
    if (AppConfig.mobile) {
        const mobile = await import('./mobile/mobile-init');
        await mobile.initializeMobileAsync();
    }

    await platformBrowserDynamic().bootstrapModule(AppModule, {
        applicationProviders: [provideZoneChangeDetection()],
        preserveWhitespaces: false,
    });
}

startAsync().catch((err) => console.error(err));
