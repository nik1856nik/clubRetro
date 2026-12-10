// Cache incidental preview reads for three minutes; scheduled refreshes renew URLs.
export function createPhotoCache(sign, now = Date.now) {
  const entries = new Map();
  const pending = new Map();
  let generation = 0;
  return {
    get: (reference) => entries.get(reference)?.url || '',
    clear() {
      generation++;
      entries.clear();
      pending.clear();
    },
    async resolve(references, force = false) {
      const missing = [...new Set(references)].filter((ref) => force || !entries.has(ref) || entries.get(ref).expires <= now());
      const fresh = missing.filter((ref) => !pending.has(ref));
      if (fresh.length) {
        const version = generation;
        const request = Promise.resolve().then(() => sign(fresh)).then((urls) => {
          if (version !== generation) return false;
          fresh.forEach((ref, index) => {
            if (urls[index]) entries.set(ref, { url: urls[index], expires: now() + 180000 });
            else entries.delete(ref);
          });
          return true;
        }).finally(() => {
          for (const ref of fresh) if (pending.get(ref) === request) pending.delete(ref);
        });
        for (const ref of fresh) pending.set(ref, request);
      }
      const results = await Promise.all([...new Set(missing.map((ref) => pending.get(ref)))]);
      return results.some(Boolean);
    },
  };
}
