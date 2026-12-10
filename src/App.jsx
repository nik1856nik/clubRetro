import { lazy, Suspense, useLayoutEffect, useRef } from 'react';
import { Link, matchPath, Route, Routes } from 'react-router-dom';
import Header from './components/Header.jsx';
import HomeFooter from './components/HomeFooter.jsx';
import PageTransition from './components/PageTransition.jsx';
import useFeaturedJerseyNavigation from './components/useFeaturedJerseyNavigation.js';
import useCatalog from './data/useCatalog.js';
import useCart from './data/useCart.js';
import HomePage from './pages/HomePage.jsx';
import CollectionPage from './pages/CollectionPage.jsx';
import JerseyPage from './pages/JerseyPage.jsx';
import StorePage from './pages/StorePage.jsx';
import StoreProductPage from './pages/StoreProductPage.jsx';
import CartPage from './pages/CartPage.jsx';
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));

const navigation = [
  { to: '/', label: 'Home' },
  { to: '/featured', label: 'Featured' },
  { to: '/store', label: 'Store' },
];

export default function App() {
  const main = useRef(null);
  const catalog = useCatalog();
  const cart = useCart();
  const cartCount = cart.items.reduce((total, item) => total + item.quantity, 0);
  const { location, motion, explore } = useFeaturedJerseyNavigation(main);
  const { pathname } = location;
  const routePath = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const storeProductRoute = matchPath('/store/:slug', routePath);
  const currentProduct = catalog.products.find((product) => storeProductRoute
    ? product.slug === storeProductRoute.params.slug
    : product.path === routePath);
  const sectionPath = storeProductRoute ? '/store' : routePath;
  const navigationOrder = navigation.findIndex(({ to }) => to === sectionPath);
  const isJerseyPage = /^\/jerseys\/[^/]+$/.test(routePath);
  const productPageName = catalog.loading ? 'Jersey' : 'Jersey not found';

  const pageName = currentProduct?.name ?? {
    '/featured': 'Featured',
    '/store': 'Store',
    '/cart': 'Cart',
    '/admin': 'Catalog editor',
    '/': '',
  }[routePath] ?? (isJerseyPage || storeProductRoute ? productPageName : 'Page not found');

  useLayoutEffect(() => {
    document.title = pageName ? `${pageName} | Club Retro` : 'Club Retro';
  }, [pageName]);

  const siteClasses = [
    'site',
    navigationOrder >= 0 && 'site-primary',
    routePath === '/' && 'site-home',
    routePath === '/store' && 'site-store',
    routePath === '/admin' && 'site-admin',
    isJerseyPage && 'site-dark-header',
  ].filter(Boolean).join(' ');

  return (
    <div className={siteClasses}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Header links={navigation} cartCount={cartCount} />
      <main ref={main} tabIndex={-1} id="main-content">
        <PageTransition location={location} order={navigationOrder} jerseyMotion={motion}>
          {(pageLocation) => (
            <Routes location={pageLocation}>
              <Route path="/" element={<HomePage banner={catalog.banner} />} />
              <Route path="/featured" element={<CollectionPage catalog={catalog} onExplore={explore} />} />
              <Route path="/store" element={<StorePage catalog={catalog} />} />
              <Route path="/store/:slug" element={<StoreProductPage catalog={catalog} onAddItem={cart.addItem} />} />
              <Route path="/cart" element={<CartPage catalog={catalog} cart={cart} />} />
              <Route path="/jerseys/:slug" element={<JerseyPage catalog={catalog} />} />
              <Route path="/admin" element={<Suspense fallback={<p role="status">Loading catalog editor…</p>}><AdminPage onChange={catalog.reload} /></Suspense>} />
              <Route path="*" element={(
                <section className="not-found">
                  <h1>Page not found</h1>
                  <Link className="button button-red" to="/store">Explore Collection</Link>
                </section>
              )} />
            </Routes>
          )}
        </PageTransition>
      </main>
      {routePath === '/' ? (
        <HomeFooter footer={catalog.footer} />
      ) : (
        <footer className="site-footer">
          <Link to="/" aria-label="Club Retro home">Club Retro</Link>
          <span aria-hidden="true">✦</span>
        </footer>
      )}
    </div>
  );
}
