import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QuantityStepper from '../components/QuantityStepper.jsx';
import { availabilityLabels, cartWhatsAppLink } from '../data/catalog-format.js';
import { cartItemKey } from '../data/useCart.js';
import './CartPage.css';

function unavailableReason(product, size) {
  if (!product) return 'No longer available';
  if (product.availability === 'unavailable') return availabilityLabels.unavailable;
  if (size !== null && !product.sizes.includes(size)) return 'This size is no longer available';
  if (size === null && product.sizes.length) return 'Choose a size on the product page';
  return '';
}

function CartRow({ row, checked, onToggle, onChangeQuantity, onRemove }) {
  const { name, product, productId, size, quantity, reason, selectable } = row;
  const itemLabel = size ? `${name}, size ${size}` : name;

  return (
    <li className="cart-row">
      <label className="cart-row-select">
        <input type="checkbox" aria-label={`Select ${itemLabel}`} checked={checked} disabled={!selectable} onChange={onToggle} />
      </label>
      {product ? (
        <img className="cart-row-photo" src={product.photos.catalog} alt={product.photoAlt.catalog} loading="lazy" />
      ) : <span className="cart-row-photo" aria-hidden="true" />}
      <div className="cart-row-details">
        <h2>
          {product ? <Link to={`/store/${productId}`}>{name}</Link> : name}
        </h2>
        <p>Size: {size ?? 'Not specified'}</p>
        {reason && <p className="cart-row-unavailable">{reason}</p>}
      </div>
      <div className="cart-row-controls">
        <QuantityStepper value={quantity} onChange={onChangeQuantity} label={`Quantity for ${itemLabel}`} />
        <button className="text-link cart-remove" type="button" aria-label={`Remove ${itemLabel}`} onClick={onRemove}>Remove</button>
      </div>
    </li>
  );
}

export default function CartPage({ catalog, cart }) {
  const [uncheckedItems, setUncheckedItems] = useState(() => new Set());
  const [checking, setChecking] = useState(!catalog.loading);
  const { reload } = catalog;

  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    reload(controller.signal).then(() => {
      if (!controller.signal.aborted) setChecking(false);
    });
    return () => controller.abort();
  }, [checking, reload]);

  const loading = catalog.loading || checking;
  const catalogReady = !loading && !catalog.error;
  const products = new Map(catalog.products.map((product) => [product.slug, product]));
  const rows = cart.items.map((item) => {
    const product = products.get(item.productId);
    const reason = catalogReady ? unavailableReason(product, item.size) : '';
    return {
      ...item,
      key: cartItemKey(item),
      product,
      name: product?.name ?? item.productId.replaceAll('-', ' '),
      reason,
      selectable: catalogReady && !reason,
    };
  });
  const available = rows.filter((row) => row.selectable);
  const selected = available.filter((row) => !uncheckedItems.has(row.key));
  const allSelected = available.length > 0 && selected.length === available.length;
  const inquiry = cartWhatsAppLink(catalog.whatsappBusinessNumber, selected);
  const action = 'Ask About Selected on WhatsApp';

  function setItemChecked(key, checked) {
    setUncheckedItems((current) => {
      const next = new Set(current);
      if (checked) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <section className="collection cart" aria-labelledby="cart-title">
      <header className="collection-heading cart-heading">
        <h1 id="cart-title">Your cart</h1>
        <Link className="text-link" to="/store">Continue shopping</Link>
      </header>

      {cart.storageError && <p className="cart-notice" role="alert">Your browser couldn’t save the cart.</p>}
      {rows.length === 0 ? <p>Your cart is empty.</p> : (
        <>
          {loading && <p className="cart-notice" role="status">Checking availability…</p>}
          {!loading && catalog.error && <p className="cart-notice" role="alert">{catalog.error}</p>}

          <div className="cart-selection">
            <label>
              <input
                type="checkbox"
                checked={allSelected}
                disabled={!available.length}
                ref={(input) => { if (input) input.indeterminate = selected.length > 0 && !allSelected; }}
                onChange={(event) => setUncheckedItems(new Set(event.target.checked ? [] : available.map((row) => row.key)))}
              />
              Select all
            </label>
            <span role="status">{selected.length} selected</span>
          </div>

          <ul className="cart-items">
            {rows.map((row) => (
              <CartRow
                key={row.key}
                row={row}
                checked={row.selectable && !uncheckedItems.has(row.key)}
                onToggle={(event) => setItemChecked(row.key, event.target.checked)}
                onChangeQuantity={(quantity) => cart.changeQuantity(row.key, quantity)}
                onRemove={() => {
                  if (cart.removeItem(row.key)) setItemChecked(row.key, true);
                }}
              />
            ))}
          </ul>

          <div className="cart-action">
            {catalogReady && !catalog.whatsappBusinessNumber && <p>WhatsApp inquiries are currently unavailable.</p>}
            {inquiry ? (
              <a className="button button-red" href={inquiry} target="_blank" rel="noopener noreferrer">{action}</a>
            ) : <button className="button button-red" type="button" disabled>{action}</button>}
          </div>
        </>
      )}
    </section>
  );
}
