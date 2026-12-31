// The tools a person draws with, in a strip over the canvas. A tool with kinds has them in a menu, and
// the tools that have no room in a narrow window are in one too.
import { useCallback, useContext, useState, type ReactNode } from 'react';
import {
  IconButton,
  Menu,
  MenuItem,
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from '@canvas/design';
import { ChevronDown, MoreHorizontal } from './icons';
import { rove } from './roving';
import { useHandBack } from './handBack';
import { besidePanel, Lying } from './Side';
import { fitting, type Tool } from './tools';

/** A button among the tools that does something at once. */
interface Also<Id> {
  /** The tool that it goes before. */
  before: Id;
  label: string;
  keys: string;
  Icon: Tool['Icon'];
  run: () => void;
}

/** The tools that change nothing. */
const IDLE = ['select', 'hand'];

export function ToolDock<Id extends string>({
  tools,
  tool,
  onTool,
  disabled,
  focusCanvas,
  kinds = {},
  also,
}: {
  tools: Tool<Id>[];
  tool: Id;
  onTool: (id: Id) => void;
  /** Give the keyboard back to the canvas. */
  focusCanvas: () => void;
  /** While the canvas cannot be changed. */
  disabled?: boolean;
  /** For a tool with kinds: the name of its menu, and what is in it. */
  kinds?: Partial<Record<Id, { label: string; items: ReactNode }>>;
  also?: Also<Id>;
}) {
  const back = useHandBack(focusCanvas);
  const [room, setRoom] = useState(Infinity);
  const measure = useCallback((el: HTMLDivElement | null) => {
    const around = el?.parentElement;
    if (!around) return;
    const watch = new ResizeObserver(() => setRoom(around.clientWidth));
    watch.observe(around);
    setRoom(around.clientWidth);
    return () => watch.disconnect();
  }, []);
  const free = besidePanel(room, useContext(Lying));
  const shown = fitting(tools, tool, (id) => !!kinds[id], !!also, free.w);
  const left = tools.filter((t) => !shown.includes(t));
  const button = also && left.length === 0 && (
    <ToolbarButton
      label={also.label}
      shortcut={also.keys}
      onClick={also.run}
      className={disabled ? 'dz-idle' : undefined}
    >
      <also.Icon size={18} aria-hidden="true" />
    </ToolbarButton>
  );
  return (
    <div
      ref={measure}
      data-region
      className="dz-dock"
      {...back}
      onPointerDown={(e) => {
        e.stopPropagation();
        back.onPointerDown(e);
      }}
    >
      <Toolbar role="toolbar" aria-label="Tools" aria-disabled={disabled} onKeyDown={rove}>
        {shown.map(({ id, label, keys, Icon, apart }) => {
          const more = kinds[id];
          return (
            <span key={id} className="dz-dock-tool">
              {id === also?.before && button}
              {apart && <ToolbarSeparator />}
              <ToolbarButton
                label={label}
                shortcut={keys}
                pressed={tool === id}
                className={disabled && !IDLE.includes(id) ? 'dz-idle' : undefined}
                onClick={() => onTool(id)}
              >
                <Icon size={18} aria-hidden="true" />
              </ToolbarButton>
              {more && (
                <Menu
                  align="center"
                  label={more.label}
                  trigger={
                    <button
                      type="button"
                      className="dc-bubble-button dz-dock-more"
                      aria-label={more.label}
                    >
                      <ChevronDown size={12} aria-hidden="true" />
                    </button>
                  }
                >
                  {more.items}
                </Menu>
              )}
            </span>
          );
        })}
        {left.length > 0 && (
          <Menu
            label="More tools"
            trigger={
              <IconButton label="More tools" className="dc-bubble-button">
                <MoreHorizontal size={18} aria-hidden="true" />
              </IconButton>
            }
          >
            {left.map(({ id, label, keys, Icon }) => (
              <MenuItem
                key={id}
                shortcut={keys}
                icon={<Icon size={16} aria-hidden="true" />}
                onSelect={() => onTool(id)}
              >
                {label}
              </MenuItem>
            ))}
            {also && (
              <MenuItem
                shortcut={also.keys}
                icon={<also.Icon size={16} aria-hidden="true" />}
                onSelect={() => setTimeout(also.run)}
              >
                {also.label}
              </MenuItem>
            )}
          </Menu>
        )}
      </Toolbar>
    </div>
  );
}
