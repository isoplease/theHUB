// EXPERIMENT: parallax room behind the Mind Palace board (large window only).
// Self-contained: to remove it, delete this file and MindPalaceRoom.css, and the two
// lines marked "MindPalaceRoom" in PinBoard.tsx.
import { useEffect, useRef, useState } from 'react';
import './MindPalaceRoom.css';

interface MindPalaceRoomProps {
  /** Current board view (pan offset in pixels and zoom). */
  readonly view: { x: number; y: number; zoom: number };
  readonly boardWidth: number;
  readonly boardHeight: number;
}

const LAYER_WIDTH = 2600;
const LAYER_HEIGHT = 1300;

// How strongly each layer follows the board: far layers move less, near layers more.
const DEPTHS = { back: 0.12, middle: 0.28, front: 0.5 } as const;

export function MindPalaceRoom({ view, boardWidth, boardHeight }: MindPalaceRoomProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const update = () => setSize({ width: root.clientWidth, height: root.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  // How far the board centre is from the viewport centre, and how much it is zoomed
  // compared with "whole board fits".
  const offsetX = view.x + (boardWidth * view.zoom) / 2 - size.width / 2;
  const offsetY = view.y + (boardHeight * view.zoom) / 2 - size.height / 2;
  const fitZoom = size.width > 0 ? Math.min(size.width / boardWidth, size.height / boardHeight) : view.zoom;
  const zoomRatio = Math.max(0.5, Math.min(4, view.zoom / fitZoom));

  const layerStyle = (depth: number) => {
    const scale = Math.max(0.9, Math.min(1.6, zoomRatio ** (depth * 0.6)));
    const limitX = Math.max(0, (LAYER_WIDTH * scale - size.width) / 2);
    const limitY = Math.max(0, (LAYER_HEIGHT * scale - size.height) / 2);
    const x = Math.max(-limitX, Math.min(limitX, offsetX * depth));
    const y = Math.max(-limitY, Math.min(limitY, offsetY * depth));
    return {
      width: LAYER_WIDTH,
      height: LAYER_HEIGHT,
      transform: `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale})`,
    };
  };

  return (
    <div ref={rootRef} className="mp-room" aria-hidden="true">
      {/* Back: wall, wainscot and a night window. */}
      <svg className="mp-layer" style={layerStyle(DEPTHS.back)} viewBox={`0 0 ${LAYER_WIDTH} ${LAYER_HEIGHT}`}>
        <defs>
          <linearGradient id="mp-wall" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1b2340" />
            <stop offset="1" stopColor="#141a30" />
          </linearGradient>
          <linearGradient id="mp-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0b1228" />
            <stop offset="1" stopColor="#24305a" />
          </linearGradient>
          <pattern id="mp-stripes" width="48" height="48" patternUnits="userSpaceOnUse">
            <rect width="24" height="48" fill="rgba(255,255,255,0.018)" />
          </pattern>
        </defs>
        <rect width={LAYER_WIDTH} height={LAYER_HEIGHT} fill="url(#mp-wall)" />
        <rect width={LAYER_WIDTH} height="940" fill="url(#mp-stripes)" />
        <rect y="940" width={LAYER_WIDTH} height="360" fill="#10152a" />
        <rect y="932" width={LAYER_WIDTH} height="14" fill="#2a3358" />
        {Array.from({ length: 13 }, (_, index) => (
          <rect key={index} x={60 + index * 200} y="990" width="160" height="230" rx="6" fill="none" stroke="#1f2747" strokeWidth="6" />
        ))}
        {/* Window on the right with moon and stars. */}
        <rect x="1960" y="210" width="420" height="560" rx="10" fill="#3a2a1d" />
        <rect x="1985" y="235" width="370" height="510" fill="url(#mp-sky)" />
        <circle cx="2250" cy="350" r="46" fill="#f8f1d6" />
        <circle cx="2272" cy="336" r="46" fill="#1a2449" opacity="0.92" />
        {[[2040, 300], [2110, 420], [2180, 270], [2320, 520], [2060, 600], [2210, 640], [2300, 420]].map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} className="mp-star" cx={cx} cy={cy} r="3" fill="#dbe7ff" />
        ))}
        <rect x="2162" y="235" width="16" height="510" fill="#3a2a1d" />
        <rect x="1985" y="482" width="370" height="16" fill="#3a2a1d" />
        <rect x="1940" y="770" width="460" height="26" rx="6" fill="#4a3624" />
      </svg>

      {/* Middle: bookshelf, a frame and a warm wall lamp. */}
      <svg className="mp-layer" style={layerStyle(DEPTHS.middle)} viewBox={`0 0 ${LAYER_WIDTH} ${LAYER_HEIGHT}`}>
        <defs>
          <radialGradient id="mp-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="rgba(255,196,120,0.45)" />
            <stop offset="1" stopColor="rgba(255,196,120,0)" />
          </radialGradient>
        </defs>
        {/* Bookshelf on the left. */}
        <rect x="170" y="230" width="360" height="700" rx="8" fill="#3b2a1e" />
        {[330, 500, 670, 840].map((y) => (
          <rect key={y} x="185" y={y} width="330" height="14" fill="#2c1f15" />
        ))}
        {[
          [200, 250, 38, '#7f1d1d'], [242, 262, 30, '#1e3a8a'], [276, 246, 44, '#14532d'], [324, 270, 28, '#a16207'], [356, 256, 36, '#4c1d95'],
          [200, 430, 34, '#0f766e'], [238, 420, 42, '#9a3412'], [284, 440, 30, '#334155'], [318, 426, 40, '#7c2d12'],
          [210, 596, 46, '#1e40af'], [260, 610, 32, '#b45309'], [296, 600, 38, '#166534'], [438, 590, 60, '#57534e'],
        ].map(([x, y, w, color]) => (
          <rect key={`${x}-${y}`} x={x as number} y={y as number} width={w as number} height={(y as number) < 400 ? 330 - (y as number) : (y as number) < 560 ? 500 - (y as number) : 670 - (y as number)} rx="3" fill={color as string} />
        ))}
        <circle cx="440" cy="790" r="34" fill="#2f6b3d" />
        <rect x="415" y="810" width="50" height="30" rx="6" fill="#8b5e3c" />
        {/* Framed picture above the desk. */}
        <rect x="1380" y="140" width="240" height="170" rx="6" fill="#4a3624" />
        <rect x="1396" y="156" width="208" height="138" fill="#24304f" />
        <path d="M1396 294 L1460 220 L1505 260 L1545 205 L1604 294 Z" fill="#3b4a72" />
        {/* Wall lamp with a soft glow. */}
        <circle cx="1780" cy="300" r="260" fill="url(#mp-glow)" className="mp-glow" />
        <rect x="1770" y="250" width="20" height="70" fill="#5b4632" />
        <path d="M1730 250 L1830 250 L1805 190 L1755 190 Z" fill="#e8b86b" />
        <g className="mp-moth">
          <ellipse cx="1840" cy="260" rx="7" ry="4" fill="#d6cfc2" />
          <ellipse cx="1834" cy="256" rx="6" ry="3" fill="#bfb6a6" transform="rotate(-25 1834 256)" />
          <ellipse cx="1846" cy="256" rx="6" ry="3" fill="#bfb6a6" transform="rotate(25 1846 256)" />
        </g>
      </svg>

      {/* Front: desk edge with a succulent, a mug and a small plant. */}
      <svg className="mp-layer" style={layerStyle(DEPTHS.front)} viewBox={`0 0 ${LAYER_WIDTH} ${LAYER_HEIGHT}`}>
        <rect x="0" y="1150" width={LAYER_WIDTH} height="150" fill="#3a2718" />
        <rect x="0" y="1138" width={LAYER_WIDTH} height="18" fill="#56391f" />
        {/* Succulent in a clay pot. */}
        <g>
          <path d="M300 1060 L420 1060 L405 1140 L315 1140 Z" fill="#b5653b" />
          <rect x="292" y="1048" width="136" height="20" rx="6" fill="#c97a4a" />
          <g className="mp-leaf">
          {[[-34, 30], [-14, 44], [6, 48], [26, 42], [44, 28], [-48, 14], [58, 12]].map(([dx, h], index) => (
            <ellipse key={index} cx={360 + dx} cy={1046 - h / 2} rx="16" ry={h / 2 + 6} fill={index % 2 ? '#5f9b6b' : '#76b383'} transform={`rotate(${dx * 0.9} ${360 + dx} 1046)`} />
          ))}
          </g>
        </g>
        {/* Coffee mug. */}
        <rect x="2050" y="1070" width="80" height="76" rx="10" fill="#e5e7eb" />
        <path d="M2130 1086 q34 0 34 26 q0 26 -34 26" fill="none" stroke="#e5e7eb" strokeWidth="10" />
        <path className="mp-steam" d="M2075 1060 q-14 -26 0 -46 q14 -20 0 -44 M2104 1060 q-14 -26 0 -46 q14 -20 0 -44" fill="none" stroke="rgba(226,232,240,0.35)" strokeWidth="5" strokeLinecap="round" />
        {/* Small leafy plant on the right. */}
        <rect x="2300" y="1080" width="90" height="66" rx="8" fill="#334155" />
        {[[-40, 120], [-15, 150], [12, 140], [38, 110]].map(([dx, h], index) => (
          <path key={index} className="mp-leaf" d={`M${2345 + dx / 4} 1082 q${dx} ${-h / 2} ${dx * 1.4} ${-h}`} fill="none" stroke="#4d8f5c" strokeWidth="12" strokeLinecap="round" />
        ))}
      </svg>

      {/* Darkens the edges so the board stays the brightest thing on screen. */}
      <div className="mp-vignette" />
    </div>
  );
}
