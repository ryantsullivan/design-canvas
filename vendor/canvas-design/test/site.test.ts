import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { band, build, sections } from '../plugin/site.mjs';
import { markdown } from '../plugin/site-markdown.mjs';

describe('the documentation site', () => {
  it('leaves out what only developers need, and takes no heading from code', () => {
    const found = sections(
      '# a\n\n<!-- source-only -->\n## Develop\n<!-- /source-only -->\n## Install\n\n```sh\n# a note\n```\n',
    );
    expect(found.map((s) => s.title)).toEqual(['a', 'Install']);
  });

  it('puts readable words on the ground of each icon', () => {
    expect(band('#1f7b5a')).toEqual({ ground: '#1e7656', ink: '#fffaf0' });
    expect(band('#efa325').ink).toBe('#160c20');
    expect(band('#dd5232').ground).not.toBe('#dd5232');
  });

  it('keeps code inside a numbered step', () => {
    const html = markdown('1. Say it:\n\n   ```\n   /a <b>\n   ```\n\n2. Open **it**.');
    expect(html).toContain('<pre tabindex="0"><code>/a &lt;b&gt;</code></pre>');
    expect(html.match(/<li>/g)).toHaveLength(2);
    expect(html).toContain('<strong>it</strong>');
  });

  it('sets keys as words, and commands as code', () => {
    expect(markdown('Press `Ctrl K` or `/new`.')).toBe(
      '<p>Press <kbd>Ctrl K</kbd> or <code>/new</code>.</p>',
    );
  });

  it('leaves stars in code alone, and bold around code', () => {
    expect(markdown('`__bold__` is `**bold**`, **and `a` too**.')).toBe(
      '<p><code>__bold__</code> is <code>**bold**</code>, <strong>and <code>a</code> too</strong>.</p>',
    );
  });

  it('keeps the words of a link to a file, without the link', () => {
    expect(markdown('See [the format](docs/FORMAT.md) and [a site](https://a.example).')).toBe(
      '<p>See the format and <a href="https://a.example">a site</a>.</p>',
    );
  });

  it('says that a plugin is not released while its README has no install commands', () => {
    const repo = mkdtempSync(join(tmpdir(), 'site-'));
    const NEEDS = 'It needs Claude Code.';
    const site = {
      ...{ title: 'Dashboards', thing: 'dashboard', repo: 'someone/dashboard-canvas', search: '' },
      ...{ hero: 'canvas', highlights: [], pictures: {} },
      guide: [{ title: 'All', features: { Charts: { text: 'Draws them.' } } }],
    };
    /** The first page and the page of the steps. */
    const pages = (install: string) => {
      writeFileSync(
        join(repo, 'README.md'),
        [
          '# dashboard-canvas\n\nMake dashboards. It is a plugin for Claude Code. It is live.',
          '![A dashboard](assets/readme/canvas.png)',
          `## Install\n\n${install}`,
          '## Your first dashboard\n\n1. Start.\n\nThen go on.',
          '## What it does\n\n### Charts\n\nMany.',
          '## Commands\n\n| a | b |\n| - | - |\n| c | d |',
          '### Keys\n\n| a | b |\n| - | - |\n| c | d |',
          '## Where a dashboard is kept\n\nIn files.',
          '## Good to know\n\n- **It is small.** Very.',
        ].join('\n\n'),
      );
      const { files } = build(repo);
      return [files['index.html'], files['start.html']];
    };
    try {
      mkdirSync(join(repo, 'site'));
      mkdirSync(join(repo, 'assets/readme'), { recursive: true });
      // The first bytes of a picture hold its size, which is all that the page asks for.
      const picture = Buffer.alloc(33);
      picture.writeUInt32BE(1440, 16);
      picture.writeUInt32BE(900, 20);
      writeFileSync(join(repo, 'assets/readme/canvas.png'), picture);
      writeFileSync(join(repo, 'site/site.json'), JSON.stringify(site));
      const none = 'There is no release to install yet.';
      for (const page of pages(`${none}\n\n${NEEDS}`)) expect(page).toContain(none);
      expect(pages(`${none}\n\n${NEEDS}`)[0]).toContain('not released yet');
      const [released] = pages(`Run:\n\n\`\`\`sh\nclaude plugin install a\n\`\`\`\n\n${NEEDS}`);
      expect(released).toContain('claude plugin install a');
      expect(released).not.toContain('not released yet');
      // Every other canvas links to its own site, and none to the one that the reader is on.
      expect(released).toContain('href="https://ryantsullivan.github.io/doc-canvas/"');
      expect(released).toContain('href="https://ryantsullivan.github.io/canvas-suite/"');
      expect(released).not.toContain('href="https://ryantsullivan.github.io/dashboard-canvas/"');
      for (const lost of [NEEDS, `Run:\n\n\`\`\`bash\nclaude plugin install a\n\`\`\`\n\n${NEEDS}`])
        expect(() => pages(lost)).toThrow('There is no install command');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
