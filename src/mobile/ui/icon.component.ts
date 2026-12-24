import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { IconName, ICONS } from './icons';

/** An icon as big as the text around it, in its color: `<i icon="play"></i>`. */
@Component({
    selector: 'i[icon]',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'm-i', 'aria-hidden': 'true' },
    template: `<svg viewBox="0 -960 960 960"><path [attr.d]="path" /></svg>`,
})
export class IconComponent {
    @Input({ required: true }) public icon!: IconName;

    public get path(): string {
        return ICONS[this.icon];
    }
}
