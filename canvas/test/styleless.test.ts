import { createElement, forwardRef, memo, Component } from 'react';
import { describe, expect, it } from 'vitest';
import { takesNoStyle } from '../frame/styleless';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
describe('whether a component takes a style', () => {
  it('is surely not so when its code names other props only', () => {
    expect(takesNoStyle(() => null)).toBe(true);
    expect(takesNoStyle(({ name, show = 'a(b' }: any) => name + show)).toBe(true);
    expect(takesNoStyle((props: any) => createElement('p', null, props.name))).toBe(true);
    expect(takesNoStyle(memo(({ name }: any) => name))).toBe(true);
    expect(takesNoStyle(forwardRef(({ name }: any, ref) => name))).toBe(true);
  });
  it('may be so in any other case', () => {
    expect(takesNoStyle(({ style }: any) => style)).toBe(false);
    expect(takesNoStyle(({ name, ...rest }: any) => createElement('p', rest, name))).toBe(false);
    expect(takesNoStyle((props: any) => createElement('p', props))).toBe(false);
    expect(takesNoStyle((props: any) => createElement('p', { style: props.style }))).toBe(false);
    expect(takesNoStyle((props: any) => props['style'])).toBe(false);
    expect(
      takesNoStyle(
        class extends Component {
          override render() {
            return null;
          }
        },
      ),
    ).toBe(false);
    expect(takesNoStyle((({ style }: any) => style).bind(null))).toBe(false);
    expect(takesNoStyle('div')).toBe(false);
    expect(takesNoStyle({})).toBe(false);
  });
});
