// What the page of all designs and boards can do, as one list for its keys, its command menu, its list
// of keys and its right-click menu.
import type { Command } from './commands';
import { titleOf, type Listed } from './home';
import type { Kind } from './HomeView';
import { KEYS, type Act } from './HomeCard';

export interface HomeActs {
  files: Listed[];
  /** The one whose card has the keyboard. */
  picked: Listed | undefined;
  /** What was done last, which can be taken back. */
  last: string | undefined;
  /** Whether there are both designs and boards to show. */
  both: boolean;
  /** Whether there is enough to search in. */
  many: boolean;
  /** Whether something was deleted. */
  bin: boolean;
  undo: () => void;
  start: (kind: Listed['kind']) => void;
  search: () => void;
  show: (kind: Kind) => void;
  openBin: () => void;
  open: (file: Listed, aside?: boolean) => void;
  act: (file: Listed, what: Act) => void;
  repair: (file: Listed) => void;
  openMenu: () => void;
  openShortcuts: () => void;
}

export function homeCommands(on: HomeActs): Command[] {
  const { picked } = on;
  const sound = picked && !picked.problem ? picked : undefined;
  const named = (what: string, file = picked) =>
    file ? `${what} “${file.problem ? file.path : titleOf(file)}”` : what;
  const doTo = (what: Act, file: Listed | undefined) => ({
    keys: KEYS[what],
    enabled: !!file,
    once: true,
    run: () => file && on.act(file, what),
  });
  const show = (id: Kind, title: string): Command => ({
    id: `show.${id}`,
    title,
    group: 'View',
    keys: '',
    keywords: ['filter', 'only', 'list', 'kind'],
    enabled: on.both,
    run: () => on.show(id),
  });
  return [
    {
      id: 'new.design',
      title: 'New design',
      group: 'File',
      keys: '',
      keywords: ['create', 'add', 'make', 'begin', 'start', 'screen', 'page'],
      enabled: true,
      run: () => on.start('design'),
    },
    {
      id: 'new.board',
      title: 'New board',
      group: 'File',
      keys: '',
      keywords: ['create', 'add', 'make', 'begin', 'start', 'whiteboard', 'canvas'],
      enabled: true,
      run: () => on.start('board'),
    },
    {
      id: 'open',
      title: named('Open', sound),
      group: 'File',
      // The card is a link, which the browser follows by this key.
      keys: 'Enter',
      native: true,
      keywords: ['go to', 'edit', 'show'],
      enabled: !!sound,
      run: () => sound && on.open(sound),
    },
    {
      id: 'open.aside',
      title: sound ? `${named('Open', sound)} in a new tab` : 'Open in a new tab',
      group: 'File',
      keys: '',
      keywords: ['window'],
      enabled: !!sound,
      run: () => sound && on.open(sound, true),
    },
    {
      id: 'duplicate',
      title: named('Duplicate', sound),
      group: 'File',
      keywords: ['copy', 'clone'],
      ...doTo('duplicate', sound),
    },
    {
      id: 'rename',
      title: named('Rename', sound),
      group: 'File',
      keywords: ['title', 'name', 'call'],
      ...doTo('rename', sound),
    },
    {
      id: 'delete',
      title: named('Delete'),
      group: 'File',
      keywords: ['remove', 'trash', 'bin', 'throw away'],
      also: ['Backspace'],
      ...doTo('delete', picked),
    },
    ...(picked?.repair
      ? [
          {
            id: 'repair',
            title: 'Ask AI to repair it',
            group: 'File' as const,
            keys: '',
            keywords: ['damaged', 'broken', 'fix'],
            enabled: true,
            run: () => on.repair(picked),
          },
        ]
      : []),
    {
      id: 'undo',
      title: on.last ? `Undo: ${on.last}` : 'Undo',
      group: 'Edit',
      keys: 'Mod-Z',
      keywords: ['take back', 'revert', 'restore'],
      enabled: !!on.last,
      once: true,
      run: on.undo,
    },
    {
      id: 'search',
      title: 'Search designs and boards',
      group: 'View',
      keys: '',
      keywords: ['find', 'look for', 'filter'],
      enabled: on.many,
      run: on.search,
    },
    show('all', 'Show designs and boards'),
    show('design', 'Show only designs'),
    show('board', 'Show only boards'),
    {
      id: 'deleted',
      title: 'Show what was deleted',
      group: 'View',
      keys: '',
      keywords: ['trash', 'bin', 'restore', 'put back', 'recover', 'undelete', 'removed'],
      enabled: on.bin,
      run: on.openBin,
    },
    {
      id: 'shortcuts',
      title: 'Keyboard shortcuts',
      group: 'Panels',
      keys: 'Mod-/',
      anywhere: ['Mod-/'],
      also: ['?'],
      keywords: ['help', 'keys', 'hotkeys'],
      enabled: true,
      run: on.openShortcuts,
    },
    {
      id: 'menu',
      title: 'Command menu',
      group: 'Panels',
      keys: 'Mod-K',
      whileTyping: true,
      enabled: true,
      run: on.openMenu,
    },
    // Last, since there can be many: they are for whoever types the title of one. The one that has the
    // keyboard is at the top already.
    ...on.files
      .filter((file) => !file.problem && file !== picked)
      .map((file): Command => ({
        id: `open ${file.kind}:${file.path}`,
        title: `Open “${titleOf(file)}”`,
        group: 'Designs and boards',
        keys: '',
        keywords: [file.path, file.kind, 'go to'],
        enabled: true,
        run: () => on.open(file),
      })),
  ];
}
