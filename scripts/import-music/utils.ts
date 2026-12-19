import { BLOCKED_ARTISTS } from './blockedArtists';
import { TrackRecord } from './types';

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function sanitizeTrack(
  partial: Partial<TrackRecord> & { id: string; audio_url: string }
): TrackRecord {
  return {
    id: partial.id,
    title: partial.title || 'Unknown Title',
    artist: partial.artist || 'Unknown Artist',
    artist_id: partial.artist_id || '',
    album: partial.album || 'Singles',
    album_id: partial.album_id || '',
    duration: partial.duration || 0,
    artwork: partial.artwork || '',
    audio_url: partial.audio_url,
    is_local: false,
    genre: partial.genre || 'Other',
    license: partial.license || 'Creative Commons',
    source: 'jamendo',
  };
}

export function validateTrack(track: TrackRecord): boolean {
  if (!track.id || track.id.length > 128) return false;
  if (!track.audio_url || !track.audio_url.startsWith('http')) return false;
  if (!track.title) return false;
  if (!track.artwork || !track.artwork.startsWith('http')) return false;
  return true;
}

// ── SFX / production-music detection ────────────────────────────────────────
// Jamendo's catalog mixes real songs with stock/production music (jingles,
// logos, loops, "beds", "Upbeat Motivational Corporate Rock" for videos…).
// Only real songs should be imported.

const normTag = (s: string) => s.toLowerCase().replace(/[\s_-]/g, '');

// Tags that mean "not a song" on a short or standalone track without vocals.
const HARD_TAGS = new Set([
  'logo', 'logos', 'stinger', 'jingle', 'jingles', 'productionmusic', 'musicbed',
  'kidsquirky', 'sfx', 'soundeffect', 'soundeffects', 'soundfx', 'foley',
  'royaltyfree', 'stockmusic', 'ringtone', 'corporate',
]);

// Bands also use these ("podcast", "commercial"...), so it takes two of them on an
// instrumental published as a standalone single, the way stock libraries publish.
const SOFT_TAGS = new Set([
  'intro', 'trailer', 'production', 'loop', 'loops', 'bed', 'advertising', 'advert',
  'commercial', 'commercials', 'background', 'backgroundmusic', 'promo', 'teaser',
  'presentation', 'vlog', 'youtube', 'podcast',
]);

// Patterns that mark non-songs anywhere in the title or album.
const SFX_TEXT_PATTERNS: RegExp[] = [
  /\bsfx\b/i,
  /\bsound\s*effects?\b/i,
  /\bsound\s*fx\b/i,
  /\bfoley\b/i,
  /\bjingles?\b(?!\s*bells?)/i,        // but not "Jingle Bells (Rock Version)"
  /\blogo\b/i,
  /\bident\b/i,
  /\bstingers?\b/i,
  /\btrailer\b/i,
  /\bteaser\b/i,
  /\bloop\s*\d+\b/i,                   // "Rocking Horizon Loop 1", "Power Surge Loop1"
  /[-–(\[|]\s*(loop|bed)\b/i,          // "Rock Energy - Loop", "Rock Energy - Bed", "(Loop)"
  /\b(action|rock|corporate|cinematic|sport)\s+loop\b/i,
  /\bloop(ed)?\s+version\b/i,
  /\bmusic\s*bed\b/i,
  /\bbackground\s*(music|rock|indie|pop|metal|guitar|piano|ambient|track|energy)\b/i,
  /\bsoft\s+background\b/i,
  /\sbackground\s*$/i,                 // "Pop Punk Fun Background", "Rock Guitar Background"
  /\bpromo\s+(opener|intro|music)\b/i,
  /\bcorporate\b/i,
  /\b(advertising|advert)\b/i,
  /\bcommercial\s*(music|rock|pop|track|use)\b/i,
  /\bmotivational\b/i,
  /\b(royalty|copyright)[\s-]*free\b/i,
  /\bno\s*copyright\b/i,
  /\bstock\s*music\b/i,
  /\bproduction\s*music\b/i,
  /\bfull\s*track\b/i,                 // stock-library "(Full Track)" vs. 30s/60s cuts
  /\b\d+\s*sec(ond)?s?\b/i,            // "15 sec", "30 seconds"
  /\bshort\s*(version|edit|mix)\b/i,
  /\bfor\s+(videos?|youtube|vlogs?|presentations?|commercials?|advertising|ads|tiktok|reels?|podcasts?)\b/i,
  /\b(vlog|tiktok|podcast)\b/i,
  /\bsports?\s*(rock|music|promo|intro|background)\b/i,
  /\b(soundtracks?|music)\s+for\s+videos?\b/i,
  /\btitles?\s*begin\b/i,
  /\(\d{1,2}:\d\d\)\s*$/,               // "Flying Kites (0:29)"
  /\b\d+\s*min(ute)?s?\s+edit\b/i,
  /\bfull\s+length\b/i,
  /\b(underscore|bumper)\s+music\b/i,
  /\bcue\s+loop\b/i,
  /\bversion\s+without\s+(voices?|vocals?)\b/i,
  /\bfree\s+(\w+\s+)?music\b|\bmusic\s+(\w+\s+)?free\b/i,
  /\bringtone\b/i,
  /\bbacking\s*track\b/i,
  /\bkaraoke\b/i,
  /\bcommercial\s+sample\b/i,
  /\b[Ii]nterview\s+(with|mit|avec|con|\+|[A-Z])/,
];

// "Rock 70s", "Best of the 90s": a decade, not a cut length. "60s" can be either, so it
// only counts as a cut on a standalone instrumental ("Starve The Machine 60s").
const DECADE = /\b[5-9]0\s?s\s*$/i;
const CUT_LENGTH = /\b[1-9]\d\s?s\s*$/i;

// Vocabulary of stock titles. A standalone instrumental whose title has nothing but
// these words ("Action Hard Rock", "Happy Pop Punk") is a catalogue label, not a song name.
const GENRE_WORDS = new Set(
  ('rock metal punk pop indie grunge metalcore deathcore alternative electro electronic dubstep trap funk ' +
    'blues folk surf garage djent industrial heavy hard soft classic modern retro vintage acoustic ambient guitar ' +
    'guitars dark drum drums percussion music track song theme beat beats instrumental version full short long and the a of with for in to').split(' ')
);
const MOOD_WORDS = new Set(
  ('energy energetic upbeat uplifting motivational motivation inspiring inspirational positive epic cinematic corporate ' +
    'background happy sport sports extreme driving powerful power optimistic dramatic intense action advertising aggressive ' +
    'agressive fun summer travel racing fashion stylish stomp dirty cool melodic cheerful dynamic confident gaming workout ' +
    'fitness party vibe vibes mood anthem').split(' ')
);

function isStockLabel(title: string): boolean {
  const words = title.toLowerCase().match(/[\p{L}\d]+/gu) || [];
  const moods = words.filter((w) => MOOD_WORDS.has(w)).length;
  const genres = words.filter((w) => GENRE_WORDS.has(w)).length;
  return words.length >= 2 && moods >= 1 && genres >= 1 && moods + genres === words.length;
}

/** Jamendo returns titles with HTML entities ("&quot;", "&#039;"). */
function decode(text: string): string {
  return text
    .replace(/&#0?39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

// Mood words typical of stock-library titles. Two or more in the same title
// ("Upbeat Energetic Uplifting Fun", "Positive Epic Energetic Rock") → stock.
const STOCK_DESCRIPTORS =
  /\b(upbeat|uplifting|motivational|motivation|inspiring|inspirational|energetic|positive|epic|cinematic|corporate|background|happy|sport|sports|driving|powerful|heroic|optimistic|bright|dramatic|intense|action|advertising)\b/gi;

const SFX_ARTIST_PATTERNS: RegExp[] = [
  /\bsound\s*effect/i,
  /\bsfx\b/i,
  /\bsound\s*library/i,
  /\baudio\s*library/i,
  /\bmusic\s*library/i,
  /\bfree\s*sound/i,
  /\bzapsplat/i,
  /\bpixabay/i,
  /\bsound\s*design/i,
  /\bfoley\b/i,
  /\bstock\s*(audio|music)/i,
  /\bproduction\s*music\b/i,
  /\bcorporate\s*sounds?\b/i,
  /\bmotivational\s*studio\b/i,
  /\bbackground\s*music\b/i,
  /\broyalty[\s-]*free\b/i,
];

/**
 * Returns `true` when a track looks like a sound effect, jingle, logo,
 * stinger, loop, production bed, stock/background music or any other
 * non-song audio.
 */
export function isSfxTrack(track: {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  genres?: string[];
  vartags?: string[];
  duration?: number;
  artistId?: string;
  vocalInstrumental?: string;
}): boolean {
  if (BLOCKED_ARTISTS.has((track.artistId || '').replace('jamendo-artist-', ''))) return true;

  const title = decode(track.title || '');
  const album = decode(track.album || '');
  const instrumental = track.vocalInstrumental === 'instrumental';
  const single = title.trim().toLowerCase() === album.trim().toLowerCase();

  const tags = [track.genre || '', ...(track.genres || []), ...(track.vartags || [])]
    .map(normTag)
    .filter(Boolean);
  const hard = tags.some((t) => HARD_TAGS.has(t));
  if (hard && track.vocalInstrumental !== 'vocal' && (single || (track.duration || 0) < 120)) return true;
  const soft = new Set(tags.filter((t) => SOFT_TAGS.has(t)));
  if (instrumental && single && soft.size >= 2) return true;
  if (instrumental && single && isStockLabel(title)) return true;

  const artist = track.artist || '';
  if (SFX_ARTIST_PATTERNS.some((pat) => pat.test(artist))) return true;

  for (const text of [title, album]) {
    const sixty = /\b60\s?s\s*$/i.test(text) && !/\b(the|from|of|rock|style)\s+60\s?s\s*$/i.test(text);
    const isCut = CUT_LENGTH.test(text) && (!DECADE.test(text) || (sixty && instrumental && single));
    if (isCut || SFX_TEXT_PATTERNS.some((pat) => pat.test(text))) return true;
    const descriptors = new Set((text.match(STOCK_DESCRIPTORS) || []).map((w) => w.toLowerCase()));
    if (descriptors.size >= 2) return true;
  }

  const duration = track.duration || 0;
  if (duration > 0 && duration <= 20) return true;

  // Album intros/outros/interludes/skits are not songs on their own
  if (
    duration > 0 &&
    duration < 90 &&
    /^[\s\W\d]*(intro|outro|interlude|skit|itro|introduction|introducci[oó]n|interludio|interl[uú]dio)\b|\(skit\)/i.test(title)
  ) {
    return true;
  }
  // 30-second standalone instrumental: the standard advert cut
  if (duration >= 28 && duration <= 31 && instrumental && single) return true;

  return false;
}

// ── Rock genre detection ────────────────────────────────────────────────────
const ROCK_GENRES = new Set([
  'rock', 'metal', 'punk', 'hardcore', 'hardrock', 'hard rock',
  'progressive', 'progressive rock', 'grunge', 'alternative',
  'alternative rock', 'indie', 'indie rock', 'post-punk', 'postpunk',
  'stoner rock', 'stonerrock', 'numetal', 'nu-metal', 'nu metal',
  'metalcore', 'deathcore', 'thrash', 'thrash metal', 'death metal',
  'doom', 'doom metal', 'sludge', 'black metal', 'power metal',
  'symphonic metal', 'folk metal', 'gothic metal', 'gothic rock',
  'psychedelic rock', 'garage rock', 'blues rock', 'southern rock',
  'classic rock', 'art rock', 'math rock', 'noise rock', 'emo',
  'screamo', 'pop punk', 'skate punk', 'crust punk', 'post-rock',
  'shoegaze', 'new wave', 'industrial', 'industrial metal',
]);

export function isRockGenre(genre: string): boolean {
  if (!genre) return false;
  const lower = genre.toLowerCase().trim();
  if (ROCK_GENRES.has(lower)) return true;
  // Partial match for compound genres like "progressive metal"
  return [...ROCK_GENRES].some(rg => lower.includes(rg) || rg.includes(lower));
}

/** True when every track found in this run was handled, so the search may move on. */
export function canAdvance(run: {
  stoppedEarly: boolean;
  serverFailures: number;
  sourceErrors: number;
}): boolean {
  return !run.stoppedEarly && run.serverFailures === 0 && run.sourceErrors === 0;
}

export function log(source: string, message: string): void {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [${source}] ${message}`);
}
