import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppRootBase } from '../app/app-root.base';

/**
 * The phone app's root. Runs the same startup as the desktop AppComponent, but without the desktop
 * window around it (playback queue drawer, etc.), so none of the desktop screens end up in the APK.
 */
@Component({
    selector: 'app-root',
    standalone: true,
    imports: [RouterOutlet],
    template: '<router-outlet></router-outlet>',
    styles: [':host { display: block; width: 100vw; height: 100vh; }'],
})
export class MobileRootComponent extends AppRootBase {}
