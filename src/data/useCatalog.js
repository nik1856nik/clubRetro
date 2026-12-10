import { useCallback, useEffect, useState } from 'react';
import { requestJSON } from './api.js';

export default function useCatalog() {
  const [catalog, setCatalog] = useState({ products: [], whatsappBusinessNumber: null, loading: true, error: '' });

  const reload = useCallback(async (signal) => {
    try {
      const data = await requestJSON('/api/catalog', { signal });
      setCatalog({ ...data, loading: false, error: '' });
    } catch (error) {
      if (error.name !== 'AbortError') {
        setCatalog((current) => ({ ...current, loading: false, error: 'The catalog is temporarily unavailable.' }));
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    reload(controller.signal);
    const timer = setInterval(() => reload(controller.signal), 240000);
    const visible = () => { if (document.visibilityState === 'visible') reload(controller.signal); };
    document.addEventListener('visibilitychange', visible);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [reload]);

  return { ...catalog, reload };
}
