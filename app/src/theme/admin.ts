// Admin portal theme (P5.1, D-124). Its own palette, separate from the app's M3 tokens: light, quiet and
// dense, from docs/legacy/THEME.md "Admin portal look", with the app green #173809 as the one accent.
// Web only; imported by the lazy admin chunk, never by the user app.
export const AdminColors = {
  bg: '#f7f8f7',
  surface: '#ffffff',
  surface2: '#f1f4f2',
  surface3: '#e8edea',
  border: '#e3e8e5',
  borderStrong: '#cfd7d2',
  text: '#171d1a',
  textDim: '#5f6b65',
  textFaint: '#8a948e',
  // Accent: the app's green. Strong is the pressed/hover shade, soft the tinted fill, border its outline.
  accent: '#173809',
  accentStrong: '#0d2205',
  accentSoft: '#e5eede',
  accentBorder: '#bfd1b2',
  onAccent: '#ffffff',
  danger: '#b3362a',
  dangerSoft: '#fbe9e7',
  warning: '#996515',
  warningSoft: '#fcf3e1',
  info: '#33538f',
  infoSoft: '#e8eef9',
  scrim: 'rgba(23, 29, 26, 0.45)',
} as const;

export const AdminRadius = { sm: 7, md: 10, lg: 14 } as const;

export const AdminShadow = {
  sm: '0 1px 2px rgba(23, 29, 26, 0.06)',
  md: '0 4px 12px rgba(23, 29, 26, 0.08)',
  lg: '0 16px 40px rgba(23, 29, 26, 0.18)',
} as const;

export const AdminType = {
  // Inter is not loaded; the system UI font is the fallback, as in the legacy admin.
  fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  body: { fontSize: 13.5, lineHeight: 20 },
  small: { fontSize: 12, lineHeight: 16 },
  // Table cells, buttons and tabs: the legacy admin's 13 px (td, .btn).
  cell: { fontSize: 13, lineHeight: 19 },
  h1: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
  h2: { fontSize: 15, lineHeight: 20, fontWeight: '600' as const },
  label: { fontSize: 11, lineHeight: 14, fontWeight: '600' as const, letterSpacing: 0.6 },
} as const;

export const ADMIN_SIDEBAR_WIDTH = 232;

/** Tones shared by badges, pills and banners: text colour, fill and outline. */
export type AdminTone = 'neutral' | 'accent' | 'danger' | 'warning' | 'info';

export const AdminTones: Record<AdminTone, { fg: string; bg: string; border: string }> = {
  neutral: {
    fg: AdminColors.textDim,
    bg: AdminColors.surface2,
    border: AdminColors.border,
  },
  accent: { fg: AdminColors.accent, bg: AdminColors.accentSoft, border: AdminColors.accentBorder },
  danger: { fg: AdminColors.danger, bg: AdminColors.dangerSoft, border: '#efc4bf' },
  warning: { fg: AdminColors.warning, bg: AdminColors.warningSoft, border: '#ecd7a8' },
  info: { fg: AdminColors.info, bg: AdminColors.infoSoft, border: '#c3d0ea' },
};

/** WCAG 2.x contrast ratio of two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b2] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
