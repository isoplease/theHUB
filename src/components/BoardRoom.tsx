// The room the Mind Palace board hangs in: a concrete wall the board is fixed to, and a
// wooden floor drawn in real 3D perspective. Panning moves the wall with the board, while the
// floor's vanishing point follows the board, so the floor lines turn as you move (parallax).
// Self-contained: BoardRoom.tsx + BoardRoom.css + the two room textures in assets/board.
import floorTexture from '../assets/board/room-floor.webp';
import wallTexture from '../assets/board/room-wall.webp';
import { ROOM_FLOOR_GAP } from '../services/board';
import './BoardRoom.css';

interface BoardRoomProps {
  readonly view: { x: number; y: number; zoom: number };
  readonly boardWidth: number;
  readonly boardHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

// Texture sizes in board pixels (the wall and floor scale together with the board).
const WALL_TILE = 1400;
const FLOOR_TILE_WIDTH = 900;
const FLOOR_TILE_DEPTH = 1800;
const BASEBOARD = 36;
const FLOOR_TILT = 78;

export function BoardRoom({ view, boardWidth, boardHeight, viewportWidth, viewportHeight }: BoardRoomProps) {
  const { x, y, zoom } = view;
  const floorTop = y + (boardHeight * (1 + ROOM_FLOOR_GAP)) * zoom;
  const floorVisible = floorTop < viewportHeight;
  const boardCentreX = x + (boardWidth * zoom) / 2;
  // A wide floor plane so its far edges never show while panning.
  const planeWidth = Math.max(viewportWidth, 400) * 6;
  const planeLeft = boardCentreX - planeWidth / 2;
  // The floor plane is tilted towards the viewer; it must stay in front of the camera
  // (its near edge closer than the perspective distance), or the browser cannot draw it.
  const perspective = Math.max(240, 1300 * zoom);
  const planeHeight = (perspective * 0.97) / Math.sin((FLOOR_TILT * Math.PI) / 180);

  return (
    <div className="board-room" aria-hidden="true">
      <div
        className="board-room-wall"
        style={{
          backgroundImage: `url(${wallTexture})`,
          backgroundSize: `${WALL_TILE * zoom}px ${WALL_TILE * zoom}px`,
          backgroundPosition: `${x}px ${y}px`,
          bottom: floorVisible ? Math.max(0, viewportHeight - floorTop) : 0,
        }}
      />
      {floorVisible && (
        <>
          <div
            className="board-room-floor"
            style={{
              top: floorTop,
              perspective: `${perspective}px`,
              perspectiveOrigin: `${boardCentreX}px 0px`,
            }}
          >
            <div
              className="board-room-floor-plane"
              style={{
                left: planeLeft,
                width: planeWidth,
                height: planeHeight,
                transform: `rotateX(${FLOOR_TILT}deg)`,
                backgroundImage: `linear-gradient(105deg, transparent 0%, rgba(255, 236, 205, 0.16) 12%, transparent 22%, transparent 30%, rgba(255, 236, 205, 0.12) 40%, transparent 50%), url(${floorTexture})`,
                backgroundSize: `100% 100%, ${FLOOR_TILE_WIDTH * zoom}px ${FLOOR_TILE_DEPTH * zoom}px`,
                backgroundPosition: `0 0, ${x - planeLeft}px 0px`,
              }}
            />
          </div>
          <div className="board-room-baseboard" style={{ top: floorTop - BASEBOARD * zoom, height: BASEBOARD * zoom }} />
        </>
      )}
      {/* The board's shadow on the wall. */}
      <div
        className="board-room-shadow"
        style={{
          left: x + 14 * zoom,
          top: y + 22 * zoom,
          width: boardWidth * zoom,
          height: boardHeight * zoom,
          boxShadow: `0 ${30 * zoom}px ${90 * zoom}px ${10 * zoom}px rgba(0, 0, 0, 0.6)`,
        }}
      />
      {/* Window light from the left and a soft vignette; fixed to the window, so the room moves under them. */}
      <div className="board-room-light" />
    </div>
  );
}
