import { useCallback, useEffect, useRef, useState } from 'react';
import { loadCatalog } from './catalog.js';

export default function useCatalog() {
  const [catalog, setCatalog] = useState({ products: [], whatsappBusinessNumber: null, loading: true, error: '' });
  const current = useRef(null);
  const lastLoaded = useRef(0);

  const refresh = useCallback((replace = false) => {
    if (current.current && !replace) return current.current.promise;
    current.current?.controller.abort();
    const request = { controller: new AbortController() };
    current.current = request;
    request.promise = loadCatalog(request.controller.signal).then((data) => {
      if (current.current !== request) return;
      lastLoaded.current = Date.now();
      setCatalog({ ...data, loading: false, error: '' });
    }).catch((error) => {
      if (current.current === request && error.name !== 'AbortError') {
        setCatalog((value) => ({ ...value, loading: false, error: 'The catalog is temporarily unavailable.' }));
      }
    }).finally(() => {
      if (current.current === request) current.current = null;
    });
    return request.promise;
  }, []);
  // A mutation must supersede any older catalog read already in flight.
  const reload = useCallback(() => refresh(true), [refresh]);

  useEffect(() => {
    void refresh();
    const visible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && Date.now() - lastLoaded.current >= 60000) void refresh();
    };
    const timer = setInterval(visible, 240000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', visible);
    return () => {
      current.current?.controller.abort();
      current.current = null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', visible);
    };
  }, [refresh]);

  return { ...catalog, reload };
}
