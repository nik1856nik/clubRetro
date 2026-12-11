import { useCallback, useEffect, useRef, useState } from 'react';

const reducedMotion = '(prefers-reduced-motion: reduce)';

export default function ProductGallery({ photos, name, coverAlt }) {
  const [{ index, motion }, setGallery] = useState({ index: 0, motion: null, pending: null });
  const swipe = useRef(null);
  const hasNavigation = photos.length > 1;

  function showPhoto({ target, step }) {
    const animate = !window.matchMedia(reducedMotion).matches;
    setGallery((current) => {
      const requested = current.pending?.index ?? current.index;
      const next = target ?? (requested + step + photos.length) % photos.length;
      if (next === requested) return current;
      if (!animate) return { index: next, motion: null, pending: null };

      const direction = step ?? Math.sign(next - current.index);
      if (current.motion) {
        return { ...current, pending: next === current.index ? null : { index: next, direction } };
      }
      return { index: next, motion: { from: current.index, direction }, pending: null };
    });
  }

  const finish = useCallback((completed) => {
    const animate = !window.matchMedia(reducedMotion).matches;
    setGallery((current) => {
      if (current.motion !== completed) return current;
      return {
        index: current.pending?.index ?? current.index,
        motion: current.pending && animate ? { from: current.index, direction: current.pending.direction } : null,
        pending: null,
      };
    });
  }, []);

  useEffect(() => {
    if (!motion) return;
    const timer = window.setTimeout(() => finish(motion), 350);
    return () => window.clearTimeout(timer);
  }, [finish, motion]);

  function handleKey(event) {
    if (!hasNavigation || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    showPhoto({ step: event.key === 'ArrowLeft' ? -1 : 1 });
  }

  function startSwipe(event) {
    if (!hasNavigation || event.pointerType !== 'touch' || !event.isPrimary) return;
    swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function finishSwipe(event) {
    const start = swipe.current;
    if (!start || start.id !== event.pointerId) return;
    swipe.current = null;
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (Math.abs(x) >= 40 && Math.abs(x) > Math.abs(y)) showPhoto({ step: x < 0 ? 1 : -1 });
  }

  return (
    <div className="product-gallery" role="group" aria-label="Product gallery" onKeyDown={handleKey}>
      <div className="product-photo">
        <img className="product-photo-sizer" src={photos[0]} alt="" aria-hidden="true" fetchPriority="high" />
        <div
          className="product-photo-viewport"
          data-direction={motion ? (motion.direction < 0 ? 'previous' : 'next') : undefined}
          data-swipe={hasNavigation || undefined}
          onPointerDown={startSwipe}
          onPointerUp={finishSwipe}
          onLostPointerCapture={(event) => {
            if (swipe.current?.id === event.pointerId) swipe.current = null;
          }}
        >
          {(motion ? [motion.from, index] : [index]).map((position) => {
            const active = position === index;
            return (
              <img
                className="product-photo-slide"
                data-slide={active ? (motion ? 'entering' : 'current') : 'leaving'}
                key={photos[position]}
                src={photos[position]}
                alt={active ? (position === 0 ? coverAlt : `${name}, photo ${position + 1}`) : ''}
                aria-hidden={!active || undefined}
                draggable={false}
                onAnimationEnd={active && motion ? () => finish(motion) : undefined}
              />
            );
          })}
        </div>
        {hasNavigation && (
          <>
            <button className="product-photo-arrow product-photo-previous" type="button" aria-label="Previous photo" onClick={() => showPhoto({ step: -1 })} />
            <button className="product-photo-arrow product-photo-next" type="button" aria-label="Next photo" onClick={() => showPhoto({ step: 1 })} />
          </>
        )}
      </div>
      {hasNavigation && (
        <>
          <span className="product-photo-status" role="status">Photo {index + 1} of {photos.length}</span>
          <div className="product-thumbnails" role="group" aria-label="Product photos">
            {photos.map((url, position) => (
              <button
                key={url}
                type="button"
                aria-label={position === 0 ? 'Show cover photo' : `Show photo ${position + 1}`}
                aria-pressed={index === position}
                onClick={() => showPhoto({ target: position })}
              >
                <img src={url} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
