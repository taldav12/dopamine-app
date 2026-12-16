import { Component } from '@angular/core';
import { AppRootBase } from './app-root.base';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.scss'],
    standalone: false,
})
export class AppComponent extends AppRootBase {}
