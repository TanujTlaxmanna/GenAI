'use client';
import { useEffect, useState } from 'react';
import { api, message } from './api';

export function useResource<T>(path: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setState({ data });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ error: message(error) });
    });
    return () => controller.abort();
  }, [path, version]);
  return { ...state, refresh: () => setVersion(value => value + 1) };
}
