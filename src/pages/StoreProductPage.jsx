import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ProductGallery from '../components/ProductGallery.jsx';
import QuantityStepper from '../components/QuantityStepper.jsx';
import { availabilityLabels, formatPrice, jerseyWhatsAppLink } from '../data/catalog-format.js';

function SizeGuide({ measurements }) {
  const columns = [
    { key: 'chestWidthCm', label: 'Chest width (cm)' },
    { key: 'lengthCm', label: 'Length (cm)' },
  ].filter(({ key }) => measurements.some((row) => row[key] != null));

  return (
    <details className="product-size-guide">
      <summary>Size guide</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">Size</th>
            {columns.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {measurements.map((row) => (
            <tr key={row.size}>
              <th scope="row">{row.size}</th>
              {columns.map(({ key }) => <td key={key}>{row[key] ?? '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function StoreProduct({ product, whatsappBusinessNumber, onAddItem }) {
  const [selectedSize, setSelectedSize] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [cartFeedback, setCartFeedback] = useState('');
  const sizeChoices = useRef(null);
  const photos = [product.cover, ...product.gallery.filter((url) => url !== product.cover)];
  const size = product.sizes.includes(selectedSize) ? selectedSize : null;
  const whatsapp = jerseyWhatsAppLink(whatsappBusinessNumber, product.name, { size, quantity });
  const price = formatPrice(product.pricePaise);
  const availability = availabilityLabels[product.availability];
  const edition = [...new Set([product.edition, product.season].filter(Boolean))].join(' · ');

  function addToCart() {
    if (product.sizes.length && !size) {
      setCartFeedback('size');
      sizeChoices.current?.querySelector('button')?.focus();
      return;
    }
    const saved = onAddItem({ productId: product.slug, size, quantity });
    setCartFeedback(saved ? 'added' : 'storage');
  }

  return (
    <section className="store-product" aria-labelledby="product-title">
      <nav className="product-breadcrumb" aria-label="Breadcrumb">
        <span className="product-breadcrumb-star" aria-hidden="true">✦</span>
        <Link to="/store">Store</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{product.name}</span>
      </nav>

      <div className="store-product-layout">
        <ProductGallery key={JSON.stringify(photos)} photos={photos} name={product.name} coverAlt={product.photoAlt.catalog} />

        <div className="product-info">
          {edition && <p className="product-edition">{edition}</p>}
          <h1 id="product-title">{product.name}</h1>
          {product.description && <p className="product-description">{product.description}</p>}

          {(price || availability) && (
            <dl className="product-facts">
              {price && <div><dt>Price</dt><dd>{price}</dd></div>}
              {availability && <div><dt>Availability</dt><dd>{availability}</dd></div>}
            </dl>
          )}

          {product.sizes.length > 0 && (
            <fieldset className="product-options">
              <legend>Size</legend>
              <div className="product-sizes" ref={sizeChoices}>
                {product.sizes.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={size === option}
                    onClick={() => {
                      setSelectedSize(size === option ? null : option);
                      setCartFeedback('');
                    }}
                  >
                    {option}
                  </button>
                ))}
              </div>
              {product.sizeGuide?.length > 0 && <SizeGuide measurements={product.sizeGuide} />}
            </fieldset>
          )}

          <fieldset className="product-options">
            <legend>Quantity</legend>
            <QuantityStepper value={quantity} onChange={setQuantity} />
          </fieldset>
          <div className="product-actions">
            <button className="button product-add-to-cart" type="button" disabled={product.availability === 'unavailable'} onClick={addToCart}>
              Add to Cart
            </button>
            {cartFeedback === 'size' && <p role="alert">Choose a size to add this jersey to your cart.</p>}
            {cartFeedback === 'storage' && <p role="alert">Your browser couldn’t save the cart.</p>}
            {cartFeedback === 'added' && <p role="status">Added to cart. <Link to="/cart">View cart</Link></p>}
            {whatsapp && (
              <a className="button button-red product-whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer">
                Know More on WhatsApp <span aria-hidden="true">↗</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default function StoreProductPage({ catalog, onAddItem }) {
  const { slug } = useParams();
  const product = catalog.products.find((jersey) => jersey.slug === slug.toLowerCase());

  if (!product) {
    return (
      <section className="not-found">
        <h1 role={catalog.loading ? 'status' : undefined}>
          {catalog.loading ? 'Loading jersey…' : catalog.error || 'Jersey not found'}
        </h1>
        {!catalog.loading && <Link className="text-link" to="/store">Back to Store</Link>}
      </section>
    );
  }

  return <StoreProduct key={product.slug} product={product} whatsappBusinessNumber={catalog.whatsappBusinessNumber} onAddItem={onAddItem} />;
}
