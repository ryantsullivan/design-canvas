// The time of an artboard that is recorded. It stands still until the page asks for the next picture,
// so each one is what shows at exactly that moment, however long a picture takes to make. Put in place
// before any of the artboard's code runs, which then sees no other time.

/** How many times in a second an artboard may draw, whatever the video has. */
export const TICKS = 60;
const TICK = 1000 / TICKS;
/** Timers in one tick, for one that sets the next without end. */
const MOST = 2000;

// The browser's own, for what has to go on while the artboard's time stands still.
const later = window.setTimeout.bind(window);
const drawn = window.requestAnimationFrame.bind(window);
export const nowOf = performance.now.bind(performance);
const RealDate = Date;

const { port1, port2 } = new MessageChannel();
const hops: (() => void)[] = [];
port1.onmessage = () => hops.shift()?.();
/** Let everything that waits have its turn. A timer would be slowed down in a tab that is not in front. */
const hop = () =>
  new Promise<void>((done) => {
    hops.push(done);
    port2.postMessage(null);
  });

/** Let the browser lay out and draw, unless it does not, as in a tab that is not in front. */
export async function painted() {
  if (!document.hidden) {
    await new Promise<void>((done) => {
      drawn(() => done());
      later(done, 100);
    });
  }
  await hop();
}

/** Wait for `there`, for as long as it is worth it. */
export async function until(there: () => boolean, patience: number) {
  for (const end = nowOf() + patience; !there() && nowOf() < end;) await painted();
}

/** An animation or a film and where it stands: what it was at, and when, in milliseconds. */
interface Runs {
  at: number;
  since: number;
  /** How fast it went when it was last looked at, and when that was. */
  rate: number;
  seen: number;
  /** Where it was last put. When it is elsewhere, the artboard moved it. */
  put?: number;
}

/** A box that scrolls smoothly from one place to another. */
interface Glide {
  from: [number, number];
  to: [number, number];
  since: number;
  lasts: number;
  /** What the box itself says of the places it stops at, which do not count on the way. */
  snap: [string, string];
}

/** How a browser scrolls: longer for a longer way, up to a point, and slow at both ends. */
const lasts = (way: number) => (1000 * Math.min(Math.sqrt(way), 43)) / 60;
const eased = (t: number) => t * t * (3 - 2 * t);

/** The people who watch a video see it move, whatever the one who makes it has set. */
const moves = (query: string) =>
  query
    .replace(/\(\s*prefers-reduced-motion\s*(:\s*reduce\s*)?\)/gi, '(max-width: 0px)')
    .replace(/\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/gi, '(min-width: 0px)');

/** The same for the rules of style sheets. */
export function moveAll(rules: CSSRuleList) {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule && rule.media.mediaText.includes('prefers-reduced-motion'))
      rule.media.mediaText = moves(rule.media.mediaText);
    if ('cssRules' in rule) moveAll(rule.cssRules as CSSRuleList);
  }
}

export class Clock {
  /** How far it is, in ticks. */
  private tick = 0;
  private readonly start = nowOf();
  private readonly date = RealDate.now();
  private ids = 1e9;
  private timers = new Map<number, { due: number; every?: number; run: () => void }>();
  private frames = new Map<number, FrameRequestCallback>();
  private running = new WeakMap<Animation, Runs>();
  /** What the artboard itself paused. */
  private resting = new WeakSet<Animation>();
  /** The ones of a style that the artboard has a hand in, for which the style no longer counts. */
  private scripted = new WeakSet<Animation>();
  private films = new WeakMap<HTMLMediaElement, Runs>();
  /** How far apart the pictures of a film are, by the closest that it gave out. */
  private apart = new WeakMap<HTMLMediaElement, number>();
  /** Films that the artboard put somewhere else. */
  private moved = new WeakSet<HTMLMediaElement>();
  /** Films that came to their end. */
  private over = new WeakSet<HTMLMediaElement>();
  private glides = new Map<Element, Glide>();
  /** The films and sounds that the artboard wants to play. */
  private playing = new Set<HTMLMediaElement>();
  private drawings = new WeakMap<SVGSVGElement, number>();
  /** Set while timers run, which each see the moment they are due. */
  private moment: number | null = null;

  /** Milliseconds since the recording began. */
  get time() {
    return this.moment ?? this.tick * TICK;
  }

  private readonly pause = Animation.prototype.pause;
  private readonly still = HTMLMediaElement.prototype.pause;
  private readonly seek = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    'currentTime',
  )!.set!;
  private readonly scroll = Element.prototype.scrollTo as (
    this: Element,
    how: ScrollToOptions,
  ) => void;

  constructor(private readonly root: Document = document) {
    this.keepTime();
    this.holdTimers();
    this.holdAnimations();
    this.holdFilms();
    this.holdScrolls();
    const matches = window.matchMedia.bind(window);
    window.matchMedia = (query) => matches(moves(query));
  }

  private keepTime() {
    const now = () => this.date + Math.floor(this.time);
    performance.now = () => this.start + this.time;
    Object.defineProperty(AnimationTimeline.prototype, 'currentTime', {
      configurable: true,
      get: () => this.start + this.time,
    });
    window.Date = new Proxy(RealDate, {
      construct: (Real, args: [], target) =>
        Reflect.construct(Real, args.length === 0 ? [now()] : args, target) as Date,
      apply: () => new RealDate(now()).toString(),
      get: (Real, name) => (name === 'now' ? now : (Reflect.get(Real, name) as unknown)),
    });
  }

  private holdTimers() {
    const own = (id: unknown) => typeof id === 'number' && id >= 1e9;
    const [clear, stop] = [
      window.clearTimeout.bind(window),
      window.cancelAnimationFrame.bind(window),
    ];
    const add = (what: unknown, wait: unknown, args: unknown[], repeats: boolean) => {
      const id = this.ids++;
      const run = () => typeof what === 'function' && (what as (...a: unknown[]) => void)(...args);
      // As in a browser, one that sets itself again takes a moment each time.
      const after = Math.max(repeats ? 4 : 1, Number(wait) || 0);
      this.timers.set(id, { due: this.time + after, every: repeats ? after : undefined, run });
      return id;
    };
    const drop = (id?: number) => {
      if (own(id)) this.timers.delete(id!);
      else clear(id);
    };
    const set = window as unknown as Record<string, unknown>;
    set.setTimeout = (what: unknown, wait?: number, ...args: unknown[]) =>
      add(what, wait, args, false);
    set.setInterval = (what: unknown, wait?: number, ...args: unknown[]) =>
      add(what, wait, args, true);
    set.clearTimeout = set.clearInterval = drop;
    set.requestIdleCallback = (run: IdleRequestCallback) =>
      add(() => run({ didTimeout: false, timeRemaining: () => 10 }), 1, [], false);
    set.cancelIdleCallback = drop;
    set.requestAnimationFrame = (run: FrameRequestCallback) => {
      const id = this.ids++;
      this.frames.set(id, run);
      return id;
    };
    set.cancelAnimationFrame = (id: number) => {
      if (own(id)) this.frames.delete(id);
      else stop(id);
    };
  }

  private holdAnimations() {
    const { running, resting, scripted } = this;
    const { play, pause, reverse } = Animation.prototype;
    const stateOf = Object.getOwnPropertyDescriptor(Animation.prototype, 'playState')!.get!;
    // It does not run by itself for even a moment, and still says that it runs.
    Object.defineProperty(Animation.prototype, 'playState', {
      configurable: true,
      get(this: Animation) {
        const state = stateOf.call(this) as AnimationPlayState;
        return state === 'paused' && running.has(this) && !resting.has(this) ? 'running' : state;
      },
    });
    const begin = Element.prototype.animate;
    const adopt = (a: Animation, at: number) => this.adopt(a, at);
    // When it began is told in the artboard's time.
    const began = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime')!;
    const now = () => this.start + this.time;
    const beganAt = (runs: Runs, rate: number) => this.start + runs.since - runs.at / (rate || 1);
    Object.defineProperty(Animation.prototype, 'startTime', {
      configurable: true,
      get(this: Animation) {
        const runs = running.get(this);
        return runs && !resting.has(this)
          ? beganAt(runs, this.playbackRate)
          : (began.get!.call(this) as unknown);
      },
      set(this: Animation, at: number | null) {
        if (at === null) return began.set!.call(this, at);
        resting.delete(this);
        adopt(this, (now() - Number(at)) * this.playbackRate);
      },
    });
    Element.prototype.animate = function (this: Element, ...args) {
      const made = begin.apply(this, args);
      adopt(made, 0);
      return made;
    };
    Animation.prototype.pause = function (this: Animation) {
      resting.add(this);
      scripted.add(this);
      pause.call(this);
    };
    // Each goes on from where it stands.
    for (const [name, native] of [
      ['play', play],
      ['reverse', reverse],
    ] as const)
      Animation.prototype[name] = function (this: Animation) {
        resting.delete(this);
        scripted.add(this);
        native.call(this);
        adopt(this, Number(this.currentTime ?? 0));
      };
  }

  private holdFilms() {
    const { playing, films, moved, over, still, seek } = this;
    const media = HTMLMediaElement.prototype;
    const { get: at } = Object.getOwnPropertyDescriptor(media, 'currentTime')!;
    const { get: ended } = Object.getOwnPropertyDescriptor(media, 'ended')!;
    const put = (film: HTMLMediaElement, to: number) => {
      over.delete(film);
      moved.add(film);
      seek.call(film, to);
    };
    Object.defineProperty(media, 'currentTime', {
      configurable: true,
      get: at,
      set(this: HTMLMediaElement, to: number) {
        put(this, to);
      },
    });
    media.fastSeek = function (this: HTMLMediaElement, to: number) {
      put(this, to);
    };
    Object.defineProperty(media, 'ended', {
      configurable: true,
      get(this: HTMLMediaElement) {
        return over.has(this) || (ended!.call(this) as boolean);
      },
    });
    media.play = function (this: HTMLMediaElement) {
      if (!playing.has(this)) {
        if (this.ended) put(this, 0);
        // It goes on from where it stands.
        else if (films.has(this)) moved.add(this);
        playing.add(this);
        queueMicrotask(() => {
          this.dispatchEvent(new Event('play'));
          this.dispatchEvent(new Event('playing'));
        });
      }
      return Promise.resolve();
    };
    media.pause = function (this: HTMLMediaElement) {
      if (playing.delete(this)) queueMicrotask(() => this.dispatchEvent(new Event('pause')));
      still.call(this);
    };
    Object.defineProperty(media, 'paused', {
      configurable: true,
      get(this: HTMLMediaElement) {
        return !playing.has(this);
      },
    });
  }

  /** What scrolls smoothly does so in the artboard's time. */
  private holdScrolls() {
    const box = Element.prototype;
    const { scrollBy, scrollIntoView } = box;
    const page = () => document.scrollingElement ?? document.documentElement;
    const smooth = (el: Element, how: ScrollBehavior = 'auto') =>
      how === 'smooth' ||
      (how === 'auto' &&
        getComputedStyle(el === page() ? document.documentElement : el).scrollBehavior ===
          'smooth');
    /** Let `move` scroll some boxes at once, and those that do it smoothly begin on their way. */
    const go = (boxes: Element[], how: ScrollBehavior | undefined, move: () => void) => {
      for (const el of boxes) this.land(el);
      const from = boxes.map((el): [number, number] => [el.scrollLeft, el.scrollTop]);
      move();
      for (const [n, el] of boxes.entries()) {
        const to: [number, number] = [el.scrollLeft, el.scrollTop];
        const way = Math.max(Math.abs(to[0] - from[n]![0]), Math.abs(to[1] - from[n]![1]));
        if (way > 0 && smooth(el, how)) this.glide(el, from[n]!, to, lasts(way));
      }
    };
    type Ask = [ScrollToOptions?] | [number, number];
    const asked = (ask: Ask): ScrollToOptions =>
      typeof ask[0] === 'object' || ask.length < 2
        ? { ...(ask[0] as ScrollToOptions | undefined) }
        : { left: Number(ask[0]), top: Number(ask[1]) };
    const over = (native: (how: ScrollToOptions) => void) =>
      function (this: Element, ...ask: Ask) {
        const how = asked(ask);
        go([this], how.behavior, () => native.call(this, { ...how, behavior: 'instant' }));
      };
    box.scrollTo = box.scroll = over(this.scroll) as typeof box.scrollTo;
    box.scrollBy = over(scrollBy) as typeof box.scrollBy;
    window.scrollTo = window.scroll = ((...ask: []) =>
      page().scrollTo(...ask)) as typeof window.scrollTo;
    window.scrollBy = ((...ask: []) => page().scrollBy(...ask)) as typeof window.scrollBy;
    box.scrollIntoView = function (this: Element, ask?: boolean | ScrollIntoViewOptions) {
      const how = typeof ask === 'object' ? ask : { block: ask === false ? 'end' : 'start' };
      const boxes: Element[] = [];
      for (let el = this.parentElement; el; el = el.parentElement) boxes.push(el);
      go(boxes, (how as ScrollIntoViewOptions).behavior, () =>
        scrollIntoView.call(this, { ...(how as ScrollIntoViewOptions), behavior: 'instant' }),
      );
    };
    for (const [name, side] of [
      ['scrollTop', 'top'],
      ['scrollLeft', 'left'],
    ] as const) {
      const own = Object.getOwnPropertyDescriptor(box, name)!;
      Object.defineProperty(box, name, {
        ...own,
        set(this: Element, to: number) {
          this.scrollTo({ [side]: Number(to) });
        },
      });
    }
  }

  private glide(el: Element, from: [number, number], to: [number, number], lasts: number) {
    const { style } = el as HTMLElement;
    const name = 'scroll-snap-type';
    const snap: Glide['snap'] = [style.getPropertyValue(name), style.getPropertyPriority(name)];
    style.setProperty(name, 'none', 'important');
    this.glides.set(el, { from, to, since: this.time, lasts, snap });
    this.scroll.call(el, { left: from[0], top: from[1], behavior: 'instant' });
  }

  /** A box is no longer on its way, wherever it is. */
  private land(el: Element) {
    const glide = this.glides.get(el);
    if (!glide) return;
    this.glides.delete(el);
    const { style } = el as HTMLElement;
    if (glide.snap[0]) style.setProperty('scroll-snap-type', glide.snap[0], glide.snap[1]);
    else style.removeProperty('scroll-snap-type');
  }

  /** Go on to a tick, one after another. */
  async to(tick: number) {
    while (this.tick < tick) {
      await this.runTimers((this.tick + 1) * TICK);
      this.tick++;
      const frames = [...this.frames.entries()];
      const now = performance.now();
      for (const [id, run] of frames) {
        // One may take another back.
        if (this.frames.delete(id)) guarded(() => run(now));
      }
      await this.settle();
    }
  }

  private async runTimers(end: number) {
    for (let n = 0; n < MOST; n++) {
      let next: number | undefined;
      let due = end;
      for (const [id, timer] of this.timers) {
        if (timer.due < due || (timer.due === due && next === undefined))
          [next, due] = [id, timer.due];
      }
      if (next === undefined) break;
      const timer = this.timers.get(next)!;
      this.moment = Math.max(this.time, timer.due);
      if (timer.every) timer.due += timer.every;
      else this.timers.delete(next);
      guarded(timer.run);
      await null;
    }
    this.moment = null;
  }

  /** Let what was set off come to rest: a component may draw, and in turn set something. */
  async settle() {
    for (let n = 0; n < 4; n++) await hop();
    this.animate();
  }

  /** Where something is now. When its speed changed, that counts from when it was last looked at. */
  private placeOf(runs: Runs, rate: number): number {
    if (runs.rate !== rate) {
      runs.at += (runs.seen - runs.since) * runs.rate;
      [runs.since, runs.rate] = [runs.seen, rate];
    }
    runs.seen = this.time;
    return runs.at + (this.time - runs.since) * rate;
  }

  /** Whether the style of an element holds an animation of that style where it is. */
  private held(a: Animation): boolean {
    if (!(a instanceof CSSAnimation) || this.scripted.has(a)) return false;
    const { target, pseudoElement } = a.effect as KeyframeEffect;
    if (!target) return false;
    const style = getComputedStyle(target, pseudoElement);
    const states = style.animationPlayState.split(', ');
    const n = style.animationName.split(', ').lastIndexOf(a.animationName);
    return states[Math.max(0, n) % states.length] === 'paused';
  }

  /** Take over the time of an animation, which stands at `at` now. */
  private adopt(a: Animation, at: number): Runs {
    const now = this.time;
    const runs: Runs = { at, since: now, rate: a.playbackRate, seen: now };
    if (a.timeline && a.timeline !== this.root.timeline) return runs;
    this.pause.call(a);
    a.currentTime = runs.put = at;
    this.running.set(a, runs);
    return runs;
  }

  /** Put every animation where it is at this time. */
  private animate() {
    for (const a of this.root.getAnimations()) {
      if (this.resting.has(a) || (a.timeline && a.timeline !== this.root.timeline)) continue;
      let runs = this.running.get(a);
      if (!runs) {
        // Paused in a style, or done.
        if (a.playState === 'paused' || a.playState === 'finished') continue;
        // The browser has run one of a style for a moment already, which does not count.
        const styled = a instanceof CSSAnimation || a instanceof CSSTransition;
        runs = this.adopt(a, styled ? 0 : Number(a.currentTime ?? 0));
      } else if (runs.put !== undefined && Math.abs(Number(a.currentTime) - runs.put) > 0.01)
        runs = this.adopt(a, Number(a.currentTime ?? 0));
      if (this.held(a)) {
        // It goes on from here once it is let go.
        [runs.at, runs.since, runs.seen] = [runs.put ?? runs.at, this.time, this.time];
        continue;
      }
      const at = this.placeOf(runs, a.playbackRate);
      const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
      if (a.playbackRate >= 0 ? at >= end : at <= 0) {
        this.running.delete(a);
        a.finish();
      } else a.currentTime = runs.put = at;
    }
    for (const [el, { from, to, since, lasts }] of this.glides) {
      const by = eased(Math.min(1, (this.time - since) / lasts));
      const [left, top] = [0, 1].map((n) => from[n]! + (to[n]! - from[n]!) * by);
      this.scroll.call(el, { left, top, behavior: 'instant' });
      if (by === 1 || !el.isConnected) this.land(el);
    }
    for (const svg of this.root.querySelectorAll<SVGSVGElement>('svg')) {
      if (svg.ownerSVGElement) continue;
      const since = this.drawings.get(svg) ?? this.time;
      if (since === this.time) this.drawings.set(svg, since);
      if (!svg.querySelector('animate, animateMotion, animateTransform, set')) continue;
      svg.pauseAnimations();
      svg.setCurrentTime((this.time - since) / 1000);
    }
  }

  /** How long a drawing has been there, in milliseconds. */
  ageOf = (svg: SVGSVGElement) => this.time - (this.drawings.get(svg) ?? this.time);

  /** Put every film at the picture it has at this time. */
  async show() {
    const seen = new Set([...this.playing, ...this.root.querySelectorAll('video, audio')]);
    await Promise.all([...seen].map((film) => this.place(film as HTMLMediaElement)));
  }

  private async place(film: HTMLMediaElement) {
    let runs = this.films.get(film);
    if (!runs) {
      if (film.autoplay) this.playing.add(film);
      this.still.call(film);
    }
    const plays = this.playing.has(film);
    // One that is to load only when it plays does so now.
    if (plays && film.preload !== 'auto') film.preload = 'auto';
    // It starts once it is there.
    if (film.readyState < film.HAVE_CURRENT_DATA) return;
    if (!runs || this.moved.has(film)) {
      // One that began by itself has not run on the artboard's time yet.
      const fresh = film.autoplay && !runs && !this.moved.has(film);
      const [at, rate] = [fresh ? 0 : film.currentTime * 1000, film.playbackRate];
      runs = { at, since: this.time, rate, seen: this.time };
      this.films.set(film, runs);
      this.moved.delete(film);
    }
    if (!plays) return;
    let at = this.placeOf(runs, film.playbackRate) / 1000;
    const { duration } = film;
    const over = Number.isFinite(duration) && at >= duration;
    if (over && film.loop) at %= duration;
    // Its last picture is the one just before its end.
    else if (over) at = Math.max(0, duration - 0.001);
    if (Math.abs(film.currentTime - at) > 0.0005) {
      const before = pictureAt(film);
      // Its next picture is not due yet, by those that it has had. Otherwise another one has to come.
      const same = before !== null && at < (before + (this.apart.get(film) ?? 0)) / 1e6 - 0.001;
      const there = new Promise<void>((done) => {
        const pictures = film instanceof HTMLVideoElement;
        // On a busy computer it can say that it is there, and that a picture was shown, while it still
        // gives out the picture from before.
        const came = () => !film.seeking && (same || before === null || pictureAt(film) !== before);
        const look = () =>
          (film as HTMLVideoElement).requestVideoFrameCallback(() => (came() ? done() : look()));
        if (pictures) look();
        // Of its pictures nothing is said in a tab that is not in front, so they are asked for. One that
        // stays the same for long is the right one.
        const ask = (more: number) => {
          if (more === 0 || (before !== null && pictureAt(film) !== before)) return done();
          later(() => ask(more - 1), 25);
        };
        const tries = same ? 4 : 20;
        film.addEventListener('seeked', () => (pictures ? ask(tries) : done()), { once: true });
        later(done, 2000);
      });
      this.seek.call(film, at);
      await there;
      const [now, apart] = [pictureAt(film), this.apart.get(film) ?? Infinity];
      if (before !== null && now !== null && now > before)
        this.apart.set(film, Math.min(apart, now - before));
    }
    if (over && !film.loop) {
      this.playing.delete(film);
      this.over.add(film);
      film.dispatchEvent(new Event('ended'));
    }
  }
}

/** The time in the film of the picture it gives out now, or null when it does not say. */
function pictureAt(film: HTMLMediaElement): number | null {
  if (!(film instanceof HTMLVideoElement) || typeof VideoFrame === 'undefined') return null;
  try {
    const picture = new VideoFrame(film);
    const { timestamp } = picture;
    picture.close();
    return timestamp;
  } catch {
    return null;
  }
}

/** What an artboard throws in passing does not stop the time. */
function guarded(run: () => void) {
  try {
    run();
  } catch (error) {
    reportError(error);
  }
}
