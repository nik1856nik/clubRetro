import { useEffect } from 'react';
import { preload } from 'react-dom';
import ProductCard from '../components/ProductCard.jsx';

export default function CollectionPage({ catalog, onExplore }) {
  const collection = catalog.products.filter((product) => product.featured).reverse();

  useEffect(() => {
    catalog.products.filter((product) => product.featured).forEach((product) => {
      preload(product.photos.hero, { as: 'image', fetchPriority: 'low' });
    });
  }, [catalog.products]);

  return (
    <section className="collection featured" aria-labelledby="featured-title">
      <header className="collection-heading">
        <div>
          <h1 id="featured-title">Curated Stories</h1>
          <p>Football meets art, culture and time.</p>
        </div>
        <span className="collection-star" aria-hidden="true">✦</span>
      </header>
      {catalog.loading && <p role="status">Loading jerseys…</p>}
      {catalog.error && !collection.length && <p role="status">{catalog.error}</p>}
      <div className="story-grid">
        {collection.map((product, index) => (
          <ProductCard key={product.path} product={product} featured onExplore={onExplore} priority={index === 0} />
        ))}
      </div>
    </section>
  );
}
