import { useEffect, useRef, useState, type CSSProperties } from 'react';
import film from '../assets/two-colours.webm';

const at = (left: number, top: number, width: number, height: number): CSSProperties => ({
  position: 'absolute',
  left,
  top,
  width,
  height,
});
const [RED, GREEN, BLUE] = ['#c00000', '#00a000', '#0000c0'];

/** What an artboard may do with what moves, once that is under way. */
export default function Turns() {
  const [held, setHeld] = useState(false);
  const faster = useRef<HTMLDivElement>(null);
  const long = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const moves = [{ transform: 'none' }, { transform: 'translateX(300px)' }];
    const run = faster.current!.animate(moves, { duration: 3000, fill: 'forwards' });
    const pen = chart.current!.getContext('2d')!;
    pen.fillStyle = GREEN;
    pen.fillRect(0, 0, 60, 30);
    const timers = [
      setTimeout(() => long.current!.scrollTo({ top: 600, behavior: 'smooth' }), 200),
      setTimeout(() => (list.current!.scrollTop = 40), 300),
      setTimeout(() => {
        setHeld(true);
        run.playbackRate = 2;
      }, 500),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <main style={{ background: '#fff', height: 300 }}>
      <style>{`@keyframes along { to { transform: translateX(300px) } }`}</style>
      <div
        style={{
          ...at(0, 0, 20, 20),
          background: RED,
          animation: 'along 3s linear forwards',
          animationPlayState: held ? 'paused' : 'running',
        }}
      />
      <div ref={faster} style={{ ...at(0, 30, 20, 20), background: RED }} />
      <video
        src={film}
        autoPlay
        muted
        onLoadedMetadata={(e) => (e.currentTarget.currentTime = 1.2)}
        style={at(0, 60, 60, 40)}
      />
      <video
        src={film}
        autoPlay
        muted
        onLoadedMetadata={(e) => (e.currentTarget.currentTime = 1.7)}
        onEnded={(e) => void e.currentTarget.play()}
        style={at(80, 60, 60, 40)}
      />
      <video src={film} preload="none" style={at(160, 60, 60, 40)} />
      <div ref={long} style={{ ...at(0, 120, 60, 50), overflow: 'hidden' }}>
        <div style={{ height: 150 }} />
        <div style={{ height: 300, background: GREEN }} />
        <div style={{ height: 300, background: BLUE }} />
      </div>
      <div ref={list} style={{ ...at(100, 120, 100, 100), overflow: 'hidden' }}>
        <div style={{ position: 'sticky', top: 0, height: 20, background: RED, zIndex: 1 }} />
        <div style={{ height: 60 }}>
          <div
            style={{
              position: 'fixed',
              left: 300,
              top: 200,
              width: 40,
              height: 40,
              background: BLUE,
            }}
          />
        </div>
        <canvas ref={chart} width={60} height={30} style={{ display: 'block' }} />
        <div style={{ height: 200 }} />
      </div>
    </main>
  );
}
