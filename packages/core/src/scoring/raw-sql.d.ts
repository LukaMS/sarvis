// Vite's `?raw` import, used by rollup-cases.test.ts to read supabase/tests/admin_score_review.sql.
declare module '*.sql?raw' {
  const text: string;
  export default text;
}
