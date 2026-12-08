import { Link, NavLink } from 'react-router-dom';

export default function Header({ links, cartCount }) {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="brand" to="/" aria-label="Club Retro home">
          <img src="/images/club-retro-logo.webp" alt="" width="599" height="492" />
        </Link>
        <nav aria-label="Main navigation">
          {links.map(({ to, label }) => <NavLink key={to} to={to} end={to !== '/store'}>{label}</NavLink>)}
        </nav>
        <NavLink className="site-cart-link" to="/cart" end aria-label={`Cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}>
          <span className="site-cart-icon" aria-hidden="true"><span /></span>
          <span className="site-cart-count" aria-hidden="true">{cartCount > 99 ? '99+' : cartCount}</span>
        </NavLink>
      </div>
    </header>
  );
}
