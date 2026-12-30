// The card that shows a recording as it is made. The artboard is in it at a small size, since a browser
// does not lay out one that cannot be seen.
import { Button } from '@canvas/design';
import { ArtboardFrame } from './ArtboardFrame';
import type { Recorder, Recording as Now } from './recorder';

const ROOM = { width: 240, height: 180 };

export function Recording({ recorder, now }: { recorder: Recorder; now: Now }) {
  const { artboard, done, nth, of, turn } = now;
  const { width, height, name } = artboard;
  const scale = Math.min(ROOM.width / width, ROOM.height / height, 1);
  const label = `Recording ${name}`;
  return (
    <section className="dz-recording" aria-label={label}>
      <div className="dz-recording-screen" style={{ width: width * scale, height: height * scale }}>
        <div inert style={{ width, height, transform: `scale(${scale})` }}>
          <ArtboardFrame
            key={turn}
            host={recorder}
            id={artboard.id}
            name={`${name}, recording`}
            width={width}
            height={height}
          />
        </div>
      </div>
      <p>
        <strong>{label}</strong>
        <span>
          {of > 1 && `${nth} of ${of}, `}
          {Math.round(done * 100)}%
        </span>
      </p>
      <progress aria-label={label} max={1} value={done} />
      <Button size="sm" variant="secondary" onClick={recorder.stop}>
        Stop
      </Button>
    </section>
  );
}
