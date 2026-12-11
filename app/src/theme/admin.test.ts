// Admin text and badge colours must meet WCAG AA (4.5:1 for text) on the fills they sit on.
import { describe, expect, it } from 'vitest';

import { AdminColors, AdminTones, contrastRatio } from './admin';

describe('admin theme contrast (WCAG AA)', () => {
  it('body text on every surface', () => {
    for (const bg of [
      AdminColors.bg,
      AdminColors.surface,
      AdminColors.surface2,
      AdminColors.surface3,
    ]) {
      expect(contrastRatio(AdminColors.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(AdminColors.textDim, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('faint text is for hints on white only', () => {
    expect(contrastRatio(AdminColors.textFaint, AdminColors.surface)).toBeGreaterThanOrEqual(3);
  });

  it('white on the accent and its strong shade', () => {
    expect(contrastRatio(AdminColors.onAccent, AdminColors.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(AdminColors.onAccent, AdminColors.accentStrong)).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it('every tone: text on its fill, and on white', () => {
    for (const [name, t] of Object.entries(AdminTones)) {
      expect(contrastRatio(t.fg, t.bg), name).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.fg, AdminColors.surface), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the accent on the page background (links, active nav)', () => {
    expect(contrastRatio(AdminColors.accent, AdminColors.bg)).toBeGreaterThanOrEqual(4.5);
  });
});
