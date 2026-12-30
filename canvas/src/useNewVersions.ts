// Versions are made outside the canvas, by a commit. So the list of them is read again when the person comes
// back to the page, and every few seconds for as long as something is not in a version yet.
import { useEffect, useRef } from 'react';

const OFTEN = 3000;

/** Call `read` for a new list then. The next time is counted from the last of the `answers`, a failed one
 * too, however long that took. */
export function useNewVersions(read: () => void, waits: boolean, answers: number) {
  const last = useRef(read);
  useEffect(() => {
    last.current = read;
  });
  useEffect(() => {
    const back = () => last.current();
    addEventListener('focus', back);
    return () => removeEventListener('focus', back);
  }, []);
  useEffect(() => {
    if (!waits) return;
    const next = setInterval(() => {
      // One that is hidden is read when the person is back.
      if (document.visibilityState !== 'visible') return;
      clearInterval(next);
      last.current();
    }, OFTEN);
    return () => clearInterval(next);
  }, [waits, answers]);
}
