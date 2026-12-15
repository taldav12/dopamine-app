import { Theme } from '../theme/theme';
import { ThemeAuthor } from '../theme/theme-author';
import { ThemeCoreColors } from '../theme/theme-core-colors';
import { ThemeNeutralColors } from '../theme/theme-neutral-colors';
import { ThemeOptions } from '../theme/theme-options';
import { defaultDarkColors, defaultLightColors } from './default-neutral-colors';
import { AppConfig } from '../../../../environments/environment';

// The phone app uses a lighter, brighter blue (as in its redesign mockups).
const ACCENT = AppConfig.mobile ? '#3b9bea' : '#4883e0';

/**
 * The phone app's dark look: a soft grey (#2a2a2c) instead of near-black, with raised surfaces
 * (bottom bar, sheets, menus) a step lighter and grey text bright enough to read on the cards.
 */
function useMobileGreys(colors: ThemeNeutralColors): void {
    colors.mainBackground = '#2a2a2c';
    colors.footerBackground = '#2a2a2c';
    colors.headerBackground = '#333336';
    colors.sidePaneBackground = '#333336';
    colors.dialogBackground = '#333336';
    colors.secondaryText = '#a7a7ab';
    colors.tabText = '#a7a7ab';
    colors.albumCoverBackground = '#3a3a3d';
    colors.searchBox = '#38383b';
    colors.sliderBackground = '#4a4a4e';
}

export class DopamineTheme {
    public static create(author: ThemeAuthor): Theme {
        const darkColors: ThemeNeutralColors = defaultDarkColors();
        const lightColors: ThemeNeutralColors = defaultLightColors();

        darkColors.scrollBars = ACCENT;
        if (AppConfig.mobile) useMobileGreys(darkColors);
        lightColors.scrollBars = ACCENT;

        const options: ThemeOptions = new ThemeOptions(false);

        return new Theme('Dopamine', author, new ThemeCoreColors('#6260e3', '#3fdcdd', ACCENT), darkColors, lightColors, options);
    }
}
