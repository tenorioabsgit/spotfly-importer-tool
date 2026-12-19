import test from 'node:test';
import assert from 'node:assert/strict';
import { addTracks, Catalog, followDrive, summarize } from './catalog';
import { cleanName, DriveFile, Shelf } from './drive';
import { TrackRecord } from './types';

const track = (n: number, o: Partial<TrackRecord> = {}): TrackRecord => ({
  id: `jamendo-${n}`, title: `Song ${n}`, artist: 'Ana', artist_id: 'jamendo-artist-1', album: 'Um',
  album_id: 'jamendo-album-7', duration: 200, artwork: 'http://x', audio_url: 'http://x', is_local: false,
  genre: 'rock', license: 'cc', source: 'jamendo', ...o,
});
const file = (id: string, path: string): DriveFile => ({ id, path, size: 5 });
const empty = (): Catalog => ({ generatedAt: '', artists: [], albums: [], tracks: [] });
const base = () => {
  const catalog = empty();
  const files = [file('c', 'Ana - Um/cover.jpg'), file('d1', 'Ana - Um/01 - Song 1.mp3'), file('d2', 'Ana - Um/02 - Song 2.mp3')];
  addTracks(catalog, [
    { track: track(1), path: files[1].path }, { track: track(2), path: files[2].path },
  ], files, 1000);
  return { catalog, files };
};
const shelfOf = ({ catalog, files }: ReturnType<typeof base>) =>
  new Shelf(files, new Map(catalog.tracks.map((t) => [t.id, t.albumId])));
const known = new Set(['Ana - Um/01 - Song 1.mp3', 'Ana - Um/02 - Song 2.mp3']);

test('names are safe', () => {
  assert.equal(cleanName('AC/DC: "Live"?'), "AC-DC - 'Live'");
  assert.equal(cleanName('...'), 'Sem nome');
  assert.ok(Buffer.byteLength(cleanName('é'.repeat(200))) <= 90);
});

test('a new track joins the folder of its album, with the next number', () => {
  const shelf = shelfOf(base());
  assert.equal(shelf.place(track(3), known), 'Ana - Um/03 - Song 3.mp3');
  assert.equal(shelf.place(track(4), known), 'Ana - Um/04 - Song 4.mp3');
  assert.equal(shelf.hasCover('Ana - Um'), true);
});

test('another album with the same name gets its own folder', () => {
  const shelf = shelfOf(base());
  assert.equal(shelf.place(track(5, { album_id: 'jamendo-album-8' }), known), 'Ana - Um (8)/01 - Song 5.mp3');
});

test('a file left by a run that died is reused, not duplicated', () => {
  const b = base();
  b.files.push(file('d3', 'Ana - Um/03 - Song 3.mp3'));
  assert.equal(shelfOf(b).place(track(3), known), 'Ana - Um/03 - Song 3.mp3');
});

test('two tracks with the same title stay apart', () => {
  const shelf = shelfOf(base());
  const taken = new Set(known);
  const first = shelf.place(track(3, { title: 'Same' }), taken);
  taken.add(first);
  assert.notEqual(shelf.place(track(4, { title: 'Same' }), taken), first);
});

test('the catalogue points to Drive', () => {
  const { catalog } = base();
  assert.equal(catalog.albums[0].trackCount, 2);
  assert.equal(catalog.albums[0].artwork, 'https://lh3.googleusercontent.com/d/c');
  assert.equal(catalog.artists[0].albumCount, 1);
  assert.deepEqual(catalog.tracks.map((t) => [t.id, t.sourceId, t.trackNumber]), [['d1', 'jamendo-1', 1], ['d2', 'jamendo-2', 2]]);
  assert.equal(summarize(catalog).recent[0].artist, 'Ana');
  assert.throws(() => addTracks(catalog, [{ track: track(9), path: 'x/01 - y.mp3' }], [], 1), /not found in Drive/);
});

test('deleting a file in Drive removes the track and remembers it', () => {
  const { catalog, files } = base();
  const gone = followDrive(catalog, files.filter((f) => f.id !== 'd1'), 2000);
  assert.deepEqual(gone, ['jamendo-1']);
  assert.equal(catalog.tracks.length, 1);
  assert.equal(catalog.albums[0].trackCount, 1);
});

test('a folder dropped in Drive enters the catalogue', () => {
  const { catalog, files } = base();
  files.push(file('m1', 'Beto - Ao Vivo - 1999/01 - Oi.mp3'), file('mc', 'Beto - Ao Vivo - 1999/cover.jpg'));
  assert.deepEqual(followDrive(catalog, files, 2000), []);
  const t = catalog.tracks.find((x) => x.id === 'm1')!;
  const album = catalog.albums.find((a) => a.id === t.albumId)!;
  assert.deepEqual([t.title, t.sourceId, album.title, album.artist, album.trackCount], ['Oi', 'drive-m1', 'Ao Vivo - 1999', 'Beto', 1]);
  assert.match(album.artwork, /\/d\/mc$/);
  followDrive(catalog, files, 3000);
  assert.equal(catalog.tracks.length, 3, 'running again adds nothing');
});

test('a broken listing does not empty the catalogue', () => {
  const catalog = empty();
  const files = Array.from({ length: 200 }, (_, i) => file(`f${i}`, `Ana - Um/${i + 1} - Song ${i}.mp3`));
  addTracks(catalog, files.map((f, i) => ({ track: track(i), path: f.path })), files, 1);
  assert.throws(() => followDrive(catalog, [], 2), /refusing/);
  assert.equal(catalog.tracks.length, 200);
});
