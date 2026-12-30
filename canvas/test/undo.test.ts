import * as Y from 'yjs';
import { stays } from '../src/decisions';
import { describe, expect, it } from 'vitest';
import { PERSON } from '../src/design';
import { mergeText, mergeValue } from '../src/merge';
import { Accepted, Undoing, type Step } from '../src/undo';

const page = (words: string, style = "fontWeight: 400, color: 'red'") =>
  `<main>\n  <h1 style={{ ${style} }}>${words}</h1>\n  <p>Below</p>\n</main>\n`;

describe('mergeText', () => {
  const was = page('Team offsite');
  it('keeps both when they are about something else, also in one line', () => {
    expect(
      mergeText(was, page('Team offsite', "fontWeight: 700, color: 'red'"), page('Lunch')),
    ).toBe(page('Lunch', "fontWeight: 700, color: 'red'"));
    expect(mergeText(was, was.replace('Below', 'Under'), page('Lunch'))).toBe(
      page('Lunch').replace('Below', 'Under'),
    );
  });

  it('gives no half of the words or of a value', () => {
    expect(mergeText(page('Summer picnic'), page('Staff picnic in June'), was)).toBeNull();
    expect(mergeText(page('Our day'), page('Our day out'), page('My day'))).toBeNull();
    expect(
      mergeText(
        was,
        page('Team offsite', "fontWeight: 700, color: 'red'"),
        page('Team offsite', "fontWeight: 300, color: 'red'"),
      ),
    ).toBeNull();
  });

  it('takes a sentence and a text in quotes as one, whatever is in it', () => {
    for (const line of ["<h1>We're open, today</h1>", '<h1 title="We\'re open, today" />']) {
      const [ours, theirs] = [line.replace('today', 'now'), line.replace("We're", "They're")];
      expect(mergeText(line, ours, theirs)).toBeNull();
    }
  });

  it('joins two changes of one text by whole words when that is asked for', () => {
    const joined = (base: string, ours: string, theirs: string) =>
      mergeText(page(base), page(ours), page(theirs), true);
    expect(joined('Our day out', 'Our day', 'Now: Our day out')).toBe(page('Now: Our day'));
    expect(joined('Our day out', 'Our day', 'Our day out in June')).toBe(page('Our day in June'));
    // The same word from both, or one of theirs in the middle of what goes.
    expect(joined('Our big day', 'Our day', 'Our small day')).toBeNull();
    expect(joined('Our big long day', 'Our day', 'Our big and long day')).toBeNull();
    // Quoted words are text too, and a value or code is not.
    const alt = (words: string) => `<Picture alt="${words}" />\n`;
    expect(mergeText(alt('A red boat'), alt('A boat'), alt('See: A red boat'), true)).toBe(
      alt('See: A boat'),
    );
    const styled = (color: string) => page('Hi', `color: '${color}'`);
    expect(mergeText(styled('red'), styled('blue'), styled('green'), true)).toBeNull();
    for (const [a, b, c] of [
      ['8px 16px', '10px 16px', '10px 24px'],
      ['Inter, Arial, serif', 'Inter, Georgia, serif', 'Lora, Georgia, serif'],
    ] as const) {
      const look = (value: string) => page('Hi', `font: '${value}'`);
      expect(mergeText(look(b), look(a), look(c), true)).toBeNull();
      const named = (value: string) => `<div className="${value}" />\n`;
      expect(mergeText(named(b), named(a), named(c), true)).toBeNull();
    }
    // One in a list is.
    const row = (name: string) => `const rows = [\n  { name: '${name}' },\n];\n`;
    expect(mergeText(row('Red boat now'), row('Red boat'), row('Our Red boat now'), true)).toBe(
      row('Our Red boat'),
    );
    const code = (sum: string) => `const all = ${sum};\n`;
    expect(
      mergeText(
        code('one + two + three'),
        code('one + two'),
        code('zero + one + two + three'),
        true,
      ),
    ).toBeNull();
  });

  it('keeps an id that was written down since, and lets it go with its element', () => {
    const plain = '<main>\n  <h1>Hello</h1>\n</main>\n';
    const red = plain.replace('<h1', '<h1 style={{ color: 1 }}');
    const id = (text: string) => text.replace('<h1', '<h1 data-dc-id="x"');
    expect(mergeText(red, id(red), plain)).toBe(id(plain));
    expect(mergeText(red, plain, id(red))).toBe(id(plain));
    expect(mergeText(plain, id(plain), '<main>\n</main>\n')).toBe('<main>\n</main>\n');
    // Wrapped since, or no longer.
    const wrapped = plain.replace('  <h1>Hello</h1>', '  <div>\n    <h1>Hello</h1>\n  </div>');
    expect(mergeText(wrapped, id(wrapped), plain)).toBe(id(plain));
    expect(mergeText(plain, id(plain), wrapped)).toBe(id(wrapped));
    // One element has one id.
    expect(mergeText(plain, id(plain), id(plain).replace('"x"', '"y"'))).toBe(id(plain));
  });

  it('leaves an id on the one of two copies that it was written on', () => {
    const line = '  <div style={{ left: 1 }} />\n';
    const [one, two] = [`<main>\n${line}</main>\n`, `<main>\n${line}${line}</main>\n`];
    const marked = line.replace('<div', '<div data-dc-id="x"');
    expect(mergeText(two, `<main>\n${marked}${line}</main>\n`, one)).toBe(
      `<main>\n${marked}</main>\n`,
    );
    expect(mergeText(two, `<main>\n${line}${marked}</main>\n`, one)).toBe(one);
    expect(mergeText(one, two, `<main>\n${marked}</main>\n`)).toBe(
      `<main>\n${marked}${line}</main>\n`,
    );
  });

  it('finds the copy when the next element begins the same, over several lines', () => {
    const box = (left: number) => `  <div\n    style={{\n      left: ${left},\n    }}\n  />\n`;
    const one = `<main>\n${box(1)}${box(2)}${box(3)}</main>\n`;
    const two = `<main>\n${box(1)}${box(9)}${box(2)}${box(3)}</main>\n`;
    const marked = two.replace(box(9), box(9).replace('<div', '<div data-dc-id="x"'));
    expect(mergeText(two, marked, one)).toBe(one);
    const other = (text: string) =>
      text.replace(box(2), box(2).replace('<div', '<div data-dc-id="x"'));
    expect(mergeText(two, other(two), one)).toBe(other(one));
    expect(mergeText(one, other(one), two)).toBe(other(two));
  });

  it('takes an apostrophe in a comment for no text in quotes', () => {
    const code = "const a = 1; // don't\nconst b = 2;\nconst c = <p>it's</p>;\n";
    expect(mergeText(code, code.replace('2', '3'), code.replace('c =', 'd ='))).not.toBeNull();
  });

  it('does not take away what somebody has written in since', () => {
    const more = was.replace('  <p>', '  <p>New</p>\n  <p>');
    expect(mergeText(more, more.replace('New', 'Newer'), was)).toBeNull();
    expect(mergeText(more, more.replace('Below', 'Under'), was)).toBe(
      was.replace('Below', 'Under'),
    );
  });

  it('takes the same change from both once', () => {
    expect(mergeText(was, page('Lunch'), page('Lunch'))).toBe(page('Lunch'));
    const both = page('Lunch').replace('Below', 'Under');
    expect(mergeText(was, both, page('Lunch'))).toBe(both);
  });
});

describe('mergeValue', () => {
  const json = JSON.stringify;
  it('goes field by field', () => {
    const merged = mergeValue(
      json({ x: 1, text: 'a' }),
      json({ x: 1, text: 'b' }),
      json({ x: 5, text: 'a' }),
    );
    expect(JSON.parse(merged!.is!)).toEqual({ x: 5, text: 'b' });
    expect(mergeValue(json({ x: 1 }), json({ x: 2 }), json({ x: 3 }))).toBeNull();
    expect(mergeValue(json({ x: 1 }), json({ x: 2 }), undefined)).toBeNull();
    expect(mergeValue(json({ x: 1, y: 2 }), json({ y: 2, x: 1 }), undefined)).toEqual({
      is: undefined,
    });
  });
  it('joins two changes of one text by whole words when that is asked for', () => {
    const note = (text: string, more = {}) => JSON.stringify({ kind: 'note', text, ...more });
    const [was, ours, theirs] = [
      note('Bring tea and cake'),
      note('Bring tea'),
      note('Please Bring tea and cake'),
    ];
    expect(mergeValue(was, ours, theirs)).toBeNull();
    expect(mergeValue(was, ours, theirs, true)).toEqual({ is: note('Please Bring tea') });
    expect(
      mergeValue(
        note('a', { color: 'red' }),
        note('a', { color: 'blue' }),
        note('a', { color: 'green' }),
        true,
      ),
    ).toBeNull();
  });

  it('keeps in a list what came and went since', () => {
    expect(mergeValue('["a","b"]', '["b","c"]', '["b","a"]')).toEqual({ is: '["b","c"]' });
  });
});

describe('Undoing', () => {
  function open() {
    const doc = new Y.Doc();
    doc.getMap('sources').set('a', new Y.Text(page('Team offsite')));
    const undoing = new Undoing(
      doc,
      ['sources', 'items', 'suggestions'],
      new Set([PERSON]),
      () => {},
    );
    const text = () => doc.getMap('sources').get('a') as Y.Text;
    const put = (to: string, by: unknown) =>
      doc.transact(() => {
        const now = text();
        now.delete(0, now.length);
        now.insert(0, to);
      }, by);
    const step = (way: 'undo' | 'redo') => undoing.next(way) as Step;
    return { doc, undoing, put, step, now: () => text().toString() };
  }

  it('puts back the last step as a whole, and does it again', () => {
    const { undoing, put, step, now } = open();
    put(page('S'), PERSON);
    put(page('Summer'), PERSON);
    expect(undoing.undoStack).toHaveLength(1);
    expect(undoing.take(step('undo'), 'undo')).toBe('done');
    expect(now()).toBe(page('Team offsite'));
    expect(undoing.canUndo).toBe(false);
    expect(undoing.take(step('redo'), 'redo')).toBe('done');
    expect(now()).toBe(page('Summer'));
  });

  it('leaves what somebody else made of it since, and goes on with the step before', () => {
    const { undoing, put, step, now } = open();
    put(page('Team offsite').replace('Below', 'Under'), PERSON);
    undoing.stopCapturing();
    put(page('Summer').replace('Below', 'Under'), PERSON);
    put(page('Staff').replace('Below', 'Under'), 'claude');
    const mine = step('undo');
    expect(undoing.take(mine, 'undo')).toBe('theirs');
    expect(now()).toBe(page('Staff').replace('Below', 'Under'));
    undoing.pass(mine);
    expect(undoing.take(step('undo'), 'undo')).toBe('done');
    expect(now()).toBe(page('Staff'));
    expect(undoing.canUndo).toBe(false);
    // Once Claude's words are gone, the step can be taken after all.
    put(page('Summer'), 'claude');
    expect(undoing.take(step('undo'), 'undo')).toBe('done');
    expect(now()).toBe(page('Team offsite'));
  });

  it('keeps what others did beside a step that went on for a while', () => {
    const { undoing, put, step, now } = open();
    put(page('S'), PERSON);
    put(page('S').replace('Below', 'Under'), 'claude');
    put(page('Summer').replace('Below', 'Under'), PERSON);
    expect(undoing.take(step('undo'), 'undo')).toBe('done');
    expect(now()).toBe(page('Team offsite').replace('Below', 'Under'));
  });

  it('brings back the one change of a suggestion that was accepted when the rest was answered', () => {
    const { doc, undoing, step } = open();
    const all = doc.getMap('suggestions');
    all.set('s', 'both');
    const accepted = new Accepted('one');
    accepted.alone.set('s', 'first');
    doc.transact(() => all.set('s', 'second'), accepted);
    undoing.stopCapturing();
    doc.transact(() => all.delete('s'), PERSON);
    expect(undoing.take(undoing.undoStack[0]!, 'undo')).toBe('done');
    expect(all.toJSON()).toEqual({ 's-2': 'first' });
    // And the answer to the rest is still the person's to take back.
    expect(undoing.take(step('undo'), 'undo')).toBe('done');
    expect(all.toJSON()).toEqual({ 's-2': 'first', s: 'second' });
  });
});

it('passes over what is never taken back, such as when a design was approved', () => {
  const doc = new Y.Doc();
  const undoing = new Undoing(doc, ['decisions'], new Set([PERSON]), () => {}, stays);
  const put = (key: string, more: object) =>
    doc.transact(() => {
      const entry = { date: key, decision: 'Say "state": now', by: 'Ada', ...more };
      doc.getMap('decisions').set(key, JSON.stringify(entry));
    }, PERSON);
  put('1', {});
  undoing.stopCapturing();
  put('2', { state: 'approved' });
  expect(undoing.undoStack).toHaveLength(1);
  expect(undoing.take(undoing.next('undo')!, 'undo')).toBe('done');
  expect([...doc.getMap('decisions').keys()]).toEqual(['2']);
});

describe('something done beside the document', () => {
  const start = () => {
    const doc = new Y.Doc();
    const undoing = new Undoing(doc, ['notes'], new Set([PERSON]), () => {});
    const write = (key: string) =>
      doc.transact(() => void doc.getMap('notes').set(key, 'x'), PERSON);
    return { undoing, write };
  };
  /** Work that ends when it is told to. */
  const later = () => {
    let end!: (came: 'done' | 'not' | 'never') => void;
    const work = () => new Promise<'done' | 'not' | 'never'>((done) => (end = done));
    return { work, end: (came: 'done' | 'not' | 'never') => end(came) };
  };

  it('keeps its place among the steps while more is done', async () => {
    const { undoing, write } = start();
    const [undo, redo] = [later(), later()];
    write('a');
    const step = undoing.beside({ undo: undo.work, redo: redo.work });
    expect(undoing.next('undo')).toBe(step);
    let done = undoing.takeBeside(step, 'undo');
    undo.end('done');
    await done;
    expect(undoing.next('redo')).toBe(step);
    done = undoing.takeBeside(step, 'redo');
    write('b');
    redo.end('done');
    await done;
    expect(undoing.undoStack.indexOf(step)).toBe(1);
    expect(undoing.undoStack).toHaveLength(3);
    // An edit while it is taken back leaves nothing to do again.
    done = undoing.takeBeside(step, 'undo');
    write('c');
    undo.end('done');
    await done;
    expect(undoing.canRedo).toBe(false);
  });

  it('stays when it could not be done now, and goes when it never can', async () => {
    const { undoing, write } = start();
    const undo = later();
    write('a');
    const step = undoing.beside({ undo: undo.work, redo: undo.work });
    let done = undoing.takeBeside(step, 'undo');
    undo.end('not');
    await done;
    expect(undoing.next('undo')).toBe(step);
    done = undoing.takeBeside(step, 'undo');
    undo.end('never');
    await done;
    expect(undoing.has(step)).toBe(false);
    expect(undoing.canUndo).toBe(true);
  });
});

describe('a suggestion that went along with a step', () => {
  it('does not hold the step back once it is settled', () => {
    const doc = new Y.Doc();
    const [items, suggestions] = [doc.getMap('items'), doc.getMap('suggestions')];
    items.set('s', '{"x":0}');
    suggestions.set('n', '{"after":{"x":40}}');
    const undoing = new Undoing(doc, ['items', 'suggestions'], new Set([PERSON]), () => {});
    doc.transact(() => {
      items.set('s', '{"x":300}');
      suggestions.set('n', '{"after":{"x":340}}');
    }, PERSON);
    suggestions.delete('n');
    expect(undoing.take(undoing.next('undo')!, 'undo')).toBe('done');
    expect(items.get('s')).toBe('{"x":0}');
    expect(suggestions.has('n')).toBe(false);
  });
});
