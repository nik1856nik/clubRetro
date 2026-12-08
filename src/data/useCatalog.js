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
    return () => controller.abort();
  }, [reload]);

  return { ...catalog, reload };
}
