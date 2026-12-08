import { Link } from 'react-router-dom';
import { storeProductPath } from '../data/catalog-format.js';
import { defaultHomeBanner, homepageDealQuery } from '../data/home-banner.js';

export default function HomeBanner({ banner, preview = false, inactive = false, onLoad, onError, onAnimationEnd }) {
  const Title = preview ? 'h3' : 'h1';
  const titleSize = Math.max(4.3, 8.2 - Math.max(0, banner.title.length - 24) * 0.11);
  const { buttonText = '', buttonPosition = defaultHomeBanner.buttonPosition } = banner;
  const buttonTextLabel = buttonText.trim() || defaultHomeBanner.buttonText;
  const linksToSavedFilter = banner.linkType === 'saved-filter';
  const linksToStore = !preview && (linksToSavedFilter || banner.linkType === 'store-filter');
  const Frame = linksToStore ? Link : 'div';
  const buttonLabel = (
    <>
      <span>{buttonTextLabel}</span>
      <span aria-hidden="true">↗</span>
    </>
  );
  const storeLink = linksToStore ? {
    to: { pathname: '/store', search: new URLSearchParams(linksToSavedFilter ? { filter: banner.filterId } : homepageDealQuery).toString() },
    'aria-label': buttonTextLabel,
  } : {};
  const button = preview || linksToStore ? <span className="home-banner-button">{buttonLabel}</span> : (
    <Link className="home-banner-button" to={storeProductPath(banner.jerseySlug)}>{buttonLabel}</Link>
  );
  const buttonWithTitle = buttonPosition === 'below-title' || buttonPosition === 'above-title';

  return (
    <Frame {...storeLink} className="home-banner" data-button-position={buttonPosition} inert={inactive}
      aria-hidden={inactive || undefined} onAnimationEnd={onAnimationEnd}>
      {banner.artworkUrl && (
        <img className="home-banner-art" src={banner.artworkUrl} alt="" onLoad={onLoad} onError={onError} />
      )}
      <div className="home-banner-copy">
        {banner.campaignLabel && <p className="home-banner-label">{banner.campaignLabel}</p>}
        <Title className="home-banner-title" id={preview ? undefined : 'home-banner-title'} style={{ '--banner-title-size': `${titleSize}cqw` }}>
          {banner.title}
        </Title>
        {buttonWithTitle && button}
      </div>
      {!buttonWithTitle && button}
    </Frame>
  );
}
