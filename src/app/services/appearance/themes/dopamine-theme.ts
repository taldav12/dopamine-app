import { Theme } from '../theme/theme';
import { ThemeAuthor } from '../theme/theme-author';
import { ThemeCoreColors } from '../theme/theme-core-colors';
import { ThemeNeutralColors } from '../theme/theme-neutral-colors';
import { ThemeOptions } from '../theme/theme-options';
import { defaultDarkColors, defaultLightColors } from './default-neutral-colors';
import { AppConfig } from '../../../../environments/environment';

// The phone app uses a lighter, brighter blue (as in its redesign mockups).
const ACCENT = AppConfig.mobile ? '#3b9bea' : '#4883e0';

export class DopamineTheme {
    public static create(author: ThemeAuthor): Theme {
        const darkColors: ThemeNeutralColors = defaultDarkColors();
        const lightColors: ThemeNeutralColors = defaultLightColors();

        darkColors.scrollBars = ACCENT;
        lightColors.scrollBars = ACCENT;

        const options: ThemeOptions = new ThemeOptions(false);

        return new Theme('Dopamine', author, new ThemeCoreColors('#6260e3', '#3fdcdd', ACCENT), darkColors, lightColors, options);
    }
}
