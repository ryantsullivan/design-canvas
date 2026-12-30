// Where the titles of the sections are on the screen, which the marks of comments stay off.
import { meets, type Box } from '../geometry';
import { toScreen } from '../view';
import type { State } from './editor';
import { boxOf, titleBox } from './items';

export function titlesOf({ order, view, window }: Pick<State, 'order' | 'view' | 'window'>): Box[] {
  return order.flatMap((item) => {
    const title = item.type === 'section' && titleBox(item, boxOf(item), view.zoom);
    const at = title && toScreen(view, title);
    return at && meets(at, { x: 0, y: 0, ...window }) ? [at] : [];
  });
}
