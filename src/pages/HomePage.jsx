import { useEffect, useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import HomeBanner from '../components/HomeBanner.jsx';
import HomeInkMask from '../components/HomeInkMask.jsx';

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

function scrollToFooter(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  const footer = document.getElementById('home-footer');
  const reducedMotion = window.matchMedia(reducedMotionQuery).matches;
  footer.focus({ preventScroll: true });
  footer.scrollIntoView({ block: 'end', behavior: reducedMotion ? 'instant' : 'smooth' });
}

export default function HomePage({ banner }) {
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia(reducedMotionQuery).matches);
  const [inkSupported] = useState(() => Boolean(window.CSS?.registerProperty &&
    window.CSS.supports('mask-image', 'url("#home-ink-mask"), linear-gradient(black, black)')));
  const [entrance, setEntrance] = useState(() => reducedMotion ? null : inkSupported ? 'ink' : 'fade');
  const [revealedAt, setRevealedAt] = useState(() => entrance ? null : performance.now());
  const [readyArtwork, setReadyArtwork] = useState(null);
  const [handoff, setHandoff] = useState(null);
  const artworkReady = Boolean(banner?.artworkUrl && banner.artworkUrl === readyArtwork);
  const currentHandoff = handoff?.banner === banner ? handoff : null;
  const posterVisible = artworkReady && (reducedMotion || currentHandoff?.complete);
  const leaving = artworkReady && currentHandoff && !posterVisible;

  useLayoutEffect(() => {
    const preference = window.matchMedia(reducedMotionQuery);
    function updateMotion() {
      setReducedMotion(preference.matches);
      if (preference.matches) {
        setEntrance(null);
        setRevealedAt((time) => time ?? performance.now());
      }
    }
    preference.addEventListener('change', updateMotion);
    updateMotion();
    return () => preference.removeEventListener('change', updateMotion);
  }, []);

  useEffect(() => {
    if (!artworkReady || currentHandoff?.complete) return;
    if (reducedMotion) {
      setHandoff({ banner, complete: true });
      return;
    }
    if (revealedAt === null || currentHandoff) return;
    const remainingHold = banner.logoHoldSeconds * 1000 - (performance.now() - revealedAt);
    const timeout = window.setTimeout(() => {
      setHandoff({ banner, complete: banner.fadeDurationMs === 0 });
    }, Math.max(0, remainingHold));
    return () => window.clearTimeout(timeout);
  }, [artworkReady, banner, currentHandoff, reducedMotion, revealedAt]);

  function artworkFailed() {
    setReadyArtwork((url) => url === banner.artworkUrl ? null : url);
  }

  async function artworkLoaded(event) {
    const image = event.currentTarget;
    try {
      await image.decode();
      if (image.isConnected) setReadyArtwork(banner.artworkUrl);
    } catch {
      if (image.isConnected) artworkFailed();
    }
  }

  return (
    <section className="home-hero" data-entrance={entrance ?? undefined}
      aria-labelledby={posterVisible ? 'home-banner-title' : 'home-title'}>
      <div className="home-content">
        <div className="home-stage" data-handoff={leaving ? (inkSupported ? 'ink' : 'fade') : undefined}
          data-poster={posterVisible ? '' : undefined}
          style={banner ? { '--banner-fade-duration': `${banner.fadeDurationMs}ms` } : undefined}>
          {(entrance === 'ink' || (leaving && inkSupported)) && <HomeInkMask key={leaving ? 'recede' : 'spread'} />}
          <h1 className="home-mark" id="home-title" aria-hidden={posterVisible || undefined}
            onAnimationEnd={(event) => {
              if (event.animationName === 'home-ink-finish' || event.animationName === 'home-hero-fade') {
                setRevealedAt((time) => time ?? performance.now());
              }
            }}>
            <img src="/images/home-hero-logo.webp" alt="Club Retro" fetchPriority="high" width="1260" height="913" />
          </h1>
          {banner && (
            <HomeBanner key={banner.artworkUrl} banner={banner} inactive={!posterVisible}
              onLoad={artworkLoaded} onError={artworkFailed}
              onAnimationEnd={(event) => {
                if (event.animationName === 'home-poster-enter') setHandoff({ banner, complete: true });
              }} />
          )}
        </div>
        <p className="home-tagline">Legends never fade.</p>
        <Link className="button button-red home-cta" to="/store">
          Explore Collection <span aria-hidden="true">↗</span>
        </Link>
        <Link
          className="home-scroll"
          to="#home-footer"
          replace
          aria-label="Scroll to the footer"
          onClick={scrollToFooter}
          onAnimationEnd={() => setEntrance(null)}
        >
          <span aria-hidden="true" />
        </Link>
      </div>
      <div className="home-margins">
        <p className="home-caption home-caption-left">
          <span className="home-caption-star" aria-hidden="true" />
          <span>Vintage<br />Football<br />Culture</span>
        </p>
        <div className="home-margin-cross" aria-hidden="true"><span className="home-caption-star" /></div>
        <p className="home-caption home-caption-right">
          <span className="home-caption-star" aria-hidden="true" />
          <span>More<br />Than<br />Jerseys</span>
        </p>
      </div>
    </section>
  );
}
