import { describe, expect, it } from 'vitest';
import { placeOf } from '../src/pictures';
import { aloneOf, grouped, piecesOf, sheetOf } from '../src/insertable';
import type { KitInfo } from '../src/studio';

const kit = {
  components: {
    Tabs: {
      group: 'Navigation',
      description: 'Switches between parts.',
      insert: { code: '<Tabs />' },
    },
    TabsList: { group: 'Navigation', partOf: 'Tabs' },
    Card: {
      group: 'Content',
      description: 'Holds a button and more.',
      insert: { code: '<Card />', width: 320 },
    },
    IconButton: { group: 'Actions', props: { label: { required: true } } },
    Button: { group: 'Actions', description: 'Starts something.' },
    ButtonGroup: { group: 'Actions', description: 'Buttons side by side.' },
    Portal: { element: false },
    Screen: { group: 'Layout', insert: false },
    Dialog: { group: 'Over the page', element: false, insert: { code: '<Dialog />', over: true } },
  },
} as unknown as KitInfo;
const names = (words?: string) =>
  grouped(piecesOf(kit), words).map((g) => [g.name, ...g.pieces.map((p) => p.name)]);

describe('the components to insert', () => {
  it('are found by what else people call them', () => {
    expect(names('modal')).toEqual([['Over the page', 'Dialog']]);
  });

  it('are the ones that can stand by themselves, in the order people look for them', () => {
    expect(names()).toEqual([
      ['Actions', 'Button', 'ButtonGroup'],
      ['Content', 'Card'],
      ['Navigation', 'Tabs'],
      ['Over the page', 'Dialog'],
    ]);
    expect(piecesOf(null)).toEqual([]);
  });
  it('are found by their name first, then by what they are for', () => {
    expect(names('buttons')).toEqual([
      ['Actions', 'Button', 'ButtonGroup'],
      ['Content', 'Card'],
    ]);
    expect(names('button group')).toEqual([['Actions', 'ButtonGroup']]);
    expect(names('parts')).toEqual([['Navigation', 'Tabs']]);
    expect(names('spaceship')).toEqual([]);
  });
  it('are drawn together, apart from what shows over the page', () => {
    const [button, ...more] = piecesOf(kit).filter((p) => !p.over);
    const sheet = sheetOf([button!, ...more]);
    expect(sheet).toContain("import { Button, ButtonGroup, Card, Tabs } from '@kit';");
    expect(sheet).toContain('<Cell_ width={320} ><Try_><Card /></Try_></Cell_>');
    expect(aloneOf(piecesOf(kit).find((p) => p.over)!)).toContain('\n<Dialog />\n');
    // The last of eight is the second in the second row.
    expect(placeOf(7, 8)).toEqual({
      backgroundSize: '600% 200%',
      backgroundPosition: '20% 100%',
    });
  });
});
