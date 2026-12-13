import { describe, expect, it } from 'vitest';

import { SCAN_COOLDOWN_MS, shouldLookUp } from './scanGate';

describe('shouldLookUp', () => {
  it('accepts the first code', () => {
    expect(shouldLookUp(null, '4006381333931', 0)).toBe(true);
  });
  it('ignores an empty code', () => {
    expect(shouldLookUp(null, '  ', 0)).toBe(false);
  });
  it('ignores the same code inside the cool-down', () => {
    expect(shouldLookUp({ code: '4006381333931', at: 1000 }, '4006381333931', 1500)).toBe(false);
    expect(
      shouldLookUp(
        { code: '4006381333931', at: 1000 },
        ' 4006381333931 ',
        1000 + SCAN_COOLDOWN_MS - 1,
      ),
    ).toBe(false);
  });
  it('accepts the same code after the cool-down', () => {
    expect(
      shouldLookUp({ code: '4006381333931', at: 1000 }, '4006381333931', 1000 + SCAN_COOLDOWN_MS),
    ).toBe(true);
  });
  it('accepts a different code at once', () => {
    expect(shouldLookUp({ code: '4006381333931', at: 1000 }, '5000112637922', 1001)).toBe(true);
  });
});
