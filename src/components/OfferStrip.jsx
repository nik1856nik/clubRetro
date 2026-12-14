import { Link } from 'react-router-dom';
import { offerStripLink } from '../data/offer-strip.js';
import './OfferStrip.css';

export default function OfferStrip({ offer }) {
  if (!offer?.enabled) return null;
  const href = offerStripLink(offer.linkUrl);
  const link = offer.linkText && href;
  return (
    <aside className="offer-strip" aria-label="Special offer">
      <p>
        {offer.title && <><span>{offer.title}</span><span className="offer-strip-dot" aria-hidden="true">·</span></>}
        <span>{offer.message}</span>
        {link && <>
          <span className="offer-strip-dot" aria-hidden="true">·</span>
          {href.startsWith('/') ? (
            <Link to={href}>{offer.linkText} <span aria-hidden="true">↗</span></Link>
          ) : (
            <a href={href}>{offer.linkText} <span aria-hidden="true">↗</span></a>
          )}
        </>}
      </p>
    </aside>
  );
}
