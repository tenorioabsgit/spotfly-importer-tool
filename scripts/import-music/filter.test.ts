import test from 'node:test';
import assert from 'node:assert/strict';
import { isSfxTrack } from './utils';

type Track = Parameters<typeof isSfxTrack>[0];
const inst = (title: string, extra: Track = {}): Track => ({
  title, album: title, artist: 'Someone', duration: 150, vocalInstrumental: 'instrumental', ...extra,
});

const junk: Track[] = [
  inst('Song', { artistId: 'jamendo-artist-602081' }), // blocked producer
  inst('Song', { artistId: '602081' }),
  inst('Taurus 30s'), inst('Starve The Machine 60s'), inst('Flying Kites (0:29)'),
  inst('Heavy Rock Attack - 1 minute edit'), inst('Tattoos And Rock - Full Length'),
  inst('Free Educational Music'), inst('Motivation Music Free'),
  inst('Action Hard Rock'), inst('Happy Pop Punk'),
  inst('The Lane - Ringtone'), inst('Picoteo [Backing track]'), inst('Interview Okerwelle'),
  inst('Motion', { genres: ['rock', 'jingle'] }),
  inst('EDM Festival', { genres: ['corporate'], vartags: ['commercial'] }),
  inst('City Chase', { vartags: ['advertising', 'vlog'] }),
  inst('Extreme Strategy', { duration: 30 }),
  inst('-intro-', { album: 'Rainy Days', duration: 29 }),
  inst('Whoosh', { duration: 8 }),
  inst('Rock &quot;Shadow&quot; for video'),
];
const songs: Track[] = [
  inst('Rock 70s'), inst('Jingle Bells Rock'), inst('Break the Loop'),
  inst('Talk Is Cheap'), inst('The Interview'), inst('Sounds Of Silence'),
  inst('Happy Hardcore'), inst('Dark Matter'), inst('Metal'),
  inst('Glen Esk', { album: 'Roughboys', genres: ['loop'] }),
  inst('No Bass', { album: 'Cloundike Hall', genres: ['stinger'], duration: 278 }),
  { title: 'Rainbow Stone', album: 'Ugly Army', vocalInstrumental: 'vocal', duration: 200, vartags: ['commercial', 'podcast'] },
  { title: 'The Real Monster', album: 'X', vocalInstrumental: 'vocal', duration: 200, vartags: ['soundfx'] },
  { title: 'Happy Punk Rock', album: 'Happy Punk Rock', vocalInstrumental: 'vocal', duration: 160 },
  inst('Micro song', { duration: 24 }),
];

for (const t of junk) test(`rejects ${t.title}`, () => assert.equal(isSfxTrack(t), true));
for (const t of songs) test(`keeps ${t.title}`, () => assert.equal(isSfxTrack(t), false));
