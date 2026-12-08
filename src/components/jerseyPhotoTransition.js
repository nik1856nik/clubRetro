const duration = 420;
const settleAt = 355;
const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function findPhoto(page, path) {
  return [...(page?.querySelectorAll('[data-shared-photo]') ?? [])]
    .find((photo) => photo.dataset.sharedPhoto === path);
}

export function measurePhoto(photo) {
  if (!photo) return null;

  const owner = photo.closest('.story-card a, .jersey-hero');
  const bounds = photo.getBoundingClientRect();
  const ownerBounds = owner.getBoundingClientRect();
  const left = Math.max(bounds.left, ownerBounds.left, 0);
  const top = Math.max(bounds.top, ownerBounds.top, 0);
  const width = Math.min(bounds.right, ownerBounds.right, document.documentElement.clientWidth) - left;
  const height = Math.min(bounds.bottom, ownerBounds.bottom, window.innerHeight) - top;
  if (width <= 1 || height <= 1) return null;

  const style = getComputedStyle(photo);
  const shade = getComputedStyle(owner, '::before');
  return {
    photo,
    src: photo.currentSrc || photo.src,
    frame: { left, top, width, height },
    bounds,
    objectFit: style.objectFit,
    objectPosition: style.objectPosition,
    maskImage: style.maskImage,
    background: getComputedStyle(owner.closest('.story-card') ?? owner).backgroundColor,
    shade: {
      backgroundImage: shade.backgroundImage,
      left: ownerBounds.left + owner.clientLeft + (parseFloat(shade.left) || 0),
      top: ownerBounds.top + owner.clientTop + (parseFloat(shade.top) || 0),
      width: parseFloat(shade.width) || ownerBounds.width,
      height: parseFloat(shade.height) || ownerBounds.height,
    },
  };
}

function frameStyle({ left, top, width, height }) {
  return { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` };
}

function relativeStyle(bounds, frame) {
  return {
    left: `${(bounds.left - frame.left) / frame.width * 100}%`,
    top: `${(bounds.top - frame.top) / frame.height * 100}%`,
    width: `${bounds.width / frame.width * 100}%`,
    height: `${bounds.height / frame.height * 100}%`,
  };
}

function makeLayer(snapshot) {
  const layer = document.createElement('div');
  layer.className = 'jersey-photo-layer';
  layer.style.backgroundColor = snapshot.background;

  const image = document.createElement('img');
  image.src = snapshot.src;
  image.alt = '';
  Object.assign(image.style, relativeStyle(snapshot.bounds, snapshot.frame), {
    objectFit: snapshot.objectFit,
    objectPosition: snapshot.objectPosition,
    maskImage: snapshot.maskImage,
  });

  const shade = document.createElement('span');
  Object.assign(shade.style, relativeStyle(snapshot.shade, snapshot.frame), {
    backgroundImage: snapshot.shade.backgroundImage,
  });
  layer.append(image, shade);
  return layer;
}

export function flyJerseyPhoto(source, target, finish) {
  if (!source || !target || !source.photo.naturalWidth || typeof HTMLElement.prototype.animate !== 'function') {
    return null;
  }

  const frame = document.createElement('div');
  frame.className = 'jersey-photo-flight';
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, frameStyle(source.frame));

  const nextLayer = makeLayer(target);
  nextLayer.style.opacity = '0';
  frame.append(makeLayer(source), nextLayer);
  document.body.append(frame);
  let flight;
  try {
    flight = frame.animate([frameStyle(source.frame), frameStyle(target.frame)], {
      duration, easing, fill: 'both',
    });
  } catch {
    frame.remove();
    return null;
  }

  source.photo.classList.add('jersey-photo-hidden');
  target.photo.classList.add('jersey-photo-hidden');

  const handoff = frame.animate([{ opacity: 1 }, { opacity: 0 }], {
    delay: settleAt,
    duration: duration - settleAt,
    fill: 'both',
  });
  const settle = window.setTimeout(() => target.photo.classList.remove('jersey-photo-hidden'), settleAt);

  function revealTarget() {
    if (flight.playState === 'finished' || flight.playState === 'idle') return;
    const elapsed = flight.currentTime ?? 0;
    nextLayer.animate([{ opacity: 0 }, { opacity: 1 }], {
      delay: Math.max(0, 105 - elapsed),
      duration: Math.max(0, settleAt - Math.max(105, elapsed)),
      easing: 'ease-out',
      fill: 'forwards',
    });
  }

  if (target.photo.complete && target.photo.naturalWidth) revealTarget();
  else target.photo.addEventListener('load', revealTarget, { once: true });

  const scrollY = window.scrollY;
  const stopOnScroll = () => {
    if (window.scrollY !== scrollY) finish();
  };
  window.addEventListener('scroll', stopOnScroll, { passive: true });
  window.addEventListener('resize', finish);
  flight.finished.then(finish, () => {});

  return () => {
    flight.cancel();
    handoff.cancel();
    window.clearTimeout(settle);
    frame.remove();
    source.photo.classList.remove('jersey-photo-hidden');
    target.photo.classList.remove('jersey-photo-hidden');
    target.photo.removeEventListener('load', revealTarget);
    window.removeEventListener('scroll', stopOnScroll);
    window.removeEventListener('resize', finish);
  };
}
