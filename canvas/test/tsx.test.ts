import { describe, expect, it } from 'vitest';
import { compile, edit } from '../stand-in/tsx';
import type { Op } from '../src/studio';

const SOURCE = `import { Row } from '@kit';

export default function Card() {
  return (
    <Row gap={2}>
      <h1 style={{ margin: 0 }}>Title</h1>
      <p>Words</p>
      <div style={{ position: 'absolute', left: 8, top: 8 }} />
    </Row>
  );
}
`;

const run = (...ops: Op[]) => {
  const out = edit(SOURCE, ops);
  if (!out.ok) throw new Error(out.message);
  return out;
};

describe('the stand-in compiler', () => {
  it('gives every element an id and says what it holds', () => {
    const { elements, code, errors } = compile(SOURCE);
    expect(errors).toEqual([]);
    expect(elements.map((n) => [n.id, n.parent, n.name, n.text])).toEqual([
      ['n0', undefined, 'Row', false],
      ['n0.0', 'n0', 'h1', true],
      ['n0.1', 'n0', 'p', true],
      ['n0.2', 'n0', 'div', false],
    ]);
    expect(elements[0]!.props).toEqual({ gap: { value: 2 } });
    expect(code).toContain('"data-dc-id": "n0.1"');
  });

  it('writes text, styles and props, and leaves the rest as it was', () => {
    const { source } = run(
      { op: 'setText', id: 'n0.0', text: 'A < B' },
      { op: 'setStyle', id: 'n0.2', style: { left: 20, top: null, color: 'var(--color-text)' } },
      { op: 'setProp', id: 'n0', name: 'gap', value: 4 },
    );
    expect(source).toBe(
      SOURCE.replace('>Title<', ">{'A < B'}<")
        .replace('left: 8, top: 8 }', "left: 20, color: 'var(--color-text)' }")
        .replace('gap={2}', 'gap={4}'),
    );
  });

  it('follows an element as it moves', () => {
    const { source, ids } = run({ op: 'move', id: 'n0.0', index: 1 });
    expect(source.indexOf('Words')).toBeLessThan(source.indexOf('Title'));
    expect(ids['n0.0']).toBe('n0.1');
    expect(ids['n0.1']).toBe('n0.0');
  });

  it('pastes an element, with what it imports and without a second import', () => {
    const from = `import { Badge, Row } from '@kit';

export default function Other() {
  return (
    <Row>
      <Badge tone="info">New</Badge>
    </Row>
  );
}
`;
    const { source, created } = run({
      op: 'paste',
      parent: 'n0',
      index: 1,
      source: from,
      id: 'n0.0',
      style: {},
    });
    expect(created).toEqual(['n0.1']);
    expect(source).toMatch(/Title<\/h1>\s*<Badge tone="info"[^>]*>New<\/Badge>\s*<p>Words/);
    expect(source.match(/\bBadge\b[^;]*from '@kit'/g)).toHaveLength(1);
    expect(source.match(/\bRow\b[^;]*from '@kit'/g)).toHaveLength(1);
  });

  it('duplicates, groups and takes apart', () => {
    expect(run({ op: 'duplicate', id: 'n0.1' }).created).toEqual(['n0.2']);
    const grouped = run({ op: 'group', ids: ['n0.0', 'n0.1'], style: { display: 'flex' } });
    expect(grouped.created).toEqual(['n0.0']);
    expect(grouped.ids['n0.1']).toBe('n0.0.1');
    const back = edit(grouped.source, [{ op: 'ungroup', id: 'n0.0' }]);
    expect(back.ok && back.ids['n0.0.1']).toBe('n0.1');
    expect(back.ok && compile(back.source).elements).toHaveLength(4);
  });
});
