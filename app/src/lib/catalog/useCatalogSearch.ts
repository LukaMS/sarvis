// Search state for the Search tab: debounce, a request counter so a slow answer for old text can't
// overwrite a newer one, and "load more" for products.
import { useCallback, useEffect, useRef, useState } from 'react';

import { toFriendlyError, type FriendlyError } from '../errors';
import {
  COMPANY_PREVIEW_SIZE,
  SEARCH_PAGE_SIZE,
  isSearchable,
  searchCompanies,
  searchProducts,
  type CompanyHit,
  type ProductHit,
} from './search';

export type SearchScope = 'All' | 'Products' | 'Companies';
export const SEARCH_SCOPES: readonly SearchScope[] = ['All', 'Products', 'Companies'];

const DEBOUNCE_MS = 300;

export interface CatalogSearch {
  /** 'idle' until the text is long enough to search. */
  status: 'idle' | 'loading' | 'done' | 'error';
  products: ProductHit[];
  companies: CompanyHit[];
  error: FriendlyError | null;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

export function useCatalogSearch(text: string, scope: SearchScope): CatalogSearch {
  const [status, setStatus] = useState<CatalogSearch['status']>('idle');
  const [products, setProducts] = useState<ProductHit[]>([]);
  const [companies, setCompanies] = useState<CompanyHit[]>([]);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);
  const query = text.trim();

  useEffect(() => {
    const id = ++request.current;
    if (!isSearchable(query)) {
      setStatus('idle');
      setProducts([]);
      setCompanies([]);
      setHasMore(false);
      setError(null);
      return;
    }
    setStatus('loading');
    const timer = setTimeout(async () => {
      try {
        const wantProducts = scope !== 'Companies';
        const wantCompanies = scope !== 'Products';
        const [p, c] = await Promise.all([
          wantProducts ? searchProducts(query, 0, SEARCH_PAGE_SIZE) : Promise.resolve([]),
          wantCompanies
            ? searchCompanies(query, scope === 'All' ? COMPANY_PREVIEW_SIZE : SEARCH_PAGE_SIZE)
            : Promise.resolve([]),
        ]);
        if (id !== request.current) return;
        setProducts(p);
        setCompanies(c);
        setHasMore(
          scope === 'Companies' ? c.length === SEARCH_PAGE_SIZE : p.length === SEARCH_PAGE_SIZE,
        );
        setError(null);
        setStatus('done');
      } catch (e) {
        if (id !== request.current) return;
        setError(toFriendlyError(e));
        setStatus('error');
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, scope, attempt]);

  const loadMore = useCallback(() => {
    if (status !== 'done' || !hasMore || loadingMore) return;
    const id = request.current;
    setLoadingMore(true);
    const page =
      scope === 'Companies'
        ? searchCompanies(query, SEARCH_PAGE_SIZE, companies.length).then((more) => {
            if (id !== request.current) return;
            setCompanies((prev) => [...prev, ...more]);
            setHasMore(more.length === SEARCH_PAGE_SIZE);
          })
        : searchProducts(query, products.length, SEARCH_PAGE_SIZE).then((more) => {
            if (id !== request.current) return;
            setProducts((prev) => [...prev, ...more]);
            setHasMore(more.length === SEARCH_PAGE_SIZE);
          });
    page
      .catch((e) => {
        if (id !== request.current) return;
        setError(toFriendlyError(e));
        setStatus('error');
      })
      .finally(() => setLoadingMore(false));
  }, [status, hasMore, loadingMore, query, scope, products.length, companies.length]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { status, products, companies, error, hasMore, loadingMore, loadMore, retry };
}
