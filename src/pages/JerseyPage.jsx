import { Link, useParams } from 'react-router-dom';
import { storeProductPath } from '../data/catalog-format.js';

export default function JerseyPage({ catalog }) {
  const { slug } = useParams();
  const product = catalog.products.find((jersey) => jersey.slug === slug.toLowerCase());
  if (!product) {
    return (
      <section className="not-found">
        <h1>{catalog.loading ? 'Loading jersey…' : catalog.error || 'Jersey not found'}</h1>
        {!catalog.loading && <Link className="text-link" to="/store">Back to Store</Link>}
      </section>
    );
  }

  const originalStory = product.theme !== 'catalog' && product.featured;
  return (
    <div className={`jersey-page theme-${product.theme}`}>
      <section className="jersey-hero" aria-labelledby="jersey-title">
        <img
          className="jersey-hero-photo"
          data-shared-photo={product.path}
          src={product.photos.hero}
          alt={product.photoAlt.hero}
          width={product.heroDimensions?.width}
          height={product.heroDimensions?.height}
          fetchPriority="high"
        />
        <div className="jersey-hero-content">
          <h1 id="jersey-title" aria-label={originalStory && product.edition ? product.name : undefined}>
            {originalStory ? product.team : product.name}
          </h1>
          {(product.edition || product.tagline) && (
            <p className="jersey-hero-subtitle">
              {product.edition && <span aria-hidden={originalStory || undefined}>{product.edition}</span>}
              {product.tagline}
            </p>
          )}
          <Link className="button button-outline" to={storeProductPath(product.slug)}>View Jersey Details</Link>
        </div>
      </section>
    </div>
  );
}
