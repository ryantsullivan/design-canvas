// Takes the pictures of an artboard that is recorded. A page cannot photograph itself, so what shows is
// written down as an SVG that holds the same HTML and styles, with everything that moves where it is
// just now, and that is drawn as a picture.
import { awaited } from './assets';
import { Clock, moveAll, nowOf, painted, until } from './clock';

const SVG = 'http://www.w3.org/2000/svg';
const SHOT = 'data-dc-shot';
/** How long to wait for the files an artboard shows, before the first picture and any other. */
const PATIENCE = { first: 15_000, next: 3_000 };

const files = new Map<string, Blob>();
const written = new Map<string, Promise<string>>();

const dataOf = (file: Blob) =>
  new Promise<string>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => done('data:,');
    reader.readAsDataURL(file);
  });

/** What has an address only in this frame, as something that a picture can hold. */
function dataAt(url: string): Promise<string> {
  const file = files.get(url);
  const data = written.get(url) ?? (file ? dataOf(file) : Promise.resolve('data:,'));
  written.set(url, data);
  return data;
}

/** The name a property has in a style sheet. */
const kebab = (name: string) =>
  name.startsWith('--')
    ? name
    : name
        .replace(/^css([A-Z])/, (_, c: string) => c.toLowerCase())
        .replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

type Drawn = HTMLCanvasElement | HTMLVideoElement;

export class Camera {
  readonly clock: Clock;
  private known = new WeakMap<CSSStyleSheet, number>();
  private last: { svg: string; image: HTMLImageElement } | null = null;
  private began = false;
  /** What did not come in time, which no later picture waits for again. */
  private missing = new WeakSet<Element>();
  /** Since when a film has nothing it can play. It is so for a moment before each begins to load. */
  private empty = new WeakMap<Element, number>();
  private tired = { files: false, fonts: false };
  private readonly fit = document.createElement('canvas');

  /** `scale` is how many pixels a picture has for each of the artboard's. */
  constructor(private readonly scale: number) {
    this.clock = new Clock();
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: scale });
    const make = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (file) => {
      const url = make(file);
      if (file instanceof Blob) files.set(url, file);
      return url;
    };
    // Otherwise what a shader drew is gone once the browser has shown it.
    const context = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (
      this: HTMLCanvasElement,
      kind: string,
      how?: object,
    ) => RenderingContext | null;
    Reflect.set(
      HTMLCanvasElement.prototype,
      'getContext',
      function (this: HTMLCanvasElement, kind: string, how?: object) {
        const kept = kind.includes('webgl') ? { ...how, preserveDrawingBuffer: true } : how;
        return context.call(this, kind, kept);
      },
    );
  }

  /** The artboard as it is at a tick of the clock. */
  async shoot(tick: number): Promise<ImageBitmap> {
    if (!this.began) {
      await this.clock.settle();
      await this.ready(PATIENCE.first);
      this.began = true;
    }
    await this.clock.to(tick);
    await this.clock.show();
    // What watches its size or whether it is in view hears of it only when the browser draws.
    await painted();
    await this.clock.settle();
    await this.ready(PATIENCE.next);
    return this.draw();
  }

  /** The images and films that have yet to come. */
  private coming(): Element[] {
    const late = [...document.images].filter((image) => !image.complete);
    // One that nobody sees in the canvas yet may be needed at any moment.
    for (const image of late) if (image.loading === 'lazy') image.loading = 'eager';
    const films = [...document.querySelectorAll('video')].filter(
      (film) =>
        !film.error &&
        // `currentSrc` names it only a moment after it was given one.
        (film.currentSrc || film.hasAttribute('src') || film.querySelector('source')) &&
        !this.refused(film) &&
        film.readyState < film.HAVE_CURRENT_DATA &&
        // It shows its poster until it plays.
        !(film.preload === 'none' && film.paused),
    );
    return [...late, ...films].filter((el) => !this.missing.has(el));
  }

  /** Whether none of the files that a film names can be played. */
  private refused(film: HTMLVideoElement): boolean {
    if (film.networkState !== film.NETWORK_NO_SOURCE) {
      this.empty.delete(film);
      return false;
    }
    const since = this.empty.get(film) ?? nowOf();
    this.empty.set(film, since);
    return nowOf() - since > 500;
  }

  private async ready(patience: number) {
    const { tired } = this;
    const files = () => tired.files || !awaited();
    const fonts = () => tired.fonts || document.fonts.status === 'loaded';
    const there = () => files() && fonts() && this.coming().length === 0;
    if (there()) return;
    await until(there, patience);
    if (!files()) tired.files = true;
    if (!fonts()) tired.fonts = true;
    for (const el of this.coming()) this.missing.add(el);
    await this.clock.settle();
    await this.clock.show();
  }

  private async draw(): Promise<ImageBitmap> {
    const [w, h] = [innerWidth, innerHeight];
    const svg = await this.write(w, h);
    if (this.last?.svg !== svg) {
      const image = new Image();
      // From a blob it could be drawn but not read.
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode();
      this.last = { svg, image };
    }
    // Most players want sides that can be halved.
    const even = (side: number) => Math.max(2, 2 * Math.round((side * this.scale) / 2));
    const canvas = new OffscreenCanvas(even(w), even(h));
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(this.last.image, 0, 0, canvas.width, canvas.height);
    return canvas.transferToImageBitmap();
  }

  /** What shows, as an SVG. */
  private async write(w: number, h: number): Promise<string> {
    const html = document.documentElement;
    const copy = html.cloneNode(true) as HTMLElement;
    const css = [this.styles()];
    const copies = this.pairs(html, copy);
    this.bake(copies, css);
    for (const [el, twin] of copies) this.freeze(el, twin, copies);
    const scrolled = [...copies.keys()].filter((el) => el.scrollTop || el.scrollLeft);
    for (const el of scrolled) this.scroll(el, copies);
    if (scrolled.length > 0) this.pin(scrolled, copies);
    copy.querySelector('head')?.remove();
    for (const el of copy.querySelectorAll('script, noscript, template')) el.remove();

    const svg = document.createElementNS(SVG, 'svg');
    const size = { width: `${w}`, height: `${h}` };
    // In a picture the root is the SVG, so what the styles ask of the root has to be true of it.
    for (const { name, value } of html.attributes) svg.setAttribute(name, value);
    for (const [name, value] of Object.entries(size)) svg.setAttribute(name, value);
    const em = getComputedStyle(html).fontSize;
    svg.style.setProperty('font-size', em, 'important');
    copy.style.setProperty('font-size', em, 'important');
    const style = document.createElementNS(SVG, 'style');
    style.textContent = `${css.join('\n')}
*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }`;
    const inside = document.createElementNS(SVG, 'foreignObject');
    for (const [name, value] of Object.entries(size)) inside.setAttribute(name, value);
    inside.append(copy);
    svg.append(style, inside);

    const text = new XMLSerializer().serializeToString(svg);
    const urls = [...new Set(text.match(/blob:[^"'()\s&<>]+/g))];
    const data = new Map<string, string>();
    for (const url of urls) data.set(url, await dataAt(url));
    return urls.length === 0 ? text : text.replace(/blob:[^"'()\s&<>]+/g, (url) => data.get(url)!);
  }

  /** Every element with its copy. */
  private pairs(from: Element, to: Element): Map<Element, HTMLElement> {
    const [own, twins] = [from, to].map((root) =>
      document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT),
    );
    const out = new Map<Element, HTMLElement>([[from, to as HTMLElement]]);
    while (own!.nextNode() && twins!.nextNode())
      out.set(own!.currentNode as Element, twins!.currentNode as HTMLElement);
    return out;
  }

  /** All rules, with the fonts that are in use. */
  private styles(): string {
    const loaded = new Set<string>();
    const idle = new Set<string>();
    const faceOf = (family: string, weight: string, style: string, range: string) =>
      [family.replace(/["']/g, ''), weight || 'normal', style || 'normal', range.replace(/\s/g, '')]
        .join('|')
        .toLowerCase();
    for (const f of document.fonts) {
      const range = f.unicodeRange === 'U+0-10FFFF' ? '' : f.unicodeRange;
      (f.status === 'unloaded' ? idle : loaded).add(faceOf(f.family, f.weight, f.style, range));
    }
    const out: string[] = [];
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
      if (sheet.disabled) continue;
      const rules = sheet.cssRules;
      if (this.known.get(sheet) !== rules.length) {
        moveAll(rules);
        this.known.set(sheet, rules.length);
      }
      const media = sheet.media.mediaText;
      const text: string[] = [];
      for (const rule of rules) {
        if (rule instanceof CSSFontFaceRule) {
          const of = (name: string) => rule.style.getPropertyValue(name);
          const face = faceOf(
            of('font-family'),
            of('font-weight'),
            of('font-style'),
            of('unicode-range'),
          );
          if (idle.has(face) && !loaded.has(face)) continue;
        }
        text.push(rule.cssText);
      }
      out.push(media ? `@media ${media} { ${text.join('\n')} }` : text.join('\n'));
    }
    return out.join('\n');
  }

  /** The custom properties that each `@keyframes` moves, which the browser does not name with the rest. */
  private variables(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    const read = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSKeyframesRule) {
          const own = [...rule.cssRules].flatMap((frame) => [...(frame as CSSKeyframeRule).style]);
          const variables = own.filter((name) => name.startsWith('--'));
          if (variables.length > 0) out.set(rule.name, variables);
        } else if ('cssRules' in rule) read(rule.cssRules as CSSRuleList);
      }
    };
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets])
      read(sheet.cssRules);
    return out;
  }

  /** Write what animations make of elements on their copies. */
  private bake(copies: Map<Element, HTMLElement>, css: string[]) {
    const names = new Map<Element, Map<string | null, Set<string>>>();
    const named = this.variables();
    for (const animation of document.getAnimations()) {
      const { effect } = animation;
      if (!(effect instanceof KeyframeEffect) || !effect.target) continue;
      const parts = names.get(effect.target) ?? new Map<string | null, Set<string>>();
      names.set(effect.target, parts);
      const own = parts.get(effect.pseudoElement) ?? new Set<string>();
      parts.set(effect.pseudoElement, own);
      if (animation instanceof CSSAnimation)
        for (const name of named.get(animation.animationName) ?? []) own.add(name);
      for (const frame of effect.getKeyframes())
        for (const name of Object.keys(frame))
          if (!['offset', 'computedOffset', 'easing', 'composite'].includes(name))
            own.add(kebab(name));
    }
    let shots = 0;
    for (const [el, parts] of names) {
      const twin = copies.get(el);
      if (!twin) continue;
      for (const [pseudo, own] of parts) {
        const now = getComputedStyle(el, pseudo);
        const set = [...own].map((name) => [name, now.getPropertyValue(name)] as const);
        if (!pseudo) {
          for (const [name, value] of set) twin.style.setProperty(name, value, 'important');
          continue;
        }
        const shot = `${shots++}`;
        const marks = (twin.getAttribute(SHOT) ?? '').split(' ').filter(Boolean);
        twin.setAttribute(SHOT, [...marks, shot].join(' '));
        const lines = set.map(([name, value]) => `${name}: ${value} !important;`);
        css.push(`[${SHOT}~="${shot}"]${pseudo} { ${lines.join(' ')} }`);
      }
    }
  }

  /** Write what an element shows that its HTML does not say. */
  private freeze(el: Element, twin: HTMLElement, copies: Map<Element, HTMLElement>) {
    if (el instanceof HTMLCanvasElement || el instanceof HTMLVideoElement)
      copies.set(el, this.still(el, twin));
    else if (el instanceof HTMLInputElement) {
      twin.setAttribute('value', el.value);
      twin.toggleAttribute('checked', el.checked);
    } else if (el instanceof HTMLTextAreaElement) twin.textContent = el.value;
    else if (el instanceof HTMLOptionElement) twin.toggleAttribute('selected', el.selected);
    else if (el instanceof SVGAnimationElement) this.shift(el, twin);
  }

  /** A copy is not scrolled, so what is in it moves instead. */
  private scroll(el: Element, copies: Map<Element, HTMLElement>) {
    // The bar would show it at its start.
    copies.get(el)!.style.setProperty('scrollbar-color', 'transparent transparent', 'important');
    for (const child of el.children) {
      const twin = copies.get(child);
      const { position, left, top, width, height } = getComputedStyle(child);
      if (!twin || (el === document.documentElement && child !== document.body)) continue;
      if (position === 'fixed' || position === 'sticky') continue;
      // Not with `translate`, which would become what those inside that are fixed are placed in.
      const own = position === 'static' ? [0, 0] : [parseFloat(left) || 0, parseFloat(top) || 0];
      put(twin, own[0]! - el.scrollLeft, own[1]! - el.scrollTop, {
        position: position === 'absolute' ? position : 'relative',
        ...(position === 'absolute' ? { width, height } : {}),
      });
    }
  }

  /** What stays in sight while the rest scrolls has to be put where it is. */
  private pin(scrolled: Element[], copies: Map<Element, HTMLElement>) {
    const all = new Set(scrolled.flatMap((box) => [...box.querySelectorAll<HTMLElement>('*')]));
    for (const el of all) {
      const twin = copies.get(el);
      if (!twin || getComputedStyle(el).position !== 'sticky') continue;
      const [left, top] = stuck(el);
      const { scrollLeft = 0, scrollTop = 0 } = el.parentElement ?? {};
      put(twin, left - scrollLeft, top - scrollTop, { position: 'relative' });
    }
  }

  /** A drawing or a film becomes a picture of itself in the same place. */
  private still(el: Drawn, twin: HTMLElement): HTMLElement {
    const image = document.createElement('img');
    const film = el instanceof HTMLVideoElement;
    const [w, h] = film ? [el.videoWidth, el.videoHeight] : [el.width, el.height];
    const style = getComputedStyle(el);
    for (const name of style) image.style.setProperty(name, style.getPropertyValue(name));
    // One in the flow is as large as it is, though nothing says so.
    const { width, height } = style;
    Object.assign(image.style, { width, height, minWidth: '0', maxWidth: 'none' });
    // Until a film has something to show, its poster does.
    if (film && el.readyState < el.HAVE_CURRENT_DATA) {
      if (el.poster) image.src = el.poster;
    } else if (w > 0 && h > 0) image.src = this.pictureOf(el, w, h, film);
    twin.replaceWith(image);
    return image;
  }

  private pictureOf(el: Drawn, w: number, h: number, film: boolean): string {
    const { fit } = this;
    // No larger than it can show in the video.
    const most = 2 * Math.max(innerWidth, innerHeight) * this.scale;
    const by = Math.min(1, most / Math.max(w, h));
    fit.width = Math.max(1, Math.round(w * by));
    fit.height = Math.max(1, Math.round(h * by));
    const pen = fit.getContext('2d', { willReadFrequently: true })!;
    try {
      pen.drawImage(el, 0, 0, fit.width, fit.height);
      return fit.toDataURL(film || full(pen, fit) ? 'image/jpeg' : 'image/png', 0.95);
    } catch {
      return 'data:,';
    }
  }

  /** A picture begins at its own start, so what moves in an SVG has to have begun that much sooner. */
  private shift(el: SVGAnimationElement, twin: Element) {
    let svg = el.ownerSVGElement;
    while (svg?.ownerSVGElement) svg = svg.ownerSVGElement;
    const age = svg ? this.clock.ageOf(svg) / 1000 : 0;
    const begin = (el.getAttribute('begin') ?? '0s').split(';').map((part) => {
      const [, n, unit] = /^\s*([+-]?[\d.]+)(ms|s|min|h)?\s*$/.exec(part) ?? [];
      if (n === undefined) return part;
      const seconds = Number(n) * { ms: 0.001, s: 1, min: 60, h: 3600 }[unit ?? 's']!;
      return `${seconds - age}s`;
    });
    twin.setAttribute('begin', begin.join(';'));
  }
}

/** Put a copy somewhere, whatever its styles say. */
function put(twin: HTMLElement, left: number, top: number, more: Record<string, string>) {
  const all = { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto', ...more };
  for (const [name, value] of Object.entries(all)) twin.style.setProperty(name, value, 'important');
}

/** How far a sticky element is from where it would be without that. */
function stuck(el: HTMLElement): [number, number] {
  const own = el.style.cssText;
  const now = el.getBoundingClientRect();
  el.style.setProperty('transition', 'none', 'important');
  el.style.setProperty('position', 'static', 'important');
  const free = el.getBoundingClientRect();
  el.style.cssText = own;
  return [now.left - free.left, now.top - free.top];
}

/** Whether nothing shows through a picture. */
function full(pen: CanvasRenderingContext2D, { width, height }: HTMLCanvasElement): boolean {
  const { data } = pen.getImageData(0, 0, width, height);
  for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) return false;
  return true;
}
