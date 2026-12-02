/**
 * Mirror a Google Photos shared album for the wall's photo card.
 *
 *   BURROW_ALBUM_URL=<the album's share link> bun run album-sync
 *
 * Reads the album's public share page, downloads each photo resized to fit
 * 1600x1200 into the album directory (BURROW_ALBUM_DIR, default an album/ folder beside
 * the database), writes manifest.json (the list the photo card cycles through)
 * and removes files no longer in the album. Videos up to ALBUM_VIDEO_MOST_MS and
 * motion photos also get an MP4 clip (720p H.264 from Google, capped at
 * CLIP_MOST_BYTES; muted on the card, with sound full screen); longer videos stay
 * a still. When ffmpeg is on the PATH, clips over SHRINK_OVER_BYTES are
 * re-encoded once to a smaller copy named <hash>-s.mp4 so they start quickly on
 * a tablet, at most SHRINK_PER_RUN a run.
 *
 * The share page is not an official API. If Google changes it, this finds zero
 * items, keeps the existing set and exits 1, so a cron job can alert, instead of
 * emptying the wall. Run it from cron (daily is plenty). It needs no other key.
 *
 * File names are hashes of the item's address and are never rewritten: a changed
 * item or a re-encoded clip gets a new name. The server relies on that to serve
 * them as immutable (server/lib/album-file.ts).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { albumDir } from '../server/lib/album-file.ts';

export const VIDEO_MOST_MS = Number(process.env.ALBUM_VIDEO_MOST_MS ?? 90_000);
export const CLIP_MOST_BYTES = 60 * 1024 * 1024;
export const SHRINK_OVER_BYTES = 5 * 1024 * 1024;
export const SHRINK_PER_RUN = 12;
const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) The Burrow album sync' };

export type AlbumPageItem = { url: string; kind: 'photo' | 'video' | 'motion'; ms: number | null };
export type ManifestItem = { file: string; type: 'photo' | 'video' | 'motion'; poster?: string };

const PHOTO_URL = /"(https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]{40,})"/;

/**
 * Each item on the share page, in order. The page's per-item data carries key
 * 76647426 for a video ([duration_ms, null, w, h, ...]) and key 146008172 for a
 * motion photo ([null, duration_ms]). Not an official API, like the rest of this.
 */
export function parseAlbumPage(page: string): AlbumPageItem[] {
  const starts = [...page.matchAll(/\["AF1Qip[A-Za-z0-9_-]+",\["https:\/\/lh3\.googleusercontent\.com\/pw\//g)].map((m) => m.index!);
  const seen = new Set<string>();
  const out: AlbumPageItem[] = [];
  starts.forEach((a, i) => {
    const chunk = page.slice(a, starts[i + 1] ?? page.length);
    const m = PHOTO_URL.exec(chunk);
    if (!m || seen.has(m[1]!)) return;
    const url = m[1]!;
    seen.add(url);
    const video = /"76647426":\[(\d+|null)/.exec(chunk);
    const motion = /"146008172":\[null,(\d+)\]/.exec(chunk);
    if (video) out.push({ url, kind: 'video', ms: video[1] === 'null' ? null : Number(video[1]) });
    else if (motion) out.push({ url, kind: 'motion', ms: Number(motion[1]) });
    else out.push({ url, kind: 'photo', ms: null });
  });
  if (out.length === 0) {
    // The plain address scan, for a page laid out without the per-item records.
    for (const m of page.matchAll(new RegExp(PHOTO_URL.source, 'g'))) {
      if (!seen.has(m[1]!)) { seen.add(m[1]!); out.push({ url: m[1]!, kind: 'photo', ms: null }); }
    }
  }
  return out;
}

const hash16 = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16);
export const isJpeg = (d: Uint8Array) => d[0] === 0xff && d[1] === 0xd8;
export const isMp4 = (d: Uint8Array) => d.length >= 8 && new TextDecoder().decode(d.slice(4, 8)) === 'ftyp';

/** The file names an item is stored under: its still, and its clip when it has one. */
export function namesFor(item: AlbumPageItem): { still: string; clip: string; small: string } {
  const h = hash16(item.url);
  // A video's still from Google carries a play button; "-no" asks for it without one (so it is a new name).
  const still = `${item.kind === 'video' ? hash16(`${item.url}#no`) : h}.jpg`;
  return { still, clip: `${h}.mp4`, small: `${h}-s.mp4` };
}

async function fetchTo(path: string, url: string, check: (d: Uint8Array) => boolean, most?: number): Promise<boolean> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(300_000) });
  if (!res.ok) return false;
  const length = Number(res.headers.get('content-length') ?? 0);
  if (most && length > most) return false;
  const data = new Uint8Array(await res.arrayBuffer());
  if ((most && data.length > most) || !check(data)) return false;
  writeFileSync(`${path}.part`, data);
  renameSync(`${path}.part`, path);
  return true;
}

/** A smaller copy of src at dst (720p at most, H.264 + AAC, moov first). True when it is smaller. */
function shrink(src: string, dst: string): boolean {
  const tmp = `${dst}.part.mp4`;
  try {
    const run = Bun.spawnSync(['nice', '-n', '19', 'ffmpeg', '-nostdin', '-v', 'error', '-y', '-i', src,
      '-vf', "scale=-2:'min(720,ih)'", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27',
      '-maxrate', '1500k', '-bufsize', '3000k', '-threads', '2',
      '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', tmp]);
    if (run.exitCode !== 0 || !existsSync(tmp) || statSync(tmp).size >= statSync(src).size) {
      rmSync(tmp, { force: true });
      return false;
    }
    renameSync(tmp, dst);
    return true;
  } catch {
    rmSync(tmp, { force: true });
    return false;
  }
}

export async function syncAlbum(albumUrl: string, out = albumDir()): Promise<string> {
  mkdirSync(out, { recursive: true });
  const page = await (await fetch(albumUrl, { headers: UA, signal: AbortSignal.timeout(60_000) })).text();
  const found = parseAlbumPage(page);
  if (!found.length) throw new Error('found 0 items on the album page; Google may have changed it. Kept the existing set.');
  const canShrink = Bun.which('ffmpeg') !== null;
  const photos: string[] = [];
  const items: ManifestItem[] = [];
  const keep = new Set<string>();
  let added = 0, clips = 0, shrunk = 0;
  for (const entry of found) {
    const { still, clip: bigClip, small } = namesFor(entry);
    const stillPath = join(out, still);
    if (!existsSync(stillPath)) {
      const ok = await fetchTo(stillPath, `${entry.url}${entry.kind === 'video' ? '=w1600-h1200-no' : '=w1600-h1200'}`, isJpeg).catch(() => false);
      if (!ok) continue; // not a JPEG (an error page or an odd item): skip it
      added++;
    }
    photos.push(still); keep.add(still);
    let item: ManifestItem = { file: still, type: 'photo' };
    if (entry.kind === 'motion' || (entry.kind === 'video' && entry.ms !== null && entry.ms <= VIDEO_MOST_MS)) {
      let clip = existsSync(join(out, small)) ? small : bigClip;
      let ok = existsSync(join(out, clip));
      // 720p H.264 (=m22), falling back to 360p (=m18). (=dv is the original, often HEVC, which most browsers cannot play.)
      for (const suffix of ['=m22', '=m18']) {
        if (ok) break;
        ok = await fetchTo(join(out, clip), entry.url + suffix, isMp4, CLIP_MOST_BYTES).catch(() => false);
        if (ok) clips++;
      }
      if (ok && canShrink && clip !== small && shrunk < SHRINK_PER_RUN && statSync(join(out, clip)).size > SHRINK_OVER_BYTES) {
        if (shrink(join(out, clip), join(out, small))) { rmSync(join(out, clip)); clip = small; shrunk++; }
      }
      if (ok) { keep.add(clip); item = { file: clip, type: entry.kind, poster: still }; }
    }
    items.push(item);
  }
  let removed = 0;
  for (const f of readdirSync(out)) {
    if ((f.endsWith('.jpg') || f.endsWith('.mp4')) && !keep.has(f)) { rmSync(join(out, f)); removed++; }
  }
  // `photos` (stills only) for simple readers; `items` adds the clips.
  writeFileSync(join(out, 'manifest.json.part'), JSON.stringify({ photos, items }));
  renameSync(join(out, 'manifest.json.part'), join(out, 'manifest.json'));
  const kinds = { photo: 0, video: 0, motion: 0 };
  for (const i of items) kinds[i.type]++;
  return `items=${items.length} photos=${kinds.photo} videos=${kinds.video} motion=${kinds.motion} stills_added=${added} clips_added=${clips} shrunk=${shrunk} removed=${removed}`;
}

if (import.meta.main) {
  const url = process.env.BURROW_ALBUM_URL?.trim();
  if (!url) {
    console.error('Set BURROW_ALBUM_URL to the Google Photos shared album link (see .env.example).');
    process.exit(2);
  }
  try {
    console.log(await syncAlbum(url));
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
}
