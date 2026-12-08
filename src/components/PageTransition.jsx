import { useCallback, useEffect, useState } from 'react';

export default function PageTransition({ location, order, jerseyMotion, children }) {
  const [pages, setPages] = useState(() => ({
    current: { location, order, id: 0 },
    outgoing: null,
  }));

  if (pages.current.location !== location) {
    const changesPage = pages.current.location.pathname !== location.pathname;
    const canSlide = changesPage && pages.current.order >= 0 && order >= 0 &&
      pages.current.order !== order && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const outgoing = jerseyMotion
      ? { ...pages.current, bounds: jerseyMotion.outgoingBounds }
      : canSlide ? { ...pages.current, scrollY: window.scrollY } : null;
    setPages({
      current: { location, order, id: pages.current.id + (changesPage ? 1 : 0) },
      outgoing: changesPage ? outgoing : pages.outgoing,
    });
  }

  const { current, outgoing } = pages;
  const direction = outgoing && !outgoing.bounds
    ? (current.order > outgoing.order ? 'right' : 'left') : undefined;
  const finish = useCallback(() => {
    setPages((latest) => latest.outgoing === outgoing ? { ...latest, outgoing: null } : latest);
  }, [outgoing]);

  useEffect(() => {
    if (!outgoing) return;
    // Clean up even if the animation is cancelled when the motion preference changes.
    const timeout = window.setTimeout(finish, 350);
    return () => window.clearTimeout(timeout);
  }, [outgoing, finish]);

  return (
    <div className="page-transition" data-direction={direction}>
      {(outgoing ? [current, outgoing] : [current]).map((page) => {
        const isOutgoing = page === outgoing;
        const bounds = page.bounds;
        return (
          <div
            key={page.id}
            className={`page-view${page.order > 0 ? ' page-view-catalog' : ''}`}
            data-page-view={isOutgoing ? 'outgoing' : 'current'}
            aria-hidden={isOutgoing || undefined}
            inert={isOutgoing}
            style={bounds ? {
              position: 'fixed',
              top: bounds.top,
              left: bounds.left,
              right: 'auto',
              width: bounds.width,
            } : isOutgoing ? { top: -page.scrollY } : undefined}
            onAnimationEnd={isOutgoing ? (event) => {
              if (event.target === event.currentTarget) finish();
            } : undefined}
          >
            {children(page.location)}
          </div>
        );
      })}
    </div>
  );
}
