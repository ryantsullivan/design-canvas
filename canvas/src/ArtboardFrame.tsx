import { memo, useEffect, useRef } from 'react';
import type { Artboard } from './design';
import { focusFrame } from './heldKeys';
import type { FromFrame, ToFrame } from './protocol';
import { FRAME } from './studio';

/** Who a frame talks to: the editor, or whatever else shows an artboard. */
export interface Host {
  attach(id: string, post: (message: ToFrame) => void): () => void;
  heard(id: string, message: FromFrame): void;
  /** The page of a frame, where it cannot be loaded from the studio. */
  readonly page?: string;
}

/**
 * One artboard's running code, in a frame that cannot reach the page: sandboxed without an origin, so
 * the two talk only over a port. The page's own overlay sits above it and takes the pointer,
 * except while the person retypes text. An artboard that is played has a frame of its own.
 */
export const ArtboardFrame = memo(function ArtboardFrame({
  host,
  id,
  name,
  width,
  height,
  reachable = false,
}: Pick<Artboard, 'id' | 'name' | 'width' | 'height'> & {
  host: Host;
  /** Whether Tab goes into it. */
  reachable?: boolean;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const frame = ref.current!;
    let port: MessagePort | undefined;
    const detach = host.attach(id, (message) => {
      if (message.type === 'retype')
        focusFrame(
          frame,
          (typed) => port?.postMessage({ type: 'press', typed } satisfies ToFrame),
          () => port?.postMessage({ type: 'left' } satisfies ToFrame),
        );
      port?.postMessage(message);
    });
    // Only the first word counts: it is said before any of the artboard's own code runs.
    const hear = (e: MessageEvent<FromFrame>) => {
      if (port || e.source !== frame.contentWindow || !e.ports[0]) return;
      port = e.ports[0];
      port.onmessage = (e: MessageEvent<FromFrame>) => host.heard(id, e.data);
      // One that had the keyboard before its page was there has yet to pass it on to it.
      if (document.activeElement === frame) {
        frame.blur();
        frame.focus();
      }
      host.heard(id, { type: 'ready' });
    };
    addEventListener('message', hear);
    // Only now, so the frame's first word is heard.
    if (host.page) frame.srcdoc = host.page;
    else frame.src = FRAME;
    return () => {
      detach();
      port?.close();
      removeEventListener('message', hear);
    };
  }, [host, id]);
  return (
    <iframe
      ref={ref}
      className="dz-frame"
      title={name}
      sandbox="allow-scripts"
      tabIndex={reachable ? 0 : -1}
      style={{ width, height }}
    />
  );
});
