// Loads one company for the company page, with a retry and a guard against a stale answer.
import { useCallback, useEffect, useRef, useState } from 'react';

import { toFriendlyError, type FriendlyError } from '../errors';
import { getCompany, type CompanyDetail } from './company';

export interface CompanyState {
  status: 'loading' | 'done' | 'notFound' | 'error';
  company: CompanyDetail | null;
  error: FriendlyError | null;
  retry: () => void;
}

export function useCompany(id: string | undefined): CompanyState {
  const [status, setStatus] = useState<CompanyState['status']>('loading');
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const n = ++request.current;
    setStatus('loading');
    getCompany(id ?? '')
      .then((p) => {
        if (n !== request.current) return;
        setCompany(p);
        setError(null);
        setStatus(p ? 'done' : 'notFound');
      })
      .catch((e: unknown) => {
        if (n !== request.current) return;
        setCompany(null);
        setError(toFriendlyError(e));
        setStatus('error');
      });
  }, [id, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { status, company, error, retry };
}
