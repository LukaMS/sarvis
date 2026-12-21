// Loads a company's article links for the company page, with a retry and a guard against a stale answer.
import { useCallback, useEffect, useRef, useState } from 'react';

import { toFriendlyError, type FriendlyError } from '../errors';
import { getCompanyArticles, type CompanyArticle } from './articles';

export interface CompanyArticlesState {
  articles: CompanyArticle[];
  error: FriendlyError | null;
  retry: () => void;
}

export function useCompanyArticles(slug: string): CompanyArticlesState {
  const [articles, setArticles] = useState<CompanyArticle[]>([]);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const n = ++request.current;
    setArticles([]);
    setError(null);
    getCompanyArticles(slug)
      .then((a) => {
        if (n === request.current) setArticles(a);
      })
      .catch((e: unknown) => {
        if (n === request.current) setError(toFriendlyError(e));
      });
  }, [slug, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { articles, error, retry };
}
