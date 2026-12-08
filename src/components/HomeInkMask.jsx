// Coordinates are in thousandths of the logo box. The last two pools fill the star and swash.
const pools = [
  { x: 242, y: 470, rx: 290, ry: 166, delay: 0, duration: 870 },
  { x: 479, y: 455, rx: 249, ry: 164, delay: 95, duration: 815 },
  { x: 665, y: 386, rx: 365, ry: 172, delay: 35, duration: 920 },
  { x: 347, y: 666, rx: 285, ry: 157, delay: 145, duration: 810 },
  { x: 746, y: 621, rx: 286, ry: 205, delay: 120, duration: 905 },
  { x: 534, y: 628, rx: 258, ry: 190, delay: 190, duration: 820 },
  { x: 499, y: 195, rx: 219, ry: 222, delay: 585, duration: 580 },
  { x: 505, y: 906, rx: 485, ry: 139, delay: 665, duration: 545 },
];

const introDuration = 1270;

export default function HomeInkMask() {
  return (
    <svg className="home-ink-definitions" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="home-ink-fibers" filterUnits="userSpaceOnUse" x="-60" y="-60" width="1120" height="1120">
          <feTurbulence type="fractalNoise" baseFrequency="0.027 0.034" numOctaves="3" seed="13" result="grain" />
          <feDisplacementMap in="SourceGraphic" in2="grain" scale="49" xChannelSelector="R" yChannelSelector="G" />
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <mask id="home-ink-mask" maskContentUnits="objectBoundingBox" style={{ maskType: 'alpha' }}>
          <g transform="scale(.001)" fill="white" filter="url(#home-ink-fibers)">
            {pools.map(({ x, y, rx, ry, delay, duration }) => (
              <g key={x} transform={`translate(${x} ${y})`}>
                <ellipse
                  className="home-ink-pool"
                  rx={rx}
                  ry={ry}
                  style={{
                    '--ink-delay': `${delay}ms`,
                    '--ink-duration': `${duration}ms`,
                    '--ink-reverse-delay': (introDuration - delay - duration) / introDuration,
                    '--ink-reverse-duration': duration / introDuration,
                  }}
                />
              </g>
            ))}
          </g>
        </mask>
      </defs>
    </svg>
  );
}
