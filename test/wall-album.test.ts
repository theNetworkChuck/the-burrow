/**
 * The mirrored Google Photos album: the sync's page reader (tools/album-sync.ts),
 * the manifest the wall reads (client/src/wall/album.ts), and the wall-only,
 * immutable, byte-ranged file server (server/lib/album-file.ts).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { albumItems } from '../client/src/wall/album.ts';
import { swipeWay } from '../client/src/wall/kit/swipe.ts';
import { albumFile, albumFileName, byteRange } from '../server/lib/album-file.ts';
import { namesFor, parseAlbumPage } from '../tools/album-sync.ts';

const WALL = '127.0.0.1';
const NETS = '127.0.0.1,::1';
const get = (path: string, headers: Record<string, string> = {}) => new Request(`http://burrow.local${path}`, { headers });

describe('the album files', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'burrow-album-'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '0123456789abcdef.mp4'), new Uint8Array(1000).map((_, i) => i % 256));
    writeFileSync(join(dir, 'manifest.json'), '{"photos":[]}');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('only hash-named photos and clips are album files', () => {
    expect(albumFileName('/album/0123456789abcdef.mp4')).toEqual({ name: '0123456789abcdef.mp4', type: 'video/mp4' });
    expect(albumFileName('/album/0123456789abcdef-s.mp4')?.type).toBe('video/mp4');
    expect(albumFileName('/album/0123456789abcdef.jpg')?.type).toBe('image/jpeg');
    expect(albumFileName('/album/manifest.json')).toBeNull();
    expect(albumFileName('/album/../../etc/passwd')).toBeNull();
  });

  test('byte ranges', () => {
    expect(byteRange(null, 1000)).toBeNull();
    expect(byteRange('bytes=0-1', 1000)).toEqual([0, 1]);
    expect(byteRange('bytes=900-', 1000)).toEqual([900, 999]);
    expect(byteRange('bytes=-100', 1000)).toEqual([900, 999]);
    expect(byteRange('bytes=0-5000', 1000)).toEqual([0, 999]);
    expect(byteRange('bytes=2000-', 1000)).toBe('bad');
    expect(byteRange('bytes=1-2,5-6', 1000)).toBe('bad');
  });

  test('a clip is served immutable, whole or by range', async () => {
    const whole = albumFile(get('/album/0123456789abcdef.mp4'), '/album/0123456789abcdef.mp4', WALL, dir, NETS)!;
    expect(whole.status).toBe(200);
    expect(whole.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    expect(whole.headers.get('content-type')).toBe('video/mp4');
    expect((await whole.arrayBuffer()).byteLength).toBe(1000);
    const part = albumFile(get('/album/0123456789abcdef.mp4', { range: 'bytes=10-19' }), '/album/0123456789abcdef.mp4', WALL, dir, NETS)!;
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 10-19/1000');
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    const bad = albumFile(get('/album/0123456789abcdef.mp4', { range: 'bytes=5000-' }), '/album/0123456789abcdef.mp4', WALL, dir, NETS)!;
    expect(bad.status).toBe(416);
    expect(albumFile(get('/album/fedcba9876543210.mp4'), '/album/fedcba9876543210.mp4', WALL, dir, NETS)!.status).toBe(404);
  });

  test('the manifest is no-cache; other paths are left to the static server', async () => {
    const manifest = albumFile(get('/album/manifest.json'), '/album/manifest.json', WALL, dir, NETS)!;
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get('cache-control')).toBe('no-cache');
    expect(await manifest.json()).toEqual({ photos: [] });
    expect(albumFile(get('/assets/app.js'), '/assets/app.js', WALL, dir, NETS)).toBeNull();
    expect(albumFile(get('/albums'), '/albums', WALL, dir, NETS)).toBeNull();
  });

  test('only the wall reads the album: another address or a proxied request gets a 404', () => {
    expect(albumFile(get('/album/manifest.json'), '/album/manifest.json', '198.51.100.7', dir, NETS)!.status).toBe(404);
    expect(albumFile(get('/album/0123456789abcdef.mp4'), '/album/0123456789abcdef.mp4', '198.51.100.7', dir, NETS)!.status).toBe(404);
    const proxied = get('/album/manifest.json', { 'x-forwarded-for': '198.51.100.7' });
    expect(albumFile(proxied, '/album/manifest.json', WALL, dir, NETS)!.status).toBe(404);
  });

  test('with no album mirrored, the manifest is a 404 and the card keeps its fallback', () => {
    const empty = mkdtempSync(join(tmpdir(), 'burrow-album-none-'));
    try {
      expect(albumFile(get('/album/manifest.json'), '/album/manifest.json', WALL, empty, NETS)!.status).toBe(404);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('the manifest the wall reads', () => {
  test('typed items become wall addresses; malformed entries are skipped', () => {
    expect(albumItems({
      items: [
        { file: 'aaaaaaaaaaaaaaaa.jpg', type: 'photo' },
        { file: 'bbbbbbbbbbbbbbbb.mp4', type: 'video', poster: 'cccccccccccccccc.jpg' },
        { file: 'dddddddddddddddd.mp4', type: 'motion' },
        { file: '../escape.jpg', type: 'photo' },
        { file: 'eeeeeeeeeeeeeeee.mov', type: 'video' },
        { nope: true },
      ],
    })).toEqual([
      { src: '/album/aaaaaaaaaaaaaaaa.jpg', type: 'photo' },
      { src: '/album/bbbbbbbbbbbbbbbb.mp4', type: 'video', poster: '/album/cccccccccccccccc.jpg' },
      { src: '/album/dddddddddddddddd.mp4', type: 'motion' },
    ]);
    expect(albumItems({ photos: ['aaaaaaaaaaaaaaaa.jpg', 7] })).toEqual([{ src: '/album/aaaaaaaaaaaaaaaa.jpg', type: 'photo' }]);
    expect(albumItems({})).toEqual([]);
  });

  test('a swipe is a quick, clear sideways move; anything less stays a tap', () => {
    expect(swipeWay(-200, 10, 200, 1)).toBe(1);
    expect(swipeWay(200, 10, 200, 1)).toBe(-1);
    expect(swipeWay(-60, 0, 200, 1)).toBeNull();
    expect(swipeWay(-200, 180, 200, 1)).toBeNull();
    expect(swipeWay(-200, 0, 2000, 1)).toBeNull();
  });
});

describe('the sync reads the share page', () => {
  const url = (n: string) => `https://lh3.googleusercontent.com/pw/${n.repeat(44)}`;
  const page = [
    `["AF1QipAAA",["${url('a')}",1600,1200],"x"]`,
    `["AF1QipBBB",["${url('b')}",1600,1200],{"76647426":[12000,null,1280,720]}]`,
    `["AF1QipCCC",["${url('c')}",1600,1200],{"146008172":[null,1500]}]`,
    `["AF1QipDDD",["${url('a')}",1600,1200]]`,
  ].join(',');

  test('photos, videos with their length and motion photos, each once', () => {
    expect(parseAlbumPage(page)).toEqual([
      { url: url('a'), kind: 'photo', ms: null },
      { url: url('b'), kind: 'video', ms: 12000 },
      { url: url('c'), kind: 'motion', ms: 1500 },
    ]);
  });

  test('a page without per-item records falls back to the plain address scan; an empty page finds nothing', () => {
    expect(parseAlbumPage(`<img src="${url('e')}">`).map((i) => i.kind)).toEqual(['photo']);
    expect(parseAlbumPage('<html></html>')).toEqual([]);
  });

  test('file names are stable hashes the server accepts', () => {
    const [photo, video] = parseAlbumPage(page);
    const a = namesFor(photo!), b = namesFor(video!);
    expect(namesFor(photo!)).toEqual(a);
    for (const name of [a.still, a.clip, a.small, b.still]) expect(albumFileName(`/album/${name}`)).not.toBeNull();
    // A video's still is a different name from its clip's hash (the still without Google's play button).
    expect(b.still.slice(0, 16)).not.toBe(b.clip.slice(0, 16));
  });
});
