import {
  CommandMenu as Shared,
  projectFiles,
  useThemeCommands,
  type Command as Shown,
} from '@canvas/design';
import { shownKeys, type Command } from './commands';

const shown = (c: Command, group: string = c.group): Shown => ({
  ...c,
  group,
  keys: shownKeys(c.keys),
  keywords: [...(c.keywords ?? []), c.group],
});

/** Every action, and every file of the project, found by typing part of its name. */
export function CommandMenu({
  commands,
  suits = [],
  open,
  onOpenChange,
}: {
  commands: Command[];
  /** The ids of the commands for what is selected, the likeliest first. They come before all others. */
  suits?: string[] | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const first = suits.flatMap((id) => commands.find((c) => c.id === id && c.enabled) ?? []);
  const themes = useThemeCommands();
  const others = commands.filter((c) => !first.includes(c));
  return (
    <Shared
      commands={[
        ...first.map((c) => shown(c, 'Selection')),
        ...others.filter((c) => !c.searched).map((c) => shown(c)),
        ...themes,
      ]}
      more={others.filter((c) => c.searched).map((c) => shown(c))}
      open={open}
      onOpenChange={onOpenChange}
      files={projectFiles}
    />
  );
}
