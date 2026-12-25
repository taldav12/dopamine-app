import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { TrackModel } from '../../app/services/track/track-model';
import { MobileLibraryService } from './mobile-library.service';
import { clampSongVolume, SONG_VOLUME_MAX, SONG_VOLUME_MIN, SONG_VOLUME_STEP, SongVolumeService } from './song-volume.service';
import { IconComponent } from './icon.component';
import { SheetDirective } from './sheet.directive';

/** Bottom sheet with a song's own volume: 50% to 200% of the song as recorded. */
@Component({
    selector: 'app-mobile-song-volume',
    standalone: true,
    imports: [IconComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet sv">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header">
                <span>Song volume</span>
                <button class="m-textbtn" (click)="close.emit()">Done</button>
            </div>
            <div class="sv__song">{{ track?.title }} · {{ artist }}</div>

            <div class="sv__value">
                <span class="sv__number" [class.is-changed]="value !== 100">{{ value }}%</span>
                <span class="sv__hint">{{ hint }}</span>
            </div>

            <div class="sv__row">
                <button class="sv__step" aria-label="Quieter" [disabled]="value <= min" (click)="setValue(value - step)">
                    <i icon="minus"></i>
                </button>
                <div class="sv__slider">
                    <label class="sv__label" for="song-volume">Song volume</label>
                    <input
                        id="song-volume"
                        type="range"
                        [style.--fill]="fill"
                        [min]="min"
                        [max]="max"
                        [step]="step"
                        [value]="value"
                        (input)="setValue(+$any($event.target).value)"
                    />
                    <span class="sv__tick" aria-hidden="true"></span>
                    <div class="sv__scale" aria-hidden="true">
                        <span>{{ min }}%</span><span class="sv__mid">100%</span><span>{{ max }}%</span>
                    </div>
                </div>
                <button class="sv__step" aria-label="Louder" [disabled]="value >= max" (click)="setValue(value + step)">
                    <i icon="plus"></i>
                </button>
            </div>

            <button class="m-pill sv__reset" [disabled]="value === 100" (click)="setValue(100)">Reset to 100%</button>
            <div class="sv__note">
                Saved for this song only. You hear the change right away, and it applies everywhere: app, lock screen and widgets.
            </div>
        </div>
    `,
    styles: [
        `
            .sv {
                padding-bottom: calc(24px + var(--m-safe-bottom, 0px));
            }
            .sv__song {
                padding: 0 16px;
                margin-top: -6px;
                font-size: 14px;
                color: var(--m-text2);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .sv__value {
                display: flex;
                align-items: baseline;
                justify-content: center;
                gap: 8px;
                margin-top: 20px;
            }
            .sv__number {
                font-size: var(--m-fs-28);
                font-weight: 600;
                font-variant-numeric: tabular-nums;
            }
            .sv__number.is-changed {
                color: var(--m-accent);
            }
            .sv__hint {
                font-size: 14px;
                color: var(--m-text2);
            }
            .sv__row {
                display: flex;
                align-items: flex-start;
                gap: 12px;
                padding: 14px 16px 0;
            }
            .sv__step {
                flex: none;
                width: 48px;
                height: 48px;
                border-radius: 50%;
                border: 1px solid rgba(127, 127, 127, 0.5);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 20px;
                color: var(--m-text);
            }
            .sv__step:disabled {
                opacity: 0.35;
            }
            .sv__slider {
                flex: 1;
                position: relative;
                padding-top: 8px;
            }
            .sv__label {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
            }
            input[type='range'] {
                -webkit-appearance: none;
                appearance: none;
                width: 100%;
                height: 28px;
                margin: 0;
                background: transparent;
            }
            /* Filled in the accent colour up to the handle. */
            input[type='range']::-webkit-slider-runnable-track {
                height: 6px;
                border-radius: 3px;
                background: linear-gradient(to right, var(--m-accent) var(--fill), rgba(127, 127, 127, 0.45) var(--fill));
            }
            input[type='range']::-webkit-slider-thumb {
                -webkit-appearance: none;
                width: 26px;
                height: 26px;
                margin-top: -10px;
                border-radius: 50%;
                background: var(--m-accent);
                border: 3px solid var(--m-raised);
            }
            /* 100% sits a third of the way along (50 to 200). */
            .sv__tick {
                position: absolute;
                left: calc(13px + (100% - 26px) / 3);
                top: 38px;
                width: 2px;
                height: 7px;
                background: var(--m-text2);
            }
            .sv__scale {
                position: relative;
                height: 18px;
                margin-top: 10px;
                font-size: 12px;
                color: var(--m-text2);
            }
            .sv__scale span:first-child {
                position: absolute;
                left: 0;
            }
            .sv__scale span:last-child {
                position: absolute;
                right: 0;
            }
            .sv__mid {
                position: absolute;
                left: calc(13px + (100% - 26px) / 3);
                transform: translateX(-50%);
            }
            .sv__reset {
                display: flex;
                margin: 18px auto 0;
            }
            .sv__reset:disabled {
                opacity: 0.4;
            }
            .sv__note {
                padding: 14px 28px 0;
                font-size: 12px;
                line-height: 1.5;
                text-align: center;
                color: var(--m-text2);
            }
        `,
    ],
})
export class MobileSongVolumeComponent implements OnChanges {
    @Input() public track?: TrackModel;
    @Output() public close: EventEmitter<void> = new EventEmitter();

    public readonly min: number = SONG_VOLUME_MIN;
    public readonly max: number = SONG_VOLUME_MAX;
    public readonly step: number = SONG_VOLUME_STEP;
    public value: number = 100;
    public artist: string = '';

    public constructor(
        private songVolumes: SongVolumeService,
        private library: MobileLibraryService,
    ) {}

    /** How far along the slider the level is, for the filled part of the track. */
    public get fill(): string {
        return `${((this.value - this.min) / (this.max - this.min)) * 100}%`;
    }

    public get hint(): string {
        if (this.value === 100) return 'as recorded';
        return this.value > 100 ? 'louder than recorded' : 'quieter than recorded';
    }

    public ngOnChanges(): void {
        this.value = this.songVolumes.get(this.track?.path);
        this.artist = this.track ? this.library.performerOf(this.track) : '';
    }

    /** Applies as you slide, so you hear it straight away. */
    public setValue(percent: number): void {
        if (!this.track) return;
        this.value = clampSongVolume(percent);
        this.songVolumes.set(this.track.path, this.value);
    }
}
