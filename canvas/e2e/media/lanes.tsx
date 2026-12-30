import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import film from '../assets/two-colours.webm';

// A mark crosses each lane in two seconds, each by another way to move.
const FAR = 340;
const css = `
@keyframes cross { from { transform: translateX(0) } to { transform: translateX(${FAR}px) } }
.lane { position: relative; height: 30px; }
.mark, .before::before { position: absolute; left: 0; top: 0; width: 30px; height: 30px; background: var(--color-accent); }
.keyframes, .before::before { animation: cross 2s linear both; }
.before::before { content: ''; }
.moves { transition: left 1s linear; }
@media (prefers-reduced-motion: reduce) { .keyframes { animation: none } }
`;

function Lane({ children }: { children: ReactNode }) {
  return <div className="lane">{children}</div>;
}

function Script() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const to = [{ transform: 'translateX(0)' }, { transform: `translateX(${FAR}px)` }];
    ref.current!.animate(to, { duration: 2000, fill: 'both' });
  }, []);
  return <div ref={ref} className="mark" />;
}

function Canvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const pen = ref.current!.getContext('2d')!;
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      pen.clearRect(0, 0, 370, 30);
      pen.fillStyle = getComputedStyle(ref.current!).color;
      pen.fillRect(((now - start) / 2000) * FAR, 0, 30, 30);
      frame = requestAnimationFrame(draw);
    };
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <canvas
      ref={ref}
      width={370}
      height={30}
      style={{ display: 'block', color: 'var(--color-accent)' }}
    />
  );
}

function Counter() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setN((Date.now() - start) / 2000), 20);
    return () => clearInterval(timer);
  }, []);
  return <div className="mark" style={{ left: n * FAR }} />;
}

function Late() {
  const [there, setThere] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setThere(true), 500);
    return () => clearTimeout(timer);
  }, []);
  return <div className="mark moves" style={{ left: there ? FAR : 0 }} />;
}

export default function Lanes() {
  return (
    <main style={{ width: 400, height: 300, background: 'var(--color-surface)' }}>
      <style>{css}</style>
      <Lane>
        <div className="mark keyframes" />
      </Lane>
      <Lane>
        <div className="before" />
      </Lane>
      <Lane>
        <Script />
      </Lane>
      <Lane>
        <motion.div
          className="mark"
          initial={{ x: 0 }}
          animate={{ x: FAR }}
          transition={{ duration: 2, ease: 'linear' }}
        />
      </Lane>
      <Lane>
        <Canvas />
      </Lane>
      <Lane>
        <Counter />
      </Lane>
      <Lane>
        <svg width="400" height="30" style={{ display: 'block' }}>
          <rect width="30" height="30" fill="var(--color-accent)">
            <animate attributeName="x" from="0" to={FAR} dur="2s" fill="freeze" />
          </rect>
        </svg>
      </Lane>
      <Lane>
        <Late />
      </Lane>
      <video
        src={film}
        autoPlay
        muted
        loop
        style={{ display: 'block', width: 400, height: 60, objectFit: 'cover' }}
      />
    </main>
  );
}
