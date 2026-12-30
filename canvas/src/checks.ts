// Keeps what the studio finds wrong with a design up to date: asks for a check after every change, and
// sends along what the frames measured of the artboards they drew.
import type { Drawing } from './protocol';
import type { Finding, Look, Measured, Report } from './studio';

/** How long the design has to stand still before it is checked. */
const QUIET = 400;
/** How often the studio is sent a measurement it does not take. */
const TRIES = 5;

interface Held extends Measured {
  /** Whether the studio has it. */
  taken: boolean;
  tries: number;
}

export class Checks {
  private held = new Map<string, Held>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private again = false;
  private failures = 0;
  /** How long the studio took for the last check. A large design is checked less often. */
  private took = 0;
  private closed = false;

  constructor(
    private readonly ask: (measured: Measured[]) => Promise<Report>,
    /** How an artboard looks now, or null when it does not draw. */
    private readonly now: (artboard: string) => Look | null,
    /** Called as a check starts. What it gives back is called with the findings. */
    private readonly begin: () => (findings: Finding[]) => void,
  ) {}

  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  /** Check once nothing has changed for a moment. */
  soon(wait = Math.max(QUIET, 2 * this.took)) {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), wait);
  }

  /** Take what a frame measured of an artboard. */
  measured(artboard: string, look: Look, drawn: Drawing[]) {
    this.held.set(artboard, { artboard, look, drawn, taken: false, tries: 0 });
    this.soon();
  }

  /** The studio may have forgotten everything, as after a restart. */
  forgotten() {
    for (const held of this.held.values()) Object.assign(held, { taken: false, tries: 0 });
  }

  private async run() {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    const isNow = (h: Held) => JSON.stringify(h.look) === JSON.stringify(this.now(h.artboard));
    for (const [id, held] of this.held) if (!this.now(id)) this.held.delete(held.artboard);
    const due = [...this.held.values()].filter((h) => !h.taken && h.tries < TRIES && isNow(h));
    const show = this.begin();
    const began = Date.now();
    try {
      const report = await this.ask(
        due.map(({ artboard, look, drawn }) => ({ artboard, look, drawn })),
      );
      if (this.closed) return;
      this.failures = 0;
      this.took = Math.min(Date.now() - began, 5000);
      for (const held of due) held.tries++;
      // One that came while the studio was at work on the one before it is not taken yet.
      for (const held of due) held.taken = true;
      for (const held of this.held.values())
        if (report.unmeasured.includes(held.artboard)) held.taken = false;
      show(report.findings);
      // The person's last change can reach the studio after what was measured of it.
      const late = [...this.held.values()].filter((h) => !h.taken && h.tries < TRIES && isNow(h));
      if (late.length > 0) this.soon(QUIET * 2 ** Math.max(...late.map((h) => h.tries)));
    } catch {
      // What was found stays on show. The connection's own notice says that the studio is away.
      this.soon(Math.min(1000 * 2 ** this.failures++, 30_000));
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        this.soon();
      }
    }
  }
}
