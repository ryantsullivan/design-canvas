import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { askWith, askAgain, keep, typeOf, withFiles } from '../frame/assets';

const ask = vi.fn();
beforeEach(() => {
  ask.mockReset();
  askWith(ask);
  askAgain();
});
const draw = (tag: string, props: object) =>
  renderToStaticMarkup(createElement(typeOf(tag) as 'img', props));

it('asks for every file of a set, with or without spaces between them', () => {
  draw('img', { srcSet: 'assets/a.png 1x,assets/b.png 2x, assets/c.png 3x' });
  expect(ask.mock.calls.map(([src]) => src)).toEqual([
    'assets/a.png',
    'assets/b.png',
    'assets/c.png',
  ]);
});

it('shows a file once it has come, and leaves other addresses alone', () => {
  const late = createElement(typeOf('img') as 'img', { src: 'assets/late.png' });
  expect(renderToStaticMarkup(late)).toBe('<img/>');
  keep('assets/late.png', new Blob(['x']), 1);
  expect(renderToStaticMarkup(late)).toMatch(/src="blob:/);
  keep('assets/late.png', null, 0);
  expect(renderToStaticMarkup(late)).toBe('<img/>');
  expect(draw('img', { src: 'data:image/gif;base64,AA' })).toContain('data:image/gif;base64,AA');
});

it('fills in styles, and says when they have to be drawn again', () => {
  const props = { style: { background: 'url(assets/back.png)', color: 'red' } };
  expect(withFiles('div', props)).toEqual({ style: { background: 'none', color: 'red' } });
  expect(keep('assets/back.png', null, 0)).toBe(false);
  expect(keep('assets/back.png', new Blob(['x']), 1)).toBe(true);
  expect(withFiles('div', props)).toMatchObject({
    style: { background: expect.stringMatching(/^url\("blob:/) },
  });
  const plain = { style: { color: 'red' } };
  expect(withFiles('div', plain)).toBe(plain);
  expect(typeOf('div')).toBe('div');
});
