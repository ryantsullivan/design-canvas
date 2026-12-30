import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

/** Things that a picture of a page can easily get wrong. */
export default function Odd() {
  const list = useRef<HTMLDivElement>(null);
  const size = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(0);
  const [seen, setSeen] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    list.current!.scrollTop = 60;
    const watch = new ResizeObserver(([e]) => setWide(Math.round(e!.contentRect.width)));
    watch.observe(size.current!);
    const see = new IntersectionObserver(([e]) => setSeen(e!.isIntersecting));
    see.observe(size.current!);
    const t = setTimeout(() => setOn(true), 100);
    return () => {
      watch.disconnect();
      see.disconnect();
      clearTimeout(t);
    };
  }, []);
  return (
    <main style={{ padding: 12, display: 'grid', gap: 8, fontSize: 14 }}>
      <style>{`:root { --odd: 3px } @property --turn { syntax: '<angle>'; inherits: false; initial-value: 0deg } @keyframes turn { to { --turn: 360deg } } .dial { animation: turn 1s linear infinite; background: conic-gradient(var(--color-accent) var(--turn), var(--color-surface-sunken, #eee) 0) }`}</style>
      <div
        ref={list}
        style={{ height: 60, overflow: 'auto', border: 'var(--odd) solid var(--color-accent)' }}
      >
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div key={n} style={{ height: 30, background: n < 3 ? '#f00' : undefined }}>
            Row {n} &amp; “more” &lt;b&gt;
          </div>
        ))}
      </div>
      <div ref={size}>
        {wide} px, {seen ? 'seen' : 'not seen'}, {on ? 'later' : 'now'}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input defaultValue="typed" style={{ width: 80 }} />
        <input type="checkbox" defaultChecked />
        <select defaultValue="two">
          <option>one</option>
          <option>two</option>
        </select>
        <div className="dial" style={{ width: 40, height: 40, borderRadius: 20 }} />
        <AnimatePresence>
          {!on && <motion.b exit={{ opacity: 0, y: 40 }}>Leaves</motion.b>}
        </AnimatePresence>
        {on && (
          <motion.b initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring' }}>
            Springs
          </motion.b>
        )}
      </div>
      <button
        style={{ backdropFilter: 'blur(2px)', boxShadow: '0 4px 12px rgb(0 0 0 / .3)', width: 90 }}
      >
        Button
      </button>
    </main>
  );
}
