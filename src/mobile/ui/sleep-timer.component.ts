import { Component, EventEmitter, OnInit, Output } from '@angular/core';
import { PlaybackService } from '../../app/services/playback/playback.service';
import { MobileSettingsStore } from './mobile-settings.store';
import {
    clampSleepMinutes,
    formatAbout,
    formatCountdown,
    formatSleepLength,
    formatStopTime,
    SLEEP_CUSTOM_MAX,
    SLEEP_CUSTOM_MIN,
    SLEEP_CUSTOM_STEP,
    SLEEP_PRESETS,
    songCount,
} from './sleep-timer';
import { SleepTimerService } from './sleep-timer.service';
import { IconComponent } from './icon.component';
import { SheetDirective } from './sheet.directive';

type Choice = number | 'custom' | 'song' | 'queue';

/** Bottom sheet to set the sleep timer, and to see and change it while it runs. */
@Component({
    selector: 'app-mobile-sleep-timer',
    standalone: true,
    imports: [IconComponent, SheetDirective],
    template: `
        <div class="m-sheet-backdrop" (click)="close.emit()"></div>
        <div class="m-sheet st" role="dialog" aria-label="Sleep timer">
            <div class="m-sheet__handle"></div>
            <div class="m-sheet__header">
                <span>Sleep timer</span>
                <button class="m-textbtn" (click)="close.emit()">Done</button>
            </div>

            @if (!timer.isOn || changing) {
                <div class="st__sub">Stop the music after</div>
                <div class="st__grid">
                    @for (m of presets; track m) {
                        <button class="st__len" [class.is-on]="choice === m" [attr.aria-pressed]="choice === m" (click)="pick(m)">
                            {{ lengthLabel(m) }}
                        </button>
                    }
                </div>

                <div class="st__ends" role="radiogroup" aria-label="Or stop at">
                    <button class="st__end" role="radio" [attr.aria-checked]="choice === 'song'" (click)="pick('song')">
                        <span class="st__radio" [class.is-on]="choice === 'song'"></span>
                        <span class="st__name">End of this song</span>
                        <span class="st__hint">{{ countdown(timer.songMsLeft) }} left</span>
                    </button>
                    <button class="st__end" role="radio" [attr.aria-checked]="choice === 'queue'" (click)="pick('queue')">
                        <span class="st__radio" [class.is-on]="choice === 'queue'"></span>
                        <span class="st__name">End of the queue</span>
                        <span class="st__hint">{{ queueHint }}</span>
                    </button>
                </div>

                <div class="st__row">
                    <button class="st__name st__customname" [class.is-on]="choice === 'custom'" (click)="pick('custom')">Custom</button>
                    <button class="st__step" aria-label="5 minutes less" [disabled]="custom <= customMin" (click)="stepCustom(-step)">
                        <i icon="minus"></i>
                    </button>
                    <span class="st__custom" [class.is-on]="choice === 'custom'">{{ custom }} min</span>
                    <button class="st__step" aria-label="5 minutes more" [disabled]="custom >= customMax" (click)="stepCustom(step)">
                        <i icon="plus"></i>
                    </button>
                </div>

                <label class="st__row st__fade" [class.is-off]="!isTimed">
                    <span class="st__name">
                        <span>Fade out</span>
                        <span class="st__note">{{
                            isTimed ? 'Lower the volume over the last minute' : 'Songs end on their own, no fade needed'
                        }}</span>
                    </span>
                    <input
                        type="checkbox"
                        class="m-switch"
                        [checked]="fade"
                        [disabled]="!isTimed"
                        (change)="setFade($any($event.target).checked)"
                    />
                </label>

                <button class="st__start" (click)="startAsync()">Start · {{ choiceLabel }}</button>
            } @else {
                <div class="st__sub">{{ runningSub }}</div>
                <div class="st__big" aria-live="polite">{{ bigText }}</div>
                <div class="st__at">{{ stopsAtText }}</div>
                <div class="st__actions">
                    @if (timer.mode === 'time') {
                        <button class="st__action" (click)="timer.addMinutesAsync(5)">+5 min</button>
                    } @else {
                        <button class="st__action" (click)="changing = true">Change</button>
                    }
                    @if (timer.mode === 'song') {
                        <button class="st__action" (click)="timer.startQueueEndAsync()">End of the queue</button>
                    } @else {
                        <button class="st__action" (click)="timer.startSongEndAsync()">End of this song</button>
                    }
                </div>
                <button class="st__off" (click)="timer.cancelAsync()">Turn off timer</button>
                <div class="st__foot">
                    Keeps counting with the screen off.
                    @if (timer.mode === 'time') {
                        <br />Add 5 minutes from the lock screen too.
                    }
                </div>
            }
        </div>
    `,
    styles: [
        `
            .st {
                /* Outlines that show on the sheet in both dark and light themes. */
                --st-outline: rgba(127, 127, 127, 0.45);
                --st-divider: rgba(127, 127, 127, 0.22);
                padding: 0 16px calc(22px + var(--m-safe-bottom, 0px));
            }
            .st .m-sheet__header {
                padding-left: 0;
                padding-right: 0;
            }
            .st__sub {
                margin-top: -6px;
                font-size: 14px;
                color: var(--m-text2);
            }
            .st__grid {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(max(30%, calc(88px * var(--m-ts))), 1fr));
                gap: 8px;
                margin-top: 14px;
            }
            .st__len {
                min-height: 48px;
                border-radius: 999px;
                border: 1px solid var(--st-outline) !important;
                font-size: 16px;
                font-weight: 500;
                color: var(--m-text);
            }
            .st__len.is-on {
                background: var(--m-accent);
                border-color: var(--m-accent) !important;
                color: var(--m-on-accent, #0b1420);
            }
            .st__ends {
                display: flex;
                flex-direction: column;
                margin-top: 8px;
            }
            .st__end {
                min-height: 48px;
                display: flex;
                align-items: center;
                gap: 12px;
                padding: 0 4px;
                text-align: left;
                font-size: 16px;
                color: var(--m-text);
            }
            .st__radio {
                width: 20px;
                height: 20px;
                flex: none;
                border-radius: 50%;
                border: 2px solid var(--m-text2);
                box-sizing: border-box;
                display: flex;
                align-items: center;
                justify-content: center;
            }
            .st__radio.is-on {
                border-color: var(--m-accent);
            }
            .st__radio.is-on::after {
                content: '';
                width: 10px;
                height: 10px;
                border-radius: 50%;
                background: var(--m-accent);
            }
            .st__name {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                text-align: left;
                font-size: 16px;
                color: var(--m-text);
            }
            .st__hint {
                font-size: 14px;
                color: var(--m-text2);
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }
            .st__row {
                display: flex;
                align-items: center;
                gap: 10px;
                min-height: 56px;
                border-top: 1px solid var(--st-divider);
            }
            .st__customname {
                align-self: stretch;
                justify-content: center;
            }
            .st__customname.is-on,
            .st__custom.is-on {
                color: var(--m-accent);
            }
            .st__step {
                width: 48px;
                height: 48px;
                flex: none;
                border-radius: 50%;
                border: 1px solid var(--st-outline) !important;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 20px;
                color: var(--m-text);
            }
            .st__step:disabled {
                opacity: 0.35;
            }
            .st__custom {
                min-width: 64px;
                text-align: center;
                font-size: 16px;
                font-weight: 500;
                font-variant-numeric: tabular-nums;
            }
            .st__note {
                font-size: 14px;
                color: var(--m-text2);
            }
            .st__fade.is-off {
                opacity: 0.45;
            }
            .st__start {
                width: 100%;
                min-height: 48px;
                margin-top: 12px;
                border-radius: 999px;
                background: var(--m-accent);
                color: var(--m-on-accent, #0b1420);
                font-size: 16px;
                font-weight: 600;
            }
            .st__big {
                margin-top: 18px;
                text-align: center;
                font-size: var(--m-fs-28);
                font-weight: 600;
                line-height: 1.2;
                color: var(--m-accent);
                font-variant-numeric: tabular-nums;
            }
            .st__at {
                margin-top: 10px;
                text-align: center;
                font-size: 14px;
                color: var(--m-text2);
            }
            .st__actions {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 8px;
                margin-top: 24px;
            }
            .st__action,
            .st__off {
                min-height: 48px;
                border-radius: 999px;
                border: 1px solid var(--st-outline) !important;
                font-size: 16px;
                color: var(--m-text);
            }
            .st__off {
                width: 100%;
                min-height: 48px;
                margin-top: 12px;
                border-radius: 999px;
                font-size: 16px;
                font-weight: 500;
            }
            .st__foot {
                margin-top: 14px;
                text-align: center;
                font-size: 12px;
                line-height: 1.5;
                color: var(--m-text2);
            }
        `,
    ],
})
export class MobileSleepTimerComponent implements OnInit {
    @Output() public close: EventEmitter<void> = new EventEmitter();

    public readonly presets: number[] = SLEEP_PRESETS;
    public readonly customMin: number = SLEEP_CUSTOM_MIN;
    public readonly customMax: number = SLEEP_CUSTOM_MAX;
    public readonly step: number = SLEEP_CUSTOM_STEP;
    public choice: Choice = 30;
    public custom: number = 25;
    public fade: boolean = true;
    /** Picking a new timer while one runs. */
    public changing: boolean = false;

    public constructor(
        public timer: SleepTimerService,
        private playback: PlaybackService,
        private settings: MobileSettingsStore,
    ) {}

    public ngOnInit(): void {
        // Starts from your last choice.
        const last = this.settings.sleepTimerChoice;
        this.choice = typeof last === 'number' && !SLEEP_PRESETS.includes(last) ? 30 : last;
        this.custom = clampSleepMinutes(this.settings.sleepTimerCustomMinutes);
        this.fade = this.settings.sleepTimerFade;
    }

    public get isTimed(): boolean {
        return this.choice !== 'song' && this.choice !== 'queue';
    }

    public get choiceLabel(): string {
        switch (this.choice) {
            case 'song':
                return 'end of song';
            case 'queue':
                return 'end of queue';
            case 'custom':
                return formatSleepLength(this.custom);
            default:
                return formatSleepLength(this.choice);
        }
    }

    public get queueHint(): string {
        const end = this.timer.queueEnd;
        return end ? songCount(end.songsAfter + 1) : '';
    }

    public get runningSub(): string {
        switch (this.timer.mode) {
            case 'time':
                return this.timer.fade ? 'Fades out over the last minute' : 'Stops without fading';
            case 'song':
                return 'Pauses when this song ends';
            default:
                return 'Pauses when the last song in the queue ends';
        }
    }

    public get bigText(): string {
        switch (this.timer.mode) {
            case 'time':
                return formatCountdown(this.timer.remainingMs);
            case 'song':
                return 'After this song';
            default:
                return 'End of queue';
        }
    }

    public get stopsAtText(): string {
        switch (this.timer.mode) {
            case 'time':
                return `Music stops at ${formatStopTime(new Date(this.timer.stopsAt))}`;
            case 'song': {
                const title = this.playback.currentTrack?.title || 'This song';
                return `${title} ends in ${formatCountdown(this.timer.songMsLeft)}`;
            }
            default: {
                const end = this.timer.queueEnd;
                if (!end) return '';
                if (end.songsAfter === 0) return 'This is the last song';
                return `${songCount(end.songsAfter + 1)} left, about ${formatAbout(end.msLeft)}`;
            }
        }
    }

    public lengthLabel(minutes: number): string {
        return formatSleepLength(minutes);
    }

    public countdown(ms: number): string {
        return formatCountdown(ms);
    }

    public pick(choice: Choice): void {
        this.choice = choice;
    }

    public stepCustom(delta: number): void {
        this.custom = clampSleepMinutes(this.custom + delta);
        this.choice = 'custom';
    }

    public setFade(on: boolean): void {
        this.fade = on;
    }

    public async startAsync(): Promise<void> {
        this.settings.sleepTimerChoice = this.choice;
        this.settings.sleepTimerCustomMinutes = this.custom;
        this.settings.sleepTimerFade = this.fade;
        if (this.choice === 'song') await this.timer.startSongEndAsync();
        else if (this.choice === 'queue') await this.timer.startQueueEndAsync();
        else await this.timer.startTimeAsync(this.choice === 'custom' ? this.custom : this.choice, this.fade);
        this.changing = false;
    }
}
