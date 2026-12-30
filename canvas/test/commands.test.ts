import { expect, it } from 'vitest';
import { pressed } from '../src/commands';

const press = (key: string, held: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey', true>> = {}) =>
  ({
    key,
    code: 'Digit6',
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...held,
    getModifierState: () => !!held.altKey,
  }) as unknown as KeyboardEvent;

it('takes brackets on layouts that type them with Option or AltGr', () => {
  expect(pressed(press(']'), ']', false)).toBe(true);
  expect(pressed(press(']', { altKey: true }), ']', true)).toBe(true);
  expect(pressed(press(']', { altKey: true, ctrlKey: true }), ']', false)).toBe(true);
  expect(pressed(press(']', { ctrlKey: true }), ']', false)).toBe(false);
  expect(pressed(press('['), ']', false)).toBe(false);
});

it('takes brackets by their place when a layout types something else there', () => {
  const at = (key: string, code: string, altKey = false) =>
    ({ ...press(key, { ctrlKey: true }), code, altKey }) as unknown as KeyboardEvent;
  expect(pressed(at('ü', 'BracketLeft'), 'Mod-[', false)).toBe(true);
  expect(pressed(at('ü', 'BracketLeft', true), 'Mod-Alt-[', false)).toBe(true);
  expect(pressed(at('[', 'BracketLeft', true), 'Mod-[', false)).toBe(false);
  expect(pressed(at('[', 'BracketLeft'), 'Mod-]', false)).toBe(false);
  // Zooming in on a German keyboard.
  expect(pressed(at('+', 'BracketRight'), 'Mod-]', false)).toBe(false);
  expect(pressed(at('+', 'BracketRight'), 'Mod-=', false)).toBe(true);
});
