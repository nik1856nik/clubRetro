import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatPrice, storeProductPath } from '../data/catalog-format.js';

function StoreHoverPhoto({ src }) {
  const [loaded, setLoaded] = useState(false);

  return (
    <img className="store-hover-photo" src={src} alt="" loading="lazy" fetchPriority="low"
      data-loaded={loaded || undefined} onLoad={() => setLoaded(true)} onError={() => setLoaded(false)} />
  );
}

export default function ProductCard({ product, featured = false, onExplore, priority = false }) {
  const id = useId();
  const titleId = `${id}-title`;
  const actionId = `${id}-action`;

  if (featured) {
    const originalStory = product.theme !== 'catalog';
    return (
      <article className={`story-card theme-${product.theme}`}>
        <Link
          to={product.path}
          aria-labelledby={`${actionId} ${titleId}`}
          onClick={(event) => onExplore?.(event, product.path)}
        >
          <img className="story-photo" data-shared-photo={product.path} src={product.photos.featured} alt=""
            loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : undefined} />
          <div className="story-content">
            <h2 id={titleId}>
              {originalStory ? product.team : product.name}
              {originalStory && product.edition && <span>{product.edition}</span>}
            </h2>
            {product.tagline && <p>{product.tagline}</p>}
            <span className="button button-outline" id={actionId}>Explore</span>
          </div>
        </Link>
      </article>
    );
  }

  const price = formatPrice(product.pricePaise);
  const edition = [product.season, product.edition]
    .filter((value) => value && !product.name.toLowerCase().endsWith(value.toLowerCase())).join(' · ');
  const { hoverPhoto, photos, photoAlt } = product;

  return (
    <article className="store-card">
      <Link to={storeProductPath(product.slug)} aria-labelledby={titleId}>
        <div className="store-photo">
          <img className="store-cover-photo" src={photos.catalog} alt={photoAlt.catalog}
            loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : undefined} />
          {hoverPhoto && hoverPhoto !== photos.catalog && <StoreHoverPhoto key={hoverPhoto} src={hoverPhoto} />}
        </div>
        <div className="store-card-info">
          <h2 id={titleId}>{product.name}</h2>
          {edition && <p className="store-edition">{edition}</p>}
          {price && <p className="store-price">{price}</p>}
        </div>
      </Link>
    </article>
  );
}
