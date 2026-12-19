import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { TrackRecord } from './types';

const run = promisify(execFile);

/** rclone remote whose root is the "Spotfly" folder (see the workflow). */
const REMOTE = process.env.DRIVE_REMOTE || 'spotfly:mp3';

export interface DriveFile {
  id: string;
  /** "Artist - Album/01 - Title.mp3" */
  path: string;
  size: number;
}

async function rclone(args: string[]): Promise<string> {
  const { stdout } = await run('rclone', [...args, '--retries', '5', '--tpslimit', '8'], {
    maxBuffer: 256 * 1024 * 1024,
  });
  return stdout;
}

export async function listDrive(folder = ''): Promise<DriveFile[]> {
  const out = await rclone([
    'lsjson', folder ? `${REMOTE}/${folder}` : REMOTE,
    '-R', '--files-only', '--no-modtime', '--no-mimetype', '--fast-list',
  ]);
  return (JSON.parse(out) as Array<{ ID: string; Path: string; Size: number }>).map((f) => ({
    id: f.ID,
    path: folder ? `${folder}/${f.Path}` : f.Path,
    size: f.Size,
  }));
}

/** Copies a local tree into Drive. Never deletes anything there. */
export async function uploadTree(localDir: string): Promise<void> {
  await rclone(['copy', localDir, REMOTE, '--transfers', '4', '--no-traverse']);
}

// ── File names ──────────────────────────────────────────────────────────────

/** A name that is safe on Drive, Windows and Linux, at most `maxBytes` long. */
export function cleanName(text: string, maxBytes = 90): string {
  let s = text
    .normalize('NFC')
    .replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e]/g, '')
    .replace(/\s*[/\\|]\s*/g, '-')
    .replace(/:/g, ' -')
    .replace(/"/g, "'")
    .replace(/[<>?*]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[ .]+|[ .]+$/g, '');
  while (Buffer.byteLength(s) > maxBytes) s = [...s].slice(0, -1).join('');
  return s.replace(/^[ .]+|[ .]+$/g, '') || 'Sem nome';
}

/** Chooses where each new track goes, following the folders that already exist. */
export class Shelf {
  private folderOfAlbum = new Map<string, string>();
  private albumOfFolder = new Map<string, string>();
  private files = new Map<string, Set<string>>();

  constructor(files: DriveFile[], albumOfFile: Map<string, string>) {
    for (const f of files) {
      const [folder, name] = f.path.split('/');
      if (!name) continue;
      this.add(folder, name);
      const album = albumOfFile.get(f.id);
      if (album) {
        this.folderOfAlbum.set(album, folder);
        this.albumOfFolder.set(folder.toLowerCase(), album);
      }
    }
  }

  private add(folder: string, name: string) {
    if (!this.files.has(folder)) this.files.set(folder, new Set());
    this.files.get(folder)!.add(name);
  }

  hasCover(folder: string): boolean {
    return this.files.get(folder)?.has('cover.jpg') ?? false;
  }

  /** `known` holds the paths that already belong to a track of the catalogue. */
  place(track: TrackRecord, known: Set<string>): string {
    const album = track.album_id || `single-${track.artist_id}`;
    let folder = this.folderOfAlbum.get(album);
    if (!folder) {
      folder = `${cleanName(track.artist)} - ${cleanName(track.album)}`;
      const owner = this.albumOfFolder.get(folder.toLowerCase());
      if (owner && owner !== album) folder += ` (${album.replace(/\D/g, '')})`;
      this.folderOfAlbum.set(album, folder);
      this.albumOfFolder.set(folder.toLowerCase(), album);
    }
    const names = [...(this.files.get(folder) ?? [])].filter((n) => n.endsWith('.mp3'));
    const title = cleanName(track.title, 150);
    // A run that died between uploading and publishing left the file there: reuse it.
    const orphan = names.find(
      (n) => n.replace(/^\d+ - /, '') === `${title}.mp3` && !known.has(`${folder}/${n}`)
    );
    if (orphan) return `${folder}/${orphan}`;
    const next = Math.max(0, ...names.map((n) => parseInt(n, 10) || 0)) + 1;
    const name = `${String(next).padStart(2, '0')} - ${title}.mp3`;
    this.add(folder, name);
    return `${folder}/${name}`;
  }
}
