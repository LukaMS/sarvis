// Vite's `?raw` import, used by rubric.test.ts to read docs/catalog/RUBRIC.md.
declare module '*.md?raw' {
  const text: string;
  export default text;
}
