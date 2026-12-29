// Original line-icon glyphs for common genres (24px grid, stroke drawn).
// Genres are matched by name (exact alias first, then a word inside the name);
// anything else gets a music note and a colour picked from the name.
// Genres with a picture (src/assets/images/genres) show it instead of the glyph.
// Close genres share an entry: rap with hip-hop, punk with rock, funk with R&B, indie with alternative,
// house and big room with electronic, reggaeton with latin.

export interface GenreIcon {
    color: string;
    svg: string;
    /** Picture shown instead of the glyph, when there is one. */
    image?: string;
}

interface GenreDef extends GenreIcon {
    name: string;
    match: string[];
}

const GENRES: GenreDef[] = [
    { name: "Pop", color: '#E8417A', svg: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>', image: 'assets/images/genres/pop.jpg', match: ["pop", "k-pop", "kpop", "j-pop", "synthpop", "dance pop", "teen pop"] },
    { name: "Rock", color: '#C2410C', svg: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>', image: 'assets/images/genres/rock.jpg', match: ["rock", "hard rock", "classic rock", "rock & roll", "rock and roll", "soft rock", "prog rock", "progressive rock", "punk", "punk & hardcore", "punk rock", "pop punk", "pop-punk", "ska"] },
    { name: "Hip-Hop", color: '#6D28D9', svg: '<rect x="3" y="8" width="18" height="12" rx="2"/><circle cx="8" cy="14" r="3"/><circle cx="16" cy="14" r="3"/><path d="M7 8V5h10v3"/>', image: 'assets/images/genres/hip-hop.jpg', match: ["hip-hop", "hip hop", "hiphop", "hip-hop/rap", "grime", "rap", "trap", "drill", "gangsta rap", "rap/hip-hop"] },
    { name: "R&B", color: '#9D174D', svg: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 5.5-7 10-7 10z"/>', image: 'assets/images/genres/rnb.jpg', match: ["r&b", "rnb", "r and b", "rhythm and blues", "r&b/soul", "contemporary r&b", "funk", "p-funk", "g-funk", "funk rock", "funky"] },
    { name: "Electronic", color: '#0E7490', svg: '<path d="M3 12h3l2-6 3 12 3-9 2 3h5"/>', image: 'assets/images/genres/edm.jpg', match: ["electronic", "electronica", "electro", "edm", "techno", "trance", "dubstep", "drum and bass", "drum & bass", "dnb", "idm", "synthwave", "house", "deep house", "funky house", "big room", "bigroom", "big room house"] },
    { name: "Dance", color: '#7C3AED', svg: '<circle cx="12" cy="14" r="7"/><path d="M12 2v5M5 14h14M12 7c-3 3-3 11 0 14M12 7c3 3 3 11 0 14"/>', image: 'assets/images/genres/dance.jpg', match: ["dance", "disco", "club", "eurodance", "dance/electronic"] },
    { name: "Alternative", color: '#475569', svg: '<path d="M12 21C6 15 4 10 5 6c2-3 12-3 14 0 1 4-1 9-7 15z"/>', image: 'assets/images/genres/alternative.jpg', match: ["alternative", "alt", "alternative rock", "alt-rock", "grunge", "emo", "new wave", "post-punk", "indie", "indie pop", "indie rock", "lo-fi", "lofi"] },
    { name: "Metal", color: '#3F3F46', svg: '<path d="M12 21c-4 0-6-3-6-6 0-4 4-6 4-10 2 2 3 4 3 6 1-1 2-2 2-3 2 2 3 4 3 7 0 3-2 6-6 6z"/>', image: 'assets/images/genres/metal.jpg', match: ["metal", "heavy metal", "death metal", "black metal", "thrash metal", "metalcore", "nu metal", "hardcore"] },
    { name: "Jazz", color: '#B45309', svg: '<path d="M14 3h4M16 3v9c0 5-3 8-6.5 8S5 18 5 15.5 7 13 8.5 13H10"/><path d="M13 7h3M13 10h3"/>', image: 'assets/images/genres/jazz.jpg', match: ["jazz", "smooth jazz", "swing", "bebop", "big band", "fusion"] },
    { name: "Blues", color: '#1D4ED8', svg: '<circle cx="8" cy="16" r="4.5"/><path d="M11 13 19 5M17 3l4 4"/>', image: 'assets/images/genres/blues.jpg', match: ["blues", "delta blues"] },
    { name: "Classical", color: '#92400E', svg: '<path d="M12 2v4M9 6c-2 1-2 4 0 5-2 1-2 5 3 7 5-2 5-6 3-7 2-1 2-4 0-5z"/><path d="M12 9v6"/>', match: ["classical", "classic", "orchestral", "opera", "baroque", "piano", "instrumental"] },
    { name: "Country", color: '#A16207', svg: '<path d="M3 15c3 3 15 3 18 0"/><path d="M7 15c0-4 1-9 5-9s5 5 5 9"/>', image: 'assets/images/genres/country.jpg', match: ["country", "americana", "bluegrass"] },
    { name: "Folk", color: '#4D7C0F', svg: '<circle cx="9" cy="15" r="5"/><circle cx="9" cy="15" r="1.8"/><path d="M13 11 20 4"/>', image: 'assets/images/genres/folk.jpg', match: ["folk", "acoustic", "celtic"] },
    { name: "Singer-Songwriter", color: '#0369A1', svg: '<path d="M20 4C12 4 7 9 7 16l-3 4M7 16c7 0 12-5 13-12M9 13l6-4"/>', image: 'assets/images/genres/singer-songwriter.jpg', match: ["singer-songwriter", "singer/songwriter", "singer songwriter", "singer - songwriter", "songwriter"] },
    { name: "Reggae", color: '#047857', svg: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>', image: 'assets/images/genres/reggae.jpg', match: ["reggae", "reggae & ska", "dancehall", "dub", "afrobeats", "afrobeat"] },
    { name: "Latin", color: '#DC2626', svg: '<ellipse cx="8" cy="8" rx="4" ry="4.5"/><ellipse cx="16" cy="9" rx="3.5" ry="4"/><path d="m9.5 12 3 8M15 13l-1 7"/>', image: 'assets/images/genres/latin.jpg', match: ["latin", "latino", "salsa", "bachata", "cumbia", "bossa nova", "samba", "flamenco", "tango", "latin pop", "reggaeton", "reggaetón", "regueton", "reguetón"] },
    { name: "Soul", color: '#7E22CE', svg: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 6a6 6 0 0 1 6 6"/>', match: ["soul", "motown", "neo soul", "neo-soul", "gospel"] },
    { name: "World", color: '#15803D', svg: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18"/>', image: 'assets/images/genres/world.jpg', match: ["world", "world music", "worldbeat"] },
    { name: "Israeli", color: '#0E7490', svg: '<path d="M12 3 19.8 16.5H4.2ZM12 21 4.2 7.5h15.6Z"/>', image: 'assets/images/genres/israeli.jpg', match: ["israeli", "israel", "hebrew", "mizrahi", "mizrachi", "israeli hip hop", "israeli hip-hop", "israeli alternative", "israeli electronic", "ישראלי", "ישראלית", "מזרחי", "מזרחית", "עברי", "עברית"] },
    { name: "Soundtrack", color: '#334155', svg: '<rect x="3" y="9" width="18" height="11" rx="1.5"/><path d="m3 9 2-5 16 1-1.5 4M8 4.5 7 9M13 5l-1 4"/>', image: 'assets/images/genres/soundtrack.jpg', match: ["soundtrack", "score", "film score", "ost", "musical", "anime", "video game", "game", "soundtracks"] },
    { name: "Comedy", color: '#A21CAF', svg: '<circle cx="12" cy="12" r="9"/><path d="M7.5 13.5h9a4.5 4.5 0 0 1-9 0ZM7.5 9.5q1.2-1.6 2.6 0M13.9 9.5q1.4-1.6 2.6 0"/>', image: 'assets/images/genres/comedy.jpg', match: ["comedy", "comedian", "stand-up", "stand up", "standup", "humor", "humour", "parody", "קומדיה", "סטנדאפ", "הומור"] },
    { name: "Christmas", color: '#0F766E', svg: '<path d="M12 6 6 13h3l-4 5h14l-4-5h3zM12 18v3M12 2v4M10 4h4"/>', image: 'assets/images/genres/christmas.jpg', match: ["christmas", "xmas", "x-mas", "holiday", "holidays", "carols", "christmas carols", "כריסמס", "חג המולד"] },
    { name: "Adult Contemporary", color: '#9F1239', svg: '<path d="M4 11h15a2 2 0 0 1 0 4H4zM6 15v6M17 15v6M7 11 17 3v8"/>', image: 'assets/images/genres/adult-contemporary.jpg', match: ["adult contemporary", "adult contemporary r&b", "ac", "hot ac", "adult pop", "easy listening"] },
    { name: "Eurovision", color: '#4338CA', svg: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>', image: 'assets/images/genres/eurovision.jpg', match: ["eurovision", "eurovision song contest", "esc", "אירוויזיון", "אירווזיון"] },
    { name: "Psychedelia", color: '#6D28D9', svg: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2"/>', image: 'assets/images/genres/psychedelia.jpg', match: ["psychedelia", "psychedelic"] },
    { name: "Ambient", color: '#0F766E', svg: '<path d="M3 9c3-3 6 3 9 0s6 3 9 0M3 15c3-3 6 3 9 0s6 3 9 0"/>', match: ["ambient", "chill", "chillout", "new age", "downtempo", "meditation", "relax", "sleep"] },
];

const FALLBACK_SVG = '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>';
const FALLBACK_COLORS = ['#0E7490', '#6D28D9', '#B45309', '#15803D', '#9D174D', '#1D4ED8', '#475569', '#C2410C'];

const exact = new Map<string, GenreDef>();
for (const g of GENRES) {
    for (const m of g.match) {
        exact.set(m, g);
    }
}

// Longer aliases first, so "indie rock" beats "rock".
const escape = (text: string): string => text.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
const words: [RegExp, GenreDef][] = [...exact.entries()]
    .filter(([alias]) => alias.length > 2)
    .sort((a, b) => b[0].length - a[0].length)
    .map(([alias, g]) => [new RegExp(`(^|[^a-z])${escape(alias)}([^a-z]|$)`), g]);

function normalize(name: string): string {
    return (name ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function hash(text: string): number {
    let h = 0;
    for (let i = 0; i < text.length; i++) {
        h = (h * 31 + text.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
}

/** The picture is this genre's own, not that of a genre it's close to. */
export function hasOwnPicture(name: string): boolean {
    const hit = exact.get(normalize(name));
    return hit?.image !== undefined && (normalize(hit.name) === normalize(name) || hit.name === 'Alternative');
}

export function genreColor(name: string): string {
    return genreIcon(name).color;
}

export function genreIcon(name: string): GenreIcon {
    const key = normalize(name);
    const hit = exact.get(key);
    if (hit) {
        return hit;
    }
    for (const [pattern, g] of words) {
        if (pattern.test(key)) {
            return g;
        }
    }
    return { color: FALLBACK_COLORS[hash(key) % FALLBACK_COLORS.length], svg: FALLBACK_SVG };
}

/** Genres without a place in the tree: a question mark. */
export const NOT_PLACED_STYLE: Record<string, string> = glyphStyle('#5F5F66', '<path d="M9 9a3 3 0 1 1 4.6 2.5c-1 .7-1.6 1.2-1.6 2.5M12 17.5v.1"/>');

function glyphStyle(color: string, glyph: string): Record<string, string> {
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" ' +
        `stroke-linecap="round" stroke-linejoin="round">${glyph}</svg>`;
    return {
        'background-image': `url("data:image/svg+xml,${encodeURIComponent(svg)}"), linear-gradient(140deg, ${color}, color-mix(in srgb, ${color} 60%, #000))`,
        'background-repeat': 'no-repeat',
        'background-position': 'center',
        'background-size': '55% 55%, 100% 100%',
    };
}

const styleCache = new Map<string, Record<string, string>>();

/** Inline style for a genre thumbnail: its picture, or a colour gradient plus the white glyph. */
export function genreIconStyle(name: string): Record<string, string> {
    const key = normalize(name);
    let style = styleCache.get(key);
    if (!style) {
        const icon = genreIcon(name);
        if (icon.image) {
            style = {
                'background-image': `url("${icon.image}"), linear-gradient(140deg, ${icon.color}, color-mix(in srgb, ${icon.color} 60%, #000))`,
                'background-repeat': 'no-repeat',
                'background-position': 'center',
                'background-size': 'cover, 100% 100%',
            };
            styleCache.set(key, style);
            return style;
        }
        style = glyphStyle(icon.color, icon.svg);
        styleCache.set(key, style);
    }
    return style;
}
