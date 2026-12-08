import { useLayoutEffect, useState } from 'react';
import { matchPath, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { findPhoto, flyJerseyPhoto, measurePhoto } from './jerseyPhotoTransition.js';

const featuredPath = '/featured';

export default function useFeaturedJerseyNavigation(main) {
  const requestedLocation = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const [page, setPage] = useState(() => ({ location: requestedLocation, scrollY: null, motion: null }));

  function explore(event, productPath) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }

    event.preventDefault();
    navigate(productPath, {
      state: {
        featuredOrigin: {
          key: page.location.key,
          productPath,
          scrollY: window.scrollY,
        },
      },
    });
  }

  useLayoutEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = previousRestoration; };
  }, []);

  useLayoutEffect(() => {
    if (page.location === requestedLocation) return;

    if (page.location.pathname === requestedLocation.pathname) {
      setPage({ ...page, location: requestedLocation });
      return;
    }

    const previous = page.location;
    const returning = previous.state?.featuredOrigin;
    const entering = requestedLocation.state?.featuredOrigin;
    const isReturn = navigationType === 'POP' && matchPath(featuredPath, requestedLocation.pathname) &&
      returning?.key === requestedLocation.key && returning.productPath === previous.pathname;
    const isExplore = matchPath(featuredPath, previous.pathname) && entering?.key === previous.key &&
      entering.productPath === requestedLocation.pathname;

    let motion = null;
    if ((isReturn || isExplore) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const productPath = isReturn ? returning.productPath : entering.productPath;
      const outgoing = main.current.querySelector('[data-page-view="current"]');
      motion = {
        direction: isReturn ? 'shrink' : 'expand',
        productPath,
        outgoingBounds: outgoing.getBoundingClientRect(),
        source: measurePhoto(findPhoto(outgoing, productPath)),
      };
    }

    setPage({
      location: requestedLocation,
      scrollY: isReturn ? returning.scrollY : 0,
      motion,
    });
  }, [main, navigationType, page, requestedLocation]);

  useLayoutEffect(() => {
    if (page.scrollY === null) return;
    main.current.focus({ preventScroll: true });
    window.scrollTo(0, page.scrollY);
  }, [main, page.location.pathname, page.scrollY]);

  useLayoutEffect(() => {
    const motion = page.motion;
    if (!motion) return;

    const stage = main.current.querySelector('.page-transition');
    const target = measurePhoto(findPhoto(stage.querySelector('[data-page-view="current"]'), motion.productPath));
    const finish = () => {
      setPage((latest) => latest.motion === motion ? { ...latest, motion: null } : latest);
    };

    const cancelFlight = flyJerseyPhoto(motion.source, target, finish);
    stage.dataset.jerseyTransition = cancelFlight ? motion.direction : 'fade';
    const timer = window.setTimeout(finish, cancelFlight ? 470 : 170);
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    preference.addEventListener('change', finish);

    return () => {
      cancelFlight?.();
      window.clearTimeout(timer);
      preference.removeEventListener('change', finish);
      delete stage.dataset.jerseyTransition;
    };
  }, [main, page.motion]);

  return { location: page.location, motion: page.motion, explore };
}
