import { DriveFile } from './drive';
import { TrackRecord } from './types';
import { log } from './utils';

const WORKER = process.env.CATALOG_URL || 'https://spotfly-catalog.tenorioabs.workers.dev';

export interface CatalogTrack {
  /** Google Drive file id. */
  id: string;
  /** Stable id ("jamendo-123"): likes and playlists of the app point to it. */
  sourceId: string;
  title: string;
  artistId: string;
  albumId: string;
  trackNumber: number;
  fileSize: number;
  duration: number;
  genre: string;
  license: string;
  addedAt: number;
}
interface CatalogAlbum {
  id: string; title: string; artist: string; artistId: string; artwork: string; trackCount: number;
}
interface CatalogArtist { id: string; name: string; artwork: string; albumCount: number }

export interface Catalog {
  generatedAt: string;
  artists: CatalogArtist[];
  albums: CatalogAlbum[];
  tracks: CatalogTrack[];
}

export interface ImportState {
  genreIndex: number;
  sortIndex: number;
  globalOffset: number;
  lastRun: string;
  /** Tracks whose file was deleted from Drive by hand: never import them again. */
  removed: string[];
}

async function getJson<T>(file: string): Promise<T> {
  const res = await fetch(`${WORKER}/${file}`, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error(`Could not read ${file}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function putJson(file: string, body: unknown): Promise<void> {
  const res = await fetch(`${WORKER}/${file}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${process.env.SYNC_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Could not publish ${file}: HTTP ${res.status} ${await res.text()}`);
}

export const loadCatalog = () => getJson<Catalog>('catalog.json');
export const loadState = () => getJson<ImportState>('import-state.json');
export const saveState = (state: ImportState) => putJson('import-state.json', state);

const coverUrl = (id: string) => `https://lh3.googleusercontent.com/d/${id}`;
const folderOf = (path: string) => path.split('/')[0];
const albumIdOf = (t: TrackRecord) => t.album_id || `single-${t.artist_id}`;

/** Adds freshly uploaded tracks. `files` must cover every folder in `placed`. */
export function addTracks(
  catalog: Catalog, placed: Array<{ track: TrackRecord; path: string }>, files: DriveFile[], now: number
): void {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const artists = new Map(catalog.artists.map((a) => [a.id, a]));
  const albums = new Map(catalog.albums.map((a) => [a.id, a]));
  for (const { track, path } of placed) {
    const file = byPath.get(path);
    if (!file) throw new Error(`Uploaded file not found in Drive: ${path}`);
    const cover = byPath.get(`${folderOf(path)}/cover.jpg`);
    const albumId = albumIdOf(track);
    if (!artists.has(track.artist_id)) {
      artists.set(track.artist_id, { id: track.artist_id, name: track.artist, artwork: '', albumCount: 0 });
    }
    if (!albums.has(albumId)) {
      albums.set(albumId, {
        id: albumId, title: track.album, artist: track.artist, artistId: track.artist_id,
        artwork: cover ? coverUrl(cover.id) : '', trackCount: 0,
      });
    }
    catalog.tracks.push({
      id: file.id, sourceId: track.id, title: track.title, artistId: track.artist_id, albumId,
      trackNumber: parseInt(path.split('/')[1], 10) || 0, fileSize: file.size, duration: track.duration,
      genre: track.genre, license: track.license, addedAt: now,
    });
  }
  catalog.artists = [...artists.values()];
  catalog.albums = [...albums.values()];
  recount(catalog);
}

/**
 * Makes the catalogue follow what was changed by hand in Drive: deleted files leave it,
 * and "Artist - Album/01 - Title.mp3" folders dropped there enter it.
 * Returns the ids of the tracks that left.
 */
export function followDrive(catalog: Catalog, files: DriveFile[], now: number): string[] {
  const present = new Set(files.map((f) => f.id));
  const gone = catalog.tracks.filter((t) => !present.has(t.id));
  // A broken listing must not empty the catalogue.
  if (gone.length > Math.max(50, catalog.tracks.length * 0.05)) {
    throw new Error(`${gone.length} of ${catalog.tracks.length} files missing from Drive; refusing to remove them`);
  }
  catalog.tracks = catalog.tracks.filter((t) => present.has(t.id));

  const known = new Map(catalog.tracks.map((t) => [t.id, t]));
  const albumOfFolder = new Map<string, string>();
  for (const f of files) {
    const t = known.get(f.id);
    if (t) albumOfFolder.set(folderOf(f.path), t.albumId);
  }
  const albums = new Map(catalog.albums.map((a) => [a.id, a]));
  const added = files.filter((f) => /^[^/]+\/[^/]+\.mp3$/i.test(f.path) && !known.has(f.id));
  const placed = added.map((f) => {
    const [folder, name] = f.path.split('/');
    const album = albums.get(albumOfFolder.get(folder) ?? '');
    const cut = folder.indexOf(' - ');
    const artist = album?.artist ?? (cut > 0 ? folder.slice(0, cut) : folder);
    const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const track: TrackRecord = {
      id: `drive-${f.id}`,
      title: name.replace(/\.mp3$/i, '').replace(/^\d+\s*[-.]\s*/, ''),
      artist,
      artist_id: album?.artistId ??
        catalog.artists.find((a) => slug(a.name) === slug(artist))?.id ?? `drive-artist-${slug(artist)}`,
      album: album?.title ?? (cut > 0 ? folder.slice(cut + 3) : folder),
      album_id: album?.id ?? `drive-album-${slug(folder)}`,
      duration: 0, artwork: '', audio_url: '', is_local: false, genre: '', license: '', source: 'drive',
    };
    return { track, path: f.path };
  });
  addTracks(catalog, placed, files, now);
  if (gone.length || added.length) log('catalog', `Drive changes: ${gone.length} removed, ${added.length} added by hand`);
  return gone.map((t) => t.sourceId);
}

function recount(catalog: Catalog): void {
  const perAlbum = new Map<string, number>();
  for (const t of catalog.tracks) perAlbum.set(t.albumId, (perAlbum.get(t.albumId) ?? 0) + 1);
  catalog.albums = catalog.albums.filter((a) => perAlbum.has(a.id));
  const perArtist = new Map<string, CatalogAlbum[]>();
  for (const a of catalog.albums) {
    a.trackCount = perAlbum.get(a.id)!;
    perArtist.set(a.artistId, [...(perArtist.get(a.artistId) ?? []), a]);
  }
  // Compilations: an artist can have tracks without owning an album.
  const withTracks = new Set(catalog.tracks.map((t) => t.artistId));
  catalog.artists = catalog.artists.filter((a) => withTracks.has(a.id) || perArtist.has(a.id));
  for (const a of catalog.artists) {
    const own = perArtist.get(a.id) ?? [];
    a.albumCount = own.length;
    a.artwork = a.artwork || own.find((x) => x.artwork)?.artwork || '';
  }
}

export function summarize(catalog: Catalog) {
  const artists = new Map(catalog.artists.map((a) => [a.id, a]));
  const albums = new Map(catalog.albums.map((a) => [a.id, a]));
  const recent = [...catalog.tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 20).map((t) => ({
    ...t,
    artist: artists.get(t.artistId)?.name ?? '',
    album: albums.get(t.albumId)?.title ?? '',
    artwork: albums.get(t.albumId)?.artwork ?? '',
  }));
  return {
    generatedAt: catalog.generatedAt, artists: catalog.artists.length, albums: catalog.albums.length,
    tracks: catalog.tracks.length, recent,
  };
}

export async function publishCatalog(catalog: Catalog): Promise<void> {
  catalog.generatedAt = new Date().toISOString();
  await putJson('catalog.json', catalog);
  await putJson('summary.json', summarize(catalog));
  log('catalog', `Published: ${catalog.tracks.length} tracks, ${catalog.albums.length} albums`);
}
