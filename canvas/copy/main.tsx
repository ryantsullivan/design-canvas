// The page of an export: a design that plays by itself, from one file and with no network.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { ToolbarButton, ToolbarSeparator, TooltipProvider } from '@canvas/design';
import '@canvas/design/styles.css';
import '../src/canvas.css';
import './copy.css';
import { deviceOf } from '../src/flows';
import { Maximize, Moon, Sun } from '../src/icons';
import { Device, NARROW, PlayBar, Screens } from '../src/Play';
import { readCopy } from './data';
import { Show } from './show';

const useShow = (show: Show) => useSyncExternalStore(show.subscribe, show.getState);

function Prototype({ show }: { show: Show }) {
  const state = useShow(show);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  return (
    <main className="dz-cover" aria-label={state.design.title}>
      <PlayBar editor={show} state={state}>
        <ToolbarSeparator />
        <ToolbarButton
          label={state.dark ? 'Show in light' : 'Show in dark'}
          onClick={show.toggleDark}
        >
          {state.dark ? (
            <Sun size={16} aria-hidden="true" />
          ) : (
            <Moon size={16} aria-hidden="true" />
          )}
        </ToolbarButton>
        {document.fullscreenEnabled && (
          <ToolbarButton
            label="Full screen"
            pressed={full}
            onClick={() =>
              void (
                full ? document.exitFullscreen() : document.documentElement.requestFullscreen()
              ).catch(() => {})
            }
          >
            <Maximize size={16} aria-hidden="true" />
          </ToolbarButton>
        )}
      </PlayBar>
      <Device editor={show} state={state} />
      <div className="dc-sr-only" aria-live="polite">
        {state.spoken}
      </div>
    </main>
  );
}

/**
 * One artboard as a page of its own. A desktop screen fills the window, as the product would, and on a
 * phone every screen does. Elsewhere one made for a smaller device keeps its size if there is room.
 */
function Page({ show }: { show: Show }) {
  const state = useShow(show);
  useEffect(() => {
    const made = show.copy.artboards[0]!;
    const device = deviceOf(made);
    const fit = () => {
      if (device === 'desktop' || (device !== 'none' && innerWidth <= NARROW))
        show.size(innerWidth, innerHeight);
      else if (device !== 'none')
        show.size(Math.min(made.width, innerWidth), Math.min(made.height, innerHeight));
    };
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [show]);
  return (
    <main className="dz-page" aria-label={show.copy.artboards[0]!.name}>
      <div className="dz-page-artboard" style={sizeOf(state.design.artboards[0]!)}>
        {state.playing && <Screens editor={show} state={state} playing={state.playing} />}
      </div>
    </main>
  );
}
const sizeOf = ({ width, height }: { width: number; height: number }) => ({ width, height });

const show = new Show(readCopy());
show.player.play(show.copy.start, 'full');
createRoot(document.getElementById('root')!).render(
  <TooltipProvider>
    {show.copy.shows === 'page' ? <Page show={show} /> : <Prototype show={show} />}
  </TooltipProvider>,
);
