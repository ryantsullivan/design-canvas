// A video on a board shows its first frame, with a button to play it where it is.
import type { Box } from '../geometry';
import { Play } from '../icons';
import { toCanvas, toScreen } from '../view';
import type { BoardEditor, State } from './editor';
import type { Item } from './items';
import { assetUrl } from './media';

/** Smaller than this on the screen, a video has no room for its button. */
const LEAST = 64;
const MOST = 60;
const focus = (el: HTMLVideoElement | null) => el?.focus({ preventScroll: true });

export function Videos({
  editor,
  state,
  boxNow,
  free,
}: {
  editor: BoardEditor;
  state: State;
  boxNow: (item: Item) => Box;
  /** Whether a press is for a video, and not for a tool, a comment or moving the board. */
  free: boolean;
}) {
  const { layers, view, window: room, playing } = state;
  const seen = layers.flatMap((item) => {
    if (item.type !== 'video' || !item.src) return [];
    const b = toScreen(view, boxNow(item));
    const out = b.x > room.w || b.y > room.h || b.x + b.w < 0 || b.y + b.h < 0;
    const small = Math.min(b.w, b.h) < LEAST;
    if (item.id === playing) return [{ item, b }];
    if (out || small || !free) return [];
    // What lies over the middle would have the button on it.
    const middle = toCanvas(view, { x: b.x + b.w / 2, y: b.y + b.h / 2 });
    return editor.under(middle, () => true, layers) === item ? [{ item, b }] : [];
  });
  return (
    <div className="dz-videos">
      {seen.slice(0, MOST).map(({ item, b }) =>
        item.id === playing ? (
          <video
            key={item.id}
            // Its button is gone, so the keyboard goes on with the video.
            ref={focus}
            className="dz-video"
            src={assetUrl(editor.path, item.src!)}
            style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
            aria-label={item.alt || 'Video'}
            controls
            autoPlay
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key !== 'Escape') return;
              editor.focusCanvas();
              editor.play(null);
            }}
          />
        ) : (
          <button
            key={item.id}
            type="button"
            className="dz-play"
            aria-label={`Play ${item.alt || 'the video'}`}
            style={{ left: b.x + b.w / 2, top: b.y + b.h / 2 }}
            // Another button than the first moves the board, as anywhere.
            onPointerDown={(e) => e.button === 0 && e.stopPropagation()}
            onClick={() => editor.play(item.id)}
          >
            <Play size={20} aria-hidden="true" />
          </button>
        ),
      )}
    </div>
  );
}
