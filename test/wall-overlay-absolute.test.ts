import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(import.meta.dir, '..', 'client/src/wall/wall-views.css'), 'utf8');

describe('the FAMILY overlays are absolute on the wall (iPad Safari hit-testing)', () => {
  test('a hosted overlay is absolute, and its pane steps aside so it covers the door', () => {
    expect(css).toContain('.tasks-wall-hosted .tasks-overlay { position: absolute; }');
    expect(css).toContain('.wall-family:has(.tasks-overlay) .wall-family-tasks { position: static; }');
  });
});
