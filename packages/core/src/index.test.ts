import { describe, expect, it } from 'vitest';

import { APP_NAME, RUBRIC_VERSION, rollUp } from './index.ts';

describe('core', () => {
  it('exports the app name', () => {
    expect(APP_NAME).toBe('Sarvis');
  });

  it('exports the score logic (P7.33)', () => {
    expect(RUBRIC_VERSION).toBe('v2');
    expect(typeof rollUp).toBe('function');
  });
});
