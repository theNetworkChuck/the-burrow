import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(import.meta.dir, '..', 'client/src/wall/wall-views.css'), 'utf8');

describe('the PIN card on the wall is capped at the stage, not the window', () => {
  test('the hosted PIN card and work box use the 1080 px stage and are not scroll boxes', () => {
    expect(css).toContain('.tasks-wall-hosted .tasks-pin { max-height: calc(1080px - 64px); overflow: clip; touch-action: manipulation; }');
    expect(css).toContain('.tasks-wall-hosted .tasks-overlay:has(.tasks-pin) { overflow: clip; touch-action: manipulation; }');
    expect(css).toContain('.tasks-wall-hosted .tasks-wall-work { max-height: calc(1080px - 64px); }');
  });

  test('no hosted wall rule caps a box by the window height', () => {
    const hosted = css.split('\n').filter((line) => line.startsWith('.tasks-wall-hosted'));
    expect(hosted.filter((line) => line.includes('dvh'))).toEqual([]);
  });
});
