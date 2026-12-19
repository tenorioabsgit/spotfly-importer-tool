import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  addTracks, followDrive, loadCatalog, loadState, publishCatalog, saveState,
} from './catalog';
import { downloadToBuffer } from './download';
import { DriveFile, listDrive, Shelf, uploadTree } from './drive';
import { fetchJamendo } from './sources/jamendo';
import { TrackRecord } from './types';
import { canAdvance, log, validateTrack } from './utils';

const DRY_RUN = process.env.DRY_RUN === '1';
const BATCH = 60; // tracks per upload + publish: what a crash can cost at most
const DOWNLOADS = 4;
const DEADLINE_MS = 45 * 60 * 1000; // stay under the workflow's timeout-minutes: 60

/** Jamendo -> "Spotfly/mp3" in Google Drive -> catalog.json on Cloudflare. */
async function main() {
  const startTime = Date.now();
  log('main', '=== Spotfly Music Import Starting ===');

  const [catalog, state, files] = await Promise.all([loadCatalog(), loadState(), listDrive()]);
  log('main', `Catalogue: ${catalog.tracks.length} tracks; Drive: ${files.length} files`);

  const source = await fetchJamendo(state);
  if (source.errors.length) log(source.sourceName, `Warnings: ${source.errors.join('; ')}`);
  const valid = source.tracks.filter(validateTrack);
  const skip = new Set([...catalog.tracks.map((t) => t.sourceId), ...state.removed]);
  const fresh = valid.filter((t) => !skip.has(t.id));
  log('main', `After dedup: ${fresh.length} new, ${valid.length - fresh.length} duplicates`);

  if (DRY_RUN) {
    for (const t of fresh.slice(0, 10)) log('main', `  - ${t.id}: "${t.title}" by ${t.artist} [${t.genre}]`);
    log('main', '[DRY RUN] Nothing written');
    return;
  }

  const shelf = new Shelf(files, new Map(catalog.tracks.map((t) => [t.id, t.albumId])));
  const trackIds = new Set(catalog.tracks.map((t) => t.id));
  const known = new Set(files.filter((f) => trackIds.has(f.id)).map((f) => f.path));
  const allFiles = new Map(files.map((f) => [f.path, f]));
  let written = 0;
  let skipped = 0;
  let stoppedEarly = false;

  for (let i = 0; i < fresh.length; i += BATCH) {
    if (Date.now() - startTime > DEADLINE_MS) {
      log('main', `Time budget reached at ${i}/${fresh.length} tracks; stopping early for a clean exit`);
      stoppedEarly = true;
      break;
    }
    const batch = fresh.slice(i, i + BATCH);
    const { placed, uploaded } = await storeBatch(batch, shelf, known);
    for (const f of uploaded) allFiles.set(f.path, f);
    skipped += batch.length - placed.length;
    if (placed.length) {
      addTracks(catalog, placed, uploaded, Date.now());
      await publishCatalog(catalog);
      written += placed.length;
      log('main', `Progress: ${written}/${fresh.length} tracks written`);
    }
  }

  // Deletions and albums dropped in Drive by hand, seen in the listing made at the start.
  const before = catalog.tracks.length;
  const gone = followDrive(catalog, [...allFiles.values()], Date.now());
  if (gone.length || catalog.tracks.length !== before) await publishCatalog(catalog);

  // The search position only moves on when nothing was left behind; otherwise the next run
  // fetches the same pages again and the dedup above skips what is already stored.
  const advance = canAdvance({ stoppedEarly, serverFailures: 0, sourceErrors: source.errors.length });
  await saveState({
    ...(advance && source.next ? source.next : state),
    removed: [...new Set([...state.removed, ...gone])],
    lastRun: new Date().toISOString(),
  });
  log('main', advance ? 'Search position saved' : `Search position kept: stoppedEarly=${stoppedEarly}`);
  log('main', `Total new tracks written: ${written} (${skipped} could not be downloaded)`);
  log('main', `Completed in ${((Date.now() - startTime) / 1000).toFixed(1)}s`);
}

/** Downloads a batch from the source and puts it in Drive. A Drive failure throws. */
async function storeBatch(batch: TrackRecord[], shelf: Shelf, known: Set<string>) {
  const dir = await mkdtemp(path.join(tmpdir(), 'spotfly-'));
  const placed: Array<{ track: TrackRecord; path: string }> = [];
  const covers = new Map<string, string>();
  try {
    const queue = [...batch];
    const worker = async () => {
      for (let track = queue.shift(); track; track = queue.shift()) {
        const audio = await downloadToBuffer(track.audio_url, 60000);
        if (!audio) {
          log('main', `WARN: could not download ${track.id}, skipping`);
          continue;
        }
        const file = shelf.place(track, known);
        known.add(file);
        const folder = file.split('/')[0];
        await mkdir(path.join(dir, folder), { recursive: true });
        await writeFile(path.join(dir, file), audio.buffer);
        placed.push({ track, path: file });
        if (track.artwork && !covers.has(folder) && !shelf.hasCover(folder)) {
          covers.set(folder, track.artwork);
          const cover = await downloadToBuffer(track.artwork, 15000);
          if (cover) await writeFile(path.join(dir, folder, 'cover.jpg'), cover.buffer);
          else covers.delete(folder);
        }
      }
    };
    await Promise.all(Array.from({ length: DOWNLOADS }, worker));
    const uploaded: DriveFile[] = [];
    if (placed.length) {
      await uploadTree(dir);
      for (const folder of new Set(placed.map((p) => p.path.split('/')[0]))) {
        uploaded.push(...(await listDrive(folder)));
      }
    }
    return { placed, uploaded };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
