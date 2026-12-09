// Loads one product for the product page, with a retry and a guard against a stale answer.
import { useCallback, useEffect, useRef, useState } from 'react';

import { toFriendlyError, type FriendlyError } from '../errors';
import { getProduct, type ProductDetail } from './product';

export interface ProductState {
  status: 'loading' | 'done' | 'notFound' | 'error';
  product: ProductDetail | null;
  error: FriendlyError | null;
  retry: () => void;
}

export function useProduct(id: string | undefined): ProductState {
  const [status, setStatus] = useState<ProductState['status']>('loading');
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const n = ++request.current;
    setStatus('loading');
    getProduct(id ?? '')
      .then((p) => {
        if (n !== request.current) return;
        setProduct(p);
        setError(null);
        setStatus(p ? 'done' : 'notFound');
      })
      .catch((e: unknown) => {
        if (n !== request.current) return;
        setProduct(null);
        setError(toFriendlyError(e));
        setStatus('error');
      });
  }, [id, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { status, product, error, retry };
}
