import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { ApplicationBase } from '../app/common/io/application.base';
import { WindowSize } from '../app/common/io/window-size';

const GLOBALS: Record<string, unknown> = { isMacOS: false, windowHasFrame: true, fileQueue: [], isMobile: true };

@Injectable()
export class MobileApplication implements ApplicationBase {
    private fullScreenChanged: Subject<boolean> = new Subject();
    public fullScreenChanged$: Observable<boolean> = this.fullScreenChanged.asObservable();

    public getGlobal(name: string): unknown {
        return GLOBALS[name];
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    public getCurrentWindow(): any {
        return { on() {}, isMaximized: () => false, isFullScreen: () => false, setFullScreen() {} };
    }

    public getWindowSize(): WindowSize {
        return new WindowSize(window.innerWidth, window.innerHeight);
    }

    public getParameters(): string[] {
        return [];
    }

    public isFullScreen(): boolean {
        return false;
    }
}
