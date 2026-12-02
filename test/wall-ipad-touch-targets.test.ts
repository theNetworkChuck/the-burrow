import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8');

describe('wall controls reach 44 pt on an iPad (84 stage px at a scale of about .53)', () => {
  test('the FAMILY, HOUSE and timer controls measured under 44 pt grow to 84 px', () => {
    const views = read('client/src/wall/wall-views.css');
    expect(views).toContain('.tasks-wall-hosted .tasks-who.btn, .tasks-wall-hosted .tasks-tap.btn { min-height: 84px; }');
    expect(views).toContain('.tasks-wall-hosted .tasks-ground-button.btn { min-width: 84px; min-height: 84px;');
    expect(views).toContain('.app.panel.wall button { touch-action: manipulation; }');
    const timer = read('client/src/wall/timer-start/wall-timer-start.css');
    expect(timer).toContain('.wall-ts-close { min-height: 84px; }');
    expect(timer).toMatch(/\.wall-ts-right \.wall-kit-pad-key \{ height: 84px;/);
    expect(read('client/src/screens/tasks-wall-list.css')).toContain('.tasks-wall-hosted .twl-other.btn { min-height: 96px; }');
  });
});
