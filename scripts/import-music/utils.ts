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

// Genre / vartag values that are NOT real songs. Checked against EVERY genre
// and vartag Jamendo returns, not just the first one.
const SFX_TAGS = new Set([
  'logo', 'logos', 'stinger', 'jingle', 'jingles', 'intro', 'trailer',
  'production', 'productionmusic', 'loop', 'loops', 'musicbed', 'bed',
  'kidsquirky', 'sfx', 'soundeffect', 'soundeffects', 'soundfx', 'foley',
  'corporate', 'advertising', 'advert', 'commercial', 'commercials',
  'background', 'backgroundmusic', 'royaltyfree', 'stockmusic', 'ringtone',
  'promo', 'teaser', 'presentation', 'vlog', 'youtube', 'podcast',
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
];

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
}): boolean {
  const tags = [track.genre || '', ...(track.genres || []), ...(track.vartags || [])]
    .map(normTag)
    .filter(Boolean);
  if (tags.some((t) => SFX_TAGS.has(t))) return true;

  const artist = track.artist || '';
  if (SFX_ARTIST_PATTERNS.some((pat) => pat.test(artist))) return true;

  const title = track.title || '';
  const album = track.album || '';
  for (const text of [title, album]) {
    if (SFX_TEXT_PATTERNS.some((pat) => pat.test(text))) return true;
    const descriptors = new Set((text.match(STOCK_DESCRIPTORS) || []).map((w) => w.toLowerCase()));
    if (descriptors.size >= 2) return true;
  }

  const duration = track.duration || 0;
  if (duration > 0 && duration <= 20) return true;

  // Album intros/outros/interludes/skits are not songs on their own
  if (duration > 0 && duration < 90 && /^\s*(intro|outro|interlude|skit|itro)\b/i.test(title)) {
    return true;
  }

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

export function log(source: string, message: string): void {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [${source}] ${message}`);
}
