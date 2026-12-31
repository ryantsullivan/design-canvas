import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  contrastRatio,
  contrastReport,
  flattenTokens,
  resolveTokens,
  validateKit,
  validateTokens,
} from '@canvas/design/kit';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

const kit = path.resolve(import.meta.dirname, '../kit');
const read = (file: string) => readFileSync(path.join(kit, file), 'utf8');
const json = (file: string) => JSON.parse(read(file));
const manifest = json('kit.json');
const rules = json('rules.json');
const catalog = json('components/catalog.json');
const tokens = {
  light: json('tokens/light.json'),
  dark: json('tokens/dark.json'),
  base: json('tokens/base.json'),
};
const resolved = resolveTokens(tokens);
const variables = new Set(
  flattenTokens({ ...resolved.base, ...resolved.light }).map(([name]) => name),
);

describe('the manifest', () => {
  it('follows the shared kit format', () => {
    expect(validateKit(manifest)).toMatchObject({ ok: true });
    for (const [theme, file] of Object.entries(tokens)) {
      expect(validateTokens(file, theme)).toMatchObject({});
    }
  });

  it('has the same version as the package', () => {
    const pkg = JSON.parse(readFileSync(path.join(kit, '../package.json'), 'utf8'));
    expect(manifest.version).toBe(pkg.version);
  });

  it('names files that exist, and ships a licence with every font', () => {
    const { module, styles, catalog: list } = manifest.components;
    const fonts = manifest.fonts.map((f: { file: string }) => f.file);
    for (const file of [
      ...fonts,
      manifest.logo,
      manifest.rules,
      manifest.guide,
      module,
      styles,
      list,
    ]) {
      expect(existsSync(path.join(kit, file)), file).toBe(true);
    }
    expect(read('fonts/geist-LICENSE.txt')).toContain('SIL Open Font License');
    expect(read('fonts/source-serif-4-LICENSE.txt')).toContain('SIL Open Font License');
    expect(read('icons/LICENSE.txt')).toContain('ISC License');
  });
});

describe('the tokens', () => {
  it('have the same roles in light and dark', () => {
    expect(Object.keys(tokens.dark.color)).toEqual(Object.keys(tokens.light.color));
  });

  it('pass the shared contrast checks', () => {
    expect(contrastReport(tokens).failures).toEqual([]);
  });

  it.each(['light', 'dark'] as const)('pass the kit’s own contrast pairs in %s', (theme) => {
    const colors = new Map(flattenTokens(resolved[theme]));
    const low = rules.contrast.pairs.flatMap(([over, under, least]: [string, string, number]) => {
      const ratio = contrastRatio(
        colors.get(`--color-${over}`) ?? '',
        colors.get(`--color-${under}`) ?? '',
      );
      return ratio !== undefined && ratio >= least
        ? []
        : [`${over} on ${under}: ${ratio?.toFixed(2)}, needs ${least}`];
    });
    expect(low).toEqual([]);
  });
});

describe('the chart colors', () => {
  /** How far apart two colors look, in OKLab. */
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const c = parseInt(hex.slice(at, at + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const apart = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!));
  const shared = path.resolve(import.meta.dirname, '../../vendor/canvas-design/tokens');

  it.each(['light', 'dark'] as const)('are never like the color that means AI in %s', (theme) => {
    const { claude } = JSON.parse(
      readFileSync(path.join(shared, `color.${theme}.json`), 'utf8'),
    ).color;
    const near = Object.entries<{ $value: string }>(tokens[theme].color)
      .filter(([role]) => role.startsWith('chart-'))
      .filter(([, color]) => apart(color.$value, claude.$value) < 0.09)
      .map(([role]) => role);
    expect(near).toEqual([]);
  });
});

describe('the components', () => {
  it('can each be inserted by hand, whole and with parts of the kit alone', () => {
    type Listed = { name: string; partOf?: string; insert?: { code: string } | false };
    const all: Listed[] = catalog.components;
    const without = all.filter((c) => !c.partOf && c.insert === undefined).map((c) => c.name);
    // It needs a file.
    expect(without).toEqual(['Image']);
    const names = new Set(all.map((c) => c.name));
    for (const { name, insert } of all) {
      if (!insert) continue;
      const used = [...insert.code.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]!);
      expect(used[0]).toBe(name);
      expect(used.filter((tag) => !names.has(tag))).toEqual([]);
      expect(insert.code).not.toContain('\t');
    }
  });

  it('say what they are for in words, where people pick them', () => {
    type Listed = { name: string; description: string; insert?: { says?: string } | false };
    const said = (catalog.components as Listed[]).flatMap(({ insert, description }) =>
      insert ? [insert.says ?? description] : [],
    );
    // Names and values from the code, and spelling that the page has nowhere else.
    const odd = said.filter(
      (s) => /[a-z][A-Z]|["`{}<>]/.test(s) || /\bchildren\b|colour|centre|grey|labelled/i.test(s),
    );
    expect(odd).toEqual([]);
  });

  const styles = read('components/styles.css');

  it('take every colour from a token', () => {
    const raw = styles.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/gi) ?? [];
    expect(raw).toEqual([]);
  });

  it('use only variables that exist', () => {
    const sources = readdirSync(path.join(kit, 'components')).filter((f) => f.endsWith('.tsx'));
    const text = [styles, ...sources.map((f) => read(`components/${f}`))].join('\n');
    const used = [
      ...text.matchAll(
        /var\((--(?:color|size|space|radius|shadow|font|weight|leading|tracking|control|container|duration|easing)-[\w-]+)/g,
      ),
    ];
    const unknown = used
      .map((m) => m[1]!)
      .filter((name) => !variables.has(name) && !name.endsWith('-'));
    expect([...new Set(unknown)]).toEqual([]);
  });

  it('style every class they use', () => {
    const sources = readdirSync(path.join(kit, 'components')).filter(
      (f) => f.endsWith('.tsx') && f !== 'lib.tsx',
    );
    const used = sources.flatMap((f) => [
      ...read(`components/${f}`).matchAll(/'(k-[a-z][a-z0-9-]*)'/g),
    ]);
    // These carry no look of their own.
    const bare = [
      'k-text',
      'k-collapsible',
      'k-collapsible-content',
      'k-toaster',
      'k-tabs-content',
      'k-thead',
      'k-button-md',
    ];
    const missing = used
      .map((m) => m[1]!)
      .filter((name) => !styles.includes(`.${name}`) && !bare.includes(name));
    expect([...new Set(missing)]).toEqual([]);
  });

  it('are built for a browser: React outside, nothing fetched', () => {
    const built = read('dist/kit.js');
    const from = [...built.matchAll(/\bimport\s*(?:[\w$*{},\s]+?\s*from\s*)?"([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(new Set(from)).toEqual(new Set(['react', 'react-dom', 'react/jsx-runtime']));
    expect(read('dist/kit.css')).not.toMatch(/https?:|@import/);
  });
});

describe('drawn on a server', () => {
  it('has what is in the parts that go by the direction of the words', async () => {
    const { ScrollArea, Tabs, Tooltip } = await import('../kit/components');
    const button = createElement('button', null, 'Go on');
    for (const drawn of [
      createElement(ScrollArea, null, button),
      createElement(Tabs, null, button),
      createElement(Tooltip, { content: 'Next', children: button }),
    ])
      expect(renderToString(drawn)).toContain('Go on');
  });
});

describe('the catalog', () => {
  it('gives every component a group, a description and an example that exists', () => {
    expect(catalog.components.length).toBeGreaterThan(150);
    const names = new Set(catalog.components.map((c: { name: string }) => c.name));
    for (const c of catalog.components) {
      expect(c.group, c.name).toBeTruthy();
      expect(c.description, c.name).toMatch(/\.$/);
      expect(existsSync(path.join(kit, c.example)), c.name).toBe(true);
      if (c.partOf) expect(names.has(c.partOf), `${c.name} is part of ${c.partOf}`).toBe(true);
    }
  });

  it('names token groups that exist', () => {
    const groups = new Set([...variables].map((name) => name.split('-')[2]));
    for (const c of catalog.components) {
      for (const prop of Object.values<{ token?: string }>(c.props)) {
        if (prop.token) expect(groups.has(prop.token), `${c.name}: ${prop.token}`).toBe(true);
      }
    }
  });

  it('lists the props that only one form of a component takes', () => {
    const props = (name: string) =>
      catalog.components.find((c: { name: string }) => c.name === name).props;
    expect(props('Accordion').collapsible).toMatchObject({ type: 'boolean' });
    expect(props('Accordion').collapsible.required).toBeUndefined();
    expect(Object.keys(props('Calendar'))).toEqual(
      expect.arrayContaining(['selected', 'onSelect']),
    );
  });

  it('covers what the rules name', () => {
    const names = new Set(catalog.components.map((c: { name: string }) => c.name));
    for (const { use } of rules.components.prefer) {
      for (const name of use) expect(names.has(name), name).toBe(true);
    }
    for (const { component } of rules.components.limits) expect(names.has(component)).toBe(true);
    for (const { pattern } of rules.banned) expect(() => new RegExp(pattern)).not.toThrow();
  });

  it('is what the guide talks about', () => {
    const known = new Set([
      ...catalog.components.map((c: { name: string }) => c.name),
      'Save',
      'Other',
      'OK',
      'Submit',
    ]);
    const named = [...read('guide.md').matchAll(/`([A-Z][A-Za-z]+)`/g)].map((m) => m[1]!);
    expect(named.filter((name) => !known.has(name))).toEqual([]);
  });
});
