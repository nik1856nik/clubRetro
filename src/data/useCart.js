import { useEffect, useState } from 'react';

const cartKey = 'clubretro:cart';

export function cartItemKey({ productId, size }) {
  return JSON.stringify([productId, size]);
}

function readItems(storage) {
  const saved = storage.getItem(cartKey);
  let items;
  try {
    items = JSON.parse(saved);
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];

  return items.filter((item) => item && typeof item.productId === 'string' && item.productId &&
    (item.size === null || typeof item.size === 'string') && Number.isSafeInteger(item.quantity) && item.quantity > 0);
}

function loadItems() {
  try {
    return readItems(window.localStorage);
  } catch {
    return [];
  }
}

export default function useCart() {
  const [items, setItems] = useState(loadItems);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    function sync(event) {
      if (event.key === cartKey || event.key === null) setItems(loadItems());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function save(change) {
    try {
      const storage = window.localStorage;
      const next = change(readItems(storage));
      storage.setItem(cartKey, JSON.stringify(next));
      setItems(next);
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }

  function addItem(item) {
    const key = cartItemKey(item);
    return save((current) => {
      const existing = current.find((row) => cartItemKey(row) === key);
      if (!existing) return [...current, item];
      const quantity = Math.min(existing.quantity + item.quantity, Number.MAX_SAFE_INTEGER);
      return current.map((row) => row === existing ? { ...row, quantity } : row);
    });
  }

  function changeQuantity(key, quantity) {
    return save((current) => current.map((row) => cartItemKey(row) === key ? { ...row, quantity } : row));
  }

  function removeItem(key) {
    return save((current) => current.filter((row) => cartItemKey(row) !== key));
  }

  return { items, storageError, addItem, changeQuantity, removeItem };
}
