import { useContext, useEffect, useRef, useState } from 'react';
import { BrokenProperties } from './Broken';
import { Button, IconButton, Menu, MenuRadioGroup, MenuRadioItem } from '@canvas/design';
import { AnimationField, BackgroundField, FidelityField, VariantSection } from './Artboards';
import { DataField, DateField, DaysField, ElsewhereField, MonthField } from './DataFields';
import { chartOf, isDay, listIn, propData, seriesIn, tableOf } from './data';
import { DrawnFrom, ReferenceProperties } from './References';
import { hasRtl } from './board/letters';
import { boxOf, type Artboard } from './design';
import { useDragged } from './dragged';
import { type Editor, type State } from './editor';
import {
  KeysBack,
  useSums,
  More,
  NumberField,
  Section,
  SelectField,
  TokenField,
  plain,
  type Shared,
} from './Fields';
import { SIDES } from './FloatingBar';
import { tokenAt } from './Another';
import { letteringOf, shareInUse, shareOf, spacingTokens } from './lettering';
import {
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Bold,
  ChevronDown,
  Italic,
  Replace,
  TextAlignCenter,
  TextAlignEnd,
  PilcrowLeft,
  PilcrowRight,
  TextAlignStart,
  Underline,
} from './icons';
import { IconField } from './IconGrid';
import { iconsOf } from './kitIcons';
import { LinkProperties, LinksSection } from './Links';
import { lengthInUse, shadowInUse } from './inUse';
import { spaced } from './names';
import { settingFor, styleOfSetting } from './lengths';
import { OutlineFields } from './Outline';
import { ColourField, lookOf, LengthField } from './PickedLook';
import { idOf, type LaidOut } from './protocol';
import type { Data, PropSchema, SourceElement, StyleValues, Written } from './studio';
import { SampleSection, StatesSection } from './StatesView';
import { Tweaks } from './TweaksView';
import { tokensOf, words, type Token } from './tokens';

const WEIGHTS = [
  { value: '400', label: 'Regular' },
  { value: '500', label: 'Medium' },
  { value: '600', label: 'Semibold' },
  { value: '700', label: 'Bold' },
];
const ALONG = [
  { value: 'flex-start', label: 'Start' },
  { value: 'center', label: 'Center' },
  { value: 'flex-end', label: 'End' },
  { value: 'space-between', label: 'Spread out' },
];
const ACROSS = [
  { value: 'stretch', label: 'Stretch' },
  { value: 'flex-start', label: 'Start' },
  { value: 'center', label: 'Center' },
  { value: 'flex-end', label: 'End' },
];
export const SIZES = [
  { name: 'Desktop', width: 1280, height: 800, words: ['web', 'computer', 'wide'] },
  { name: 'Laptop', width: 1024, height: 720, words: ['web', 'computer'] },
  { name: 'Tablet', width: 768, height: 1024, words: ['device', 'portrait'] },
  { name: 'Phone', width: 390, height: 844, words: ['mobile', 'device', 'app'] },
  { name: 'Square', width: 1080, height: 1080, words: ['poster', 'post', 'social'] },
];

export function Properties({ editor, state }: { editor: Editor; state: State }) {
  const { selection } = state;
  // Whoever needs the settings under More needs them for the next element too.
  const [more, setMore] = useState(false);
  const artboard = editor.current;
  const picked = editor.picked();
  const flow = state.design.flows.find((f) => f.id === state.link);
  // A setting that is folded away shows when something leads to it.
  const { leads } = state;
  useEffect(() => {
    if (leads?.folded) setMore(true);
  }, [leads]);
  return (
    <aside className="dz-properties" aria-label="Properties" data-region tabIndex={-1}>
      {flow ? (
        <LinkProperties key={flow.id} editor={editor} state={state} flow={flow} />
      ) : picked && picked.elements.length > 0 ? (
        <>
          <ElementProperties
            key={`${picked.artboard} ${picked.elements.map((e) => e.id).join()}`}
            editor={editor}
            state={state}
            more={more}
            onMore={setMore}
          />
          {artboard && (
            <Tweaks
              key={`tweaks ${artboard.id}`}
              editor={editor}
              state={state}
              artboard={artboard}
              title={`Tweaks of ${artboard.name}`}
            />
          )}
        </>
      ) : artboard ? (
        <ArtboardProperties key={artboard.id} editor={editor} state={state} artboard={artboard} />
      ) : state.references.length > 0 ? (
        <ReferenceProperties editor={editor} state={state} />
      ) : selection.artboards.length > 1 ? (
        <>
          <h2>{selection.artboards.length} artboards</h2>
          <Section title="Place">
            <AlignRow editor={editor} />
          </Section>
          <FidelityField
            editor={editor}
            artboards={state.design.artboards.filter((a) => selection.artboards.includes(a.id))}
          />
        </>
      ) : (
        <>
          <h2>Properties</h2>
          <p className="dz-quiet">Select an artboard or something on it to see its properties.</p>
          {state.design.artboards.map((a) => (
            <Tweaks
              key={a.id}
              editor={editor}
              state={state}
              artboard={a}
              title={`Tweaks of ${a.name}`}
            />
          ))}
        </>
      )}
    </aside>
  );
}

function ArtboardProperties({
  editor,
  state,
  artboard: a,
}: {
  editor: Editor;
  state: State;
  artboard: Artboard;
}) {
  const at = { ...boxOf(a), ...useDragged(editor)[a.id] };
  const size = SIZES.find((s) => s.width === a.width && s.height === a.height);
  const change = (field: 'x' | 'y' | 'width' | 'height') => (value: number | null) => {
    if (value === null) return;
    const n = Math.round(value);
    const kept = field === 'width' || field === 'height' ? Math.min(20_000, Math.max(1, n)) : n;
    editor.changeArtboard(a.id, { [field]: kept }, `${field} ${a.id}`);
  };
  const errors = editor.errorsOf(a.id);
  const below = editor.belowEdge(a.id);
  return (
    <>
      <h2 dir="auto">{a.name}</h2>
      {errors.length > 0 && (
        <BrokenProperties editor={editor} artboard={a} errors={errors} zoom={state.view.zoom} />
      )}
      <VariantSection editor={editor} state={state} artboard={a} />
      <Tweaks editor={editor} state={state} artboard={a} />
      <DrawnFrom editor={editor} state={state} artboard={a} />
      <SampleSection editor={editor} state={state} artboard={a} />
      <StatesSection editor={editor} state={state} artboard={a} />
      <BackgroundField editor={editor} state={state} artboard={a} />
      <Section title="Place and size">
        <div className="dz-numbers">
          <NumberField label="X" name="Left" unit="px" value={at.x} onChange={change('x')} />
          <NumberField label="Y" name="Top" unit="px" value={at.y} onChange={change('y')} />
          <NumberField
            label="W"
            name="Width"
            unit="px"
            least={1}
            value={at.w}
            onChange={change('width')}
          />
          <NumberField
            label="H"
            name="Height"
            unit="px"
            least={1}
            value={at.h}
            onChange={change('height')}
          />
        </div>
        <Menu
          align="end"
          label="Size"
          trigger={
            <button type="button" className="dz-choice">
              <span className="dz-choice-text">{size?.name ?? 'Common sizes'}</span>
              <ChevronDown size={12} aria-hidden="true" />
            </button>
          }
        >
          <MenuRadioGroup
            value={size?.name ?? ''}
            onValueChange={(name) => {
              const to = SIZES.find((s) => s.name === name);
              if (to) editor.changeArtboard(a.id, { width: to.width, height: to.height });
            }}
          >
            {SIZES.map((s) => (
              <MenuRadioItem key={s.name} value={s.name}>
                {s.name}
                <span className="dz-token-size">
                  {s.width} × {s.height}
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </Menu>
        {below > 0 && (
          <p className="dz-below">
            <span>{below} px of its content are below the edge.</span>{' '}
            <button
              type="button"
              className="dz-link"
              disabled={!editor.editable}
              onClick={() => {
                void editor.fitHeight([a.id]);
                // It goes away, and the next key is for the artboard.
                editor.focusCanvas();
              }}
            >
              Fit height to content
            </button>
          </p>
        )}
      </Section>
      <AnimationField editor={editor} artboard={a} />
      <FidelityField editor={editor} artboards={[a]} />
      <LinksSection editor={editor} state={state} artboard={a.id} />
    </>
  );
}

function AlignRow({ editor }: { editor: Editor }) {
  return (
    <div className="dz-align" role="group" aria-label="Align">
      {SIDES.map(({ side, label, keys, Icon }) => (
        <IconButton
          key={side}
          size="sm"
          label={label}
          shortcut={keys}
          disabled={!editor.canAlign(side)}
          onClick={() => editor.align(side)}
        >
          <Icon size={14} aria-hidden="true" />
        </IconButton>
      ))}
      <IconButton
        size="sm"
        label="Even gaps across"
        shortcut="Alt-Shift-H"
        disabled={!editor.canDistribute}
        onClick={() => editor.distribute('x')}
      >
        <AlignHorizontalDistributeCenter size={14} aria-hidden="true" />
      </IconButton>
      <IconButton
        size="sm"
        label="Even gaps down"
        shortcut="Alt-Shift-V"
        disabled={!editor.canDistribute}
        onClick={() => editor.distribute('y')}
      >
        <AlignVerticalDistributeCenter size={14} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

/** Settings of a component that matter to its code more than to how it looks. */
const CODE =
  /^(as|paddingX|paddingY|asChild|id|key|type|role|dir|tabIndex|locale|sideOffset|collapsible|closeButton|accept|multiple|required|open|defaultOpen|numberOfMonths|aria-.*|data-.*)$/;
/** The styles that are written over a setting of a component. */
const OVER: Record<string, string[]> = {
  size: ['fontSize'],
  weight: ['fontWeight'],
  align: ['textAlign'],
  background: ['background', 'backgroundColor'],
  radius: ['borderRadius'],
};
/** The number of a setting that is a length. */
const IN_PIXELS = /^(height|width)$|(Height|Width)$/;
/** What people do change on an element that is not one of the kit's components. */
const PLAIN = /^(alt|href|label|placeholder|src|strokeWidth|title|value)$/;

const LETTERS = [
  ['bold', 'Bold', 'Mod-B', Bold],
  ['italic', 'Italic', 'Mod-I', Italic],
  ['underline', 'Underline', 'Mod-U', Underline],
] as const;

function ElementProperties({
  editor,
  state,
  more,
  onMore,
}: {
  editor: Editor;
  state: State;
  /** Whether the settings under More show. */
  more: boolean;
  onMore: (more: boolean) => void;
}) {
  const { kit, layouts } = state;
  const { artboard, nodes, elements } = editor.picked()!;
  const places = useDragged(editor);
  const only = elements.length === 1 ? elements[0]! : null;
  const node = nodes[0];
  const look = lookOf(editor, state)!;
  const { laid, holdsWords } = look;
  /** What the drag has made of a place or a size by now, where it changes that. */
  const pulled = (name: string): number | undefined => {
    const to = only && node && places[node.key];
    return to ? { left: to.x, top: to.y, width: to.w, height: to.h }[name] : undefined;
  };
  const style = (...names: string[]): Shared => {
    const value = pulled(names[0]!);
    return value === undefined ? look.style(...names) : { value };
  };
  const set = (values: StyleValues, tag?: string) => editor.style(values, tag);
  const number = (name: string) => {
    const v = plain(style(name));
    return typeof v === 'number' ? v : null;
  };
  /** What a size or place field shows when its value is not a plain number of pixels. */
  const showsFor = (name: string, laidOut: (n: LaidOut) => number | undefined) => {
    const v = style(name);
    if (v === 'mixed') return 'Mixed';
    // What a group's style says is what it was made with.
    const written = nodes.some((n) => n.holding) ? null : plain(v);
    // As wide as its words comes to a number, which is what a person wants to know.
    if (typeof written === 'string' && written !== 'max-content') return written;
    const all = new Set(nodes.map((n) => Math.round(laidOut(n) ?? NaN)));
    if (all.size > 1) return 'Mixed';
    const [one = NaN] = all;
    return Number.isNaN(one) ? '' : String(one);
  };

  const pictures = editor.incoming.picture() !== null;
  const known = kit?.components[only?.name.split('.')[0] ?? '']?.props ?? {};
  const icons = iconsOf(kit);
  const { copy, copies: drawn } = node ? editor.copyOf(artboard, node.key) : { copy: 0, copies: 1 };
  /** What a setting is, wherever in the file it is written. */
  const dataOf = (name: string) => (only ? propData(only, name, copy, drawn) : undefined);
  /** The rows of a chart are one table with its series, and what names them. */
  const chart = chartOf(known, dataOf);
  const charted = !!chart && !!tableOf(dataOf('data'), chart);
  const fields: Setting[] = only
    ? [
        ...Object.entries(known).map(([name, schema]) => ({
          name,
          schema,
          value: only.props[name] ?? null,
          // What is set already is not hidden.
          code: CODE.test(name) && !only.props[name] && !only.style[styleOfSetting(name) ?? name],
        })),
        ...Object.entries(only.props)
          .filter(
            ([name]) =>
              !(name in known) &&
              !/^(on[A-Z]|className$|children$|ref$|style$|data-name$)/.test(name),
          )
          .map(([name, value]) => ({
            name,
            schema: { type: 'value' in value ? typeof value.value : 'string' },
            value,
            code: !PLAIN.test(name),
          })),
      ]
        .map(({ value, ...f }): Setting => {
          const data = dataOf(f.name);
          if (!value || data === undefined) return { ...f, value };
          if ('value' in value && !(data && typeof data === 'object')) return { ...f, value };
          // Written elsewhere in the file, a plain value is still a plain value.
          return data === null || typeof data !== 'object'
            ? { ...f, value: { value: data }, elsewhere: true }
            : { ...f, value, data };
        })
        .filter((f) => canShow(f) || takesDate(f))
        // What a control starts with and what it is held at are one thing to a person. The second stands
        // still when it is played, so it shows only where the file has it, in the place of the first.
        .filter((f) => f.schema.of === 'Date' || f.value || !(startOf(f.name) in known))
        .filter((f) => f.schema.of === 'Date' || !(HELD[f.name] && only.props[HELD[f.name]!]))
        // Only one of the two dates counts, and a calendar that picks nothing has no day.
        .filter((f) => !(f.name === 'value' && f.schema.of === 'Date' && !f.value))
        .filter(
          (f) =>
            !(f.name === 'defaultValue' && f.schema.of === 'Date' && only.props.value) &&
            !(f.name === 'selected' && f.schema.of === 'Date' && !f.value && !dataOf('mode')),
        )
        .filter((f) => !(charted && (f.name === 'x' || f.name === 'series')))
        // A picture is replaced, not typed.
        .filter((f) => !(pictures && f.name === 'src'))
    : [];
  /** Whether the element is a component with a setting of its own for that. Then the one written on it
   * as a style shows only where there is one, so that each thing has one field. */
  const sized = holdsWords && !!only && !!settingFor(kit, only.name, 'fontSize');
  const sets = (setting: string) => {
    const { token, options } = known[setting] ?? {};
    // By that name some set another thing: how wide they get, or where what they hold stands.
    const same =
      setting === 'size'
        ? token === 'size' || token === 'control'
        : setting !== 'align' || (only?.name === 'Text' && !!options);
    return setting in known && same;
  };
  const itself = (setting: string, ...styles: string[]) =>
    sets(setting) && !styles.some(look.writes);
  /** One that a style is written over does nothing. The style shows in its place, and once that is gone
   * the setting counts again. A size of a control is not the one of its words. */
  const under = (setting: string) =>
    (setting === 'size' && sized) ||
    (!!OVER[setting]?.some(look.writes) && sets(setting) && known[setting]?.token !== 'control');
  const shows = (setting: string) => fields.some((f) => f.name === setting) && !under(setting);
  const weights = tokensOf(kit, 'weight');
  const settings = (code: boolean) =>
    fields
      .filter((f) => f.code === code && !under(f.name))
      .map((f) => {
        const of = styleOfSetting(f.name);
        return of && only && settingFor(kit, only.name, of) ? (
          <LengthField
            key={f.name}
            editor={editor}
            state={state}
            look={look}
            of={of}
            label={LABELS[f.name] ?? spaced(f.name)}
          />
        ) : (
          field(f)
        );
      });
  /** The month that a calendar shows, or a day that is picked in it. */
  const month = [dataOf('defaultMonth'), dataOf('selected')]
    .map((d) => (d && typeof d === 'object' && !isDay(d) && 'from' in d ? d.from : d))
    .find((d) => isDay(d));
  const field = (f: Setting) => {
    const held = startOf(f.name) in known && f.schema.of !== 'Date' && !only?.props.onChange;
    const label = (held && FIXED[f.name]) || LABELS[f.name] || spaced(f.name);
    const { name, schema, data } = f;
    // It cannot be taken away where it is written, only changed.
    const stays = f.elsewhere || writtenElsewhere(f.value);
    const say = (value: Data) => editor.setData(() => ({ [name]: value }), `${name} data`);
    if (name === 'selected' && schema.of === 'Date' && (data !== undefined || !f.value))
      return (
        <DaysField
          key={name}
          name={name}
          mode={dataOf('mode')}
          value={data ?? null}
          near={month}
          required={stays}
          onChange={(change) =>
            editor.setData((now) => {
              const next = change(now(name) ?? null);
              if (next === null && stays) return null;
              const day = next && typeof next === 'object' && !isDay(next) ? next : { from: next };
              const first = 'from' in day ? day.from : null;
              const shown = now('defaultMonth');
              // A day that is picked in another month is one to see.
              const moves =
                'defaultMonth' in known &&
                isDay(first) &&
                !writtenElsewhere(only!.props.defaultMonth) &&
                (isDay(shown) ? shown : today()).$date.slice(0, 7) !== first.$date.slice(0, 7);
              return {
                [name]: next,
                ...(moves ? { defaultMonth: { $date: `${first.$date.slice(0, 7)}-01` } } : {}),
              };
            }, `${name} data`)
          }
        />
      );
    if (takesDate(f)) {
      const Field = name === 'defaultMonth' ? MonthField : DateField;
      return (
        <Field
          key={name}
          name={name}
          label={DATES[name] ?? label}
          value={isDay(data) ? data : null}
          near={month}
          required={stays}
          onChange={(day) => void say(day)}
        />
      );
    }
    const list = listIn(name, schema, data, chart);
    if (list)
      return (
        <DataField
          key={name}
          name={name}
          label={label}
          {...list}
          onRoom={editor.keepClear}
          onChange={(change) =>
            editor.setData((now) => {
              const rows = now(name);
              if (!Array.isArray(rows)) return null;
              const next = change({ data: rows, series: chart ? seriesIn(now('series')) : null });
              if (!next) return null;
              return {
                [name]: next.data,
                ...(name === 'data' && chart && next.series
                  ? { series: next.series as unknown as Data }
                  : {}),
              };
            })
          }
        />
      );
    if (schema.options ? 'code' in (f.value ?? {}) : isCode(f))
      return <ElsewhereField key={name} label={label} onAsk={editor.askAboutSelection} />;
    const was = valueIn(f.value);
    const change = (value: string | number | boolean | null) => {
      if (!f.elsewhere) return editor.setProp(name, value);
      // Without a value it is what it would be without the setting.
      const none = typeof was === 'string' && !schema.options ? '' : was === true ? false : null;
      const to = value ?? (none === '' ? none : ((schema.default as Data | undefined) ?? none));
      if (to !== null) void say(to);
    };
    if (schema.type === 'icon' && icons.length > 0)
      return (
        <IconField
          key={name}
          label={label}
          value={f.value}
          icons={icons}
          required={schema.required || f.elsewhere}
          own={nodes.length === 1 ? nodes[0]!.icon : undefined}
          onChange={change}
        />
      );
    return <PropField key={name} {...f} label={label} onChange={change} />;
  };
  const free = nodes.length > 0 && nodes.every((n) => n.free);
  // The size of a group is that of what it holds, so it is set there.
  const group = nodes.some((n) => n.holding);
  const give = (field: 'x' | 'y' | 'w' | 'h', v: number | null) => {
    if (v !== null) editor.give(field, v);
  };
  /** The style for a width, with what lets a picture have it, which goes again when the width does. */
  const asWide = (width: number | null) => (id: string) => {
    const n = nodes.find((n) => idOf(n.key) === id);
    const limit = elements.find((e) => e.id === id)?.style.maxWidth;
    const freed = !!limit && 'value' in limit && limit.value === 'none';
    if (width !== null) return { width, ...(n && editor.unbound(artboard, n, { w: width })) };
    return { width, ...(freed && n?.free ? { maxWidth: null } : {}) };
  };
  const asHigh = (height: number | null) => (id: string) => {
    const n = nodes.find((n) => idOf(n.key) === id);
    return { height, ...(height !== null && n && editor.unbound(artboard, n, { h: height })) };
  };
  const as = (seen: string) => (seen === '' || seen === 'Mixed' ? null : Number(seen));
  const lays = nodes.length === 1 ? node?.lays : undefined;
  const plainElement = elements.every((e) => !/^[A-Z]/.test(e.name));
  /** Whether nothing but what is written gives them a fill or an outline. */
  const bare = plainElement && elements.every((e) => !e.props.className);
  const root = only && !only.parent;
  const kind = only ? editor.called(artboard, only.id)!.name : '';
  const letters = letteringOf(editor, state);
  const spacing = spacingTokens(state);
  const align = style('textAlign');
  const written = plain(align);
  // Where words go from right to left, they start at the right.
  const rtl = laid('direction') === 'rtl';
  // Only where there is something to choose: words that go that way, or an element that does.
  const turns = rtl || elements.some((e) => e.props.dir || e.texts.some(hasRtl));
  const side = String(written ?? laid('textAlign') ?? '');
  const aligned =
    rtl && (side === 'left' || side === 'right')
      ? side === 'left'
        ? 'end'
        : 'start'
      : ALIGNED[side];
  const corners = [
    ...tokensOf(kit, 'radius'),
    { value: '50%', name: 'ellipse', label: 'Ellipse', shows: '50%' },
  ];
  const copies =
    (only?.repeated || only?.component) &&
    (layouts[artboard]?.nodes.filter((n) => n.key.split('~')[0] === only.id).length ?? 0);

  return (
    <>
      <h2>{only ? kind : `${elements.length} elements`}</h2>
      {copies && copies > 1 ? (
        <p className="dz-quiet">
          Shown {copies} times. A change here applies to all of them
          {only!.data?.some((d) => d.each)
            ? ', but for the words and values that each has of its own'
            : ''}
          .
        </p>
      ) : null}
      {only && 'code' in (only.props.style ?? {}) && (
        <p className="dz-quiet">
          Its style comes from code, so some changes have to be made there.
        </p>
      )}

      {/* Those of the button that opens a dialog would say nothing about the dialog that is seen. */}
      {!root && !node?.opens && (
        <Section title="Place and size">
          <AlignRow editor={editor} />
          <div className="dz-numbers">
            {free && (
              <>
                <NumberField
                  label="X"
                  name="Left"
                  unit="px"
                  value={
                    group
                      ? as(showsFor('left', (n) => n.at && n.at.x + (n.holding?.x ?? 0)))
                      : number('left')
                  }
                  shows={showsFor('left', (n) => n.at && n.at.x + (n.holding?.x ?? 0))}
                  onChange={(v) =>
                    group
                      ? give('x', v)
                      : set({ left: v, ...(v !== null ? unanchor(elements, 'right') : {}) }, 'left')
                  }
                />
                <NumberField
                  label="Y"
                  name="Top"
                  unit="px"
                  value={
                    group
                      ? as(showsFor('top', (n) => n.at && n.at.y + (n.holding?.y ?? 0)))
                      : number('top')
                  }
                  shows={showsFor('top', (n) => n.at && n.at.y + (n.holding?.y ?? 0))}
                  onChange={(v) =>
                    group
                      ? give('y', v)
                      : set({ top: v, ...(v !== null ? unanchor(elements, 'bottom') : {}) }, 'top')
                  }
                />
              </>
            )}
            <NumberField
              label="W"
              name="Width"
              unit="px"
              least={0}
              value={group ? as(showsFor('width', (n) => n.box.w)) : number('width')}
              shows={showsFor('width', (n) => n.box.w)}
              onChange={(width) =>
                group ? give('w', width) : editor.style(asWide(width), 'width')
              }
            />
            <NumberField
              label="H"
              name="Height"
              unit="px"
              least={0}
              value={group ? as(showsFor('height', (n) => n.box.h)) : number('height')}
              shows={showsFor('height', (n) => n.box.h)}
              onChange={(height) =>
                group ? give('h', height) : editor.style(asHigh(height), 'height')
              }
            />
          </div>
        </Section>
      )}

      {only && node && (
        <LinksSection editor={editor} state={state} artboard={artboard} element={node.key} />
      )}

      {pictures && (
        <Section title="Picture">
          <Button size="sm" disabled={!editor.editable} onClick={editor.incoming.choosePicture}>
            <Replace size={14} aria-hidden="true" />
            Replace picture
          </Button>
        </Section>
      )}

      {fields.some((f) => !under(f.name)) && (
        <Section title="Settings">
          {settings(false)}
          {fields.some((f) => f.code) && (
            <More open={more} onOpen={onMore}>
              {settings(true)}
            </More>
          )}
        </Section>
      )}

      {plainElement && lays && (
        <Section title="Layout">
          {lays !== 'grid' && (
            <SelectField
              label="Direction"
              value={style('flexDirection')}
              inUse={lays === 'row' ? 'row' : 'column'}
              options={[
                { value: 'row', label: 'Across' },
                { value: 'column', label: 'Down' },
              ]}
              onChange={(flexDirection) => set({ flexDirection })}
            />
          )}
          <LengthField editor={editor} state={state} look={look} of="gap" label="Gap" />
          <SelectField
            label="Along"
            value={style('justifyContent')}
            inUse={placed(laid('justifyContent'), 'flex-start')}
            options={ALONG}
            onChange={(justifyContent) => set({ justifyContent })}
          />
          <SelectField
            label="Across"
            value={style('alignItems')}
            inUse={placed(laid('alignItems'), 'stretch')}
            options={ACROSS}
            onChange={(alignItems) => set({ alignItems })}
          />
        </Section>
      )}

      {holdsWords && (
        <Section title="Text">
          {(sized || !itself('size', 'fontSize')) && (
            <LengthField
              editor={editor}
              state={state}
              look={look}
              of="fontSize"
              label={shows('size') ? 'Text size' : 'Size'}
            />
          )}
          {!itself('weight', 'fontWeight') && (
            <SelectField
              label="Weight"
              value={weightOf(style('fontWeight'), weights)}
              options={
                weights.length > 0
                  ? weights.map((t) => ({ value: t.shows, label: t.label }))
                  : WEIGHTS
              }
              inUse={look.differs('fontWeight') ? 'Mixed' : laid('fontWeight')}
              onChange={(v) =>
                set({
                  // By the kit's own name for it, which the check asks for.
                  fontWeight:
                    v === null ? null : (weights.find((t) => t.shows === v)?.value ?? Number(v)),
                })
              }
            />
          )}
          <ColourField editor={editor} state={state} look={look} of="text" />
          {!itself('align', 'textAlign') && (
            <div className="dz-property" role="group" aria-label="Text alignment">
              <span className="dz-property-label" aria-hidden="true">
                Align
              </span>
              <span className="dz-segments">
                {(
                  [
                    [rtl ? 'end' : 'start', TextAlignStart],
                    ['center', TextAlignCenter],
                    [rtl ? 'start' : 'end', TextAlignEnd],
                  ] as const
                ).map(([value, Icon]) => (
                  <IconButton
                    key={value}
                    size="sm"
                    label={value === 'center' ? 'Center text' : `Align text to the ${value}`}
                    pressed={align !== 'mixed' && aligned === value}
                    onClick={() => set({ textAlign: written === value ? null : value })}
                  >
                    <Icon size={14} aria-hidden="true" />
                  </IconButton>
                ))}
              </span>
            </div>
          )}
          {turns && (
            <div className="dz-property" role="group" aria-label="Direction">
              <span className="dz-property-label" aria-hidden="true">
                Direction
              </span>
              <span className="dz-segments">
                {(
                  [
                    ['ltr', 'Left to right', PilcrowRight],
                    ['rtl', 'Right to left', PilcrowLeft],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <IconButton
                    key={value}
                    size="sm"
                    label={label}
                    pressed={laid('direction') === value}
                    onClick={() => editor.setProp('dir', value)}
                  >
                    <Icon size={14} aria-hidden="true" />
                  </IconButton>
                ))}
              </span>
            </div>
          )}
          <div className="dz-property" role="group" aria-label="Style">
            <span className="dz-property-label" aria-hidden="true">
              Style
            </span>
            <span className="dz-segments">
              {LETTERS.map(([what, label, keys, Icon]) => (
                <IconButton
                  key={what}
                  size="sm"
                  label={label}
                  shortcut={keys}
                  pressed={letters.on[what]}
                  onClick={() => set(letters.turned(what))}
                >
                  <Icon size={14} aria-hidden="true" />
                </IconButton>
              ))}
            </span>
          </div>
          <TokenField
            label="Line height"
            value={style('lineHeight')}
            tokens={spacing.lineHeight}
            lengths={{
              what: 'line height',
              least: 0.5,
              most: 5,
              share: true,
              from: shareOf(laid('lineHeight'), laid('fontSize')),
              onTry: (n) => editor.tryLook(n === null ? null : { lineHeight: String(n) }),
              onSave: (n) => set({ lineHeight: tokenAt(spacing.lineHeight, n, true)?.value ?? n }),
            }}
            inUse={look.inUse(
              'lineHeight',
              shareInUse(laid('lineHeight'), laid('fontSize'), spacing.lineHeight, ''),
            )}
            onChange={(lineHeight) => set({ lineHeight })}
          />
          <TokenField
            label="Spacing"
            value={style('letterSpacing')}
            tokens={spacing.letterSpacing}
            inUse={look.inUse(
              'letterSpacing',
              shareInUse(laid('letterSpacing'), laid('fontSize'), spacing.letterSpacing, 'em'),
            )}
            onChange={(letterSpacing) => set({ letterSpacing })}
          />
        </Section>
      )}

      <Section title="Look">
        {look.hasColour && !holdsWords && (
          <ColourField editor={editor} state={state} look={look} of="text" />
        )}
        {!look.lines && !itself('background', 'background', 'backgroundColor') && (
          <ColourField editor={editor} state={state} look={look} of="fill" none={bare} />
        )}
        {!look.drawn && <OutlineFields editor={editor} state={state} look={look} bare={bare} />}
        {plainElement && !look.lines && (
          <LengthField editor={editor} state={state} look={look} of="padding" label="Padding" />
        )}
        {!look.lines && !itself('radius', 'borderRadius') && (
          <TokenField
            label="Corners"
            value={style('borderRadius')}
            tokens={corners}
            inUse={look.inUse('borderRadius', lengthInUse([laid('borderRadius')], corners))}
            onChange={(borderRadius) => set({ borderRadius })}
          />
        )}
        {!look.lines && (
          <TokenField
            label="Shadow"
            value={style('boxShadow')}
            tokens={tokensOf(kit, 'shadow')}
            inUse={look.inUse('boxShadow', shadowInUse(laid('boxShadow'), tokensOf(kit, 'shadow')))}
            onChange={(boxShadow) => set({ boxShadow })}
          />
        )}
        <div className="dz-property">
          <span className="dz-property-label" aria-hidden="true">
            Opacity
          </span>
          <NumberField
            unit="%"
            name="Opacity"
            least={0}
            step={5}
            value={number('opacity') === null ? null : Math.round(number('opacity')! * 100)}
            shows={
              look.differs('opacity')
                ? 'Mixed'
                : String(Math.round(Number(laid('opacity') ?? 1) * 100))
            }
            onChange={(v) =>
              set({ opacity: v === null || v >= 100 ? null : Math.round(v) / 100 }, 'opacity')
            }
          />
        </div>
      </Section>
    </>
  );
}

/** A weight as its number, whichever way it is written. */
const weightOf = (value: Shared, weights: Token[]): Shared => {
  const token = weights.find((t) => t.value === plain(value));
  return token ? { value: token.shows } : value;
};

/** Where text stands, however the browser says it. */
const ALIGNED: Record<string, string> = {
  left: 'start',
  start: 'start',
  center: 'center',
  right: 'end',
  end: 'end',
};

/** How a container places what it holds, when the browser only says that it does as usual. */
const placed = (laid: string | undefined, usual: string) =>
  !laid || laid === 'normal' ? usual : laid.replace(/^(start|end)$/, 'flex-$1');

/** Take away the anchor on the far side, where one is written: it would fight the new place. */
const unanchor = (elements: SourceElement[], side: 'right' | 'bottom'): StyleValues =>
  elements.some((e) => e.style[side]) ? { [side]: null } : {};

/** The types of prop that a field can write. */
const TYPED = new Set(['string', 'number', 'boolean', 'content', 'icon']);

/** A prop of an element as the panel shows it. */
interface Setting {
  name: string;
  schema: PropSchema;
  value: Written | null;
  /** Whether it matters to the code more than to the look. */
  code: boolean;
  /** The list or the date that it is, when the file has it. */
  data?: Data;
  /** Whether a plain value is written elsewhere in the file, such as in a list. */
  elsewhere?: boolean;
}

const DATES: Record<string, string> = {
  value: 'Date',
  defaultValue: 'Date',
  defaultMonth: 'Month',
};
const today = () => ({ $date: new Date().toLocaleDateString('sv') });
/** A date that can be picked here, also when there is none yet. */
const takesDate = ({ schema, value, data }: Setting) =>
  data === undefined ? schema.of === 'Date' && !value : isDay(data);

/** Whether a list or a date stands somewhere else in the file, and only its name here. */
const writtenElsewhere = (value: Written | null | undefined) =>
  !!value && 'code' in value && !/^\s*(new Date\b|[[{])/.test(value.code);

const valueIn = (value: Written | null) => (value && 'value' in value ? value.value : null);

/** Only plain values can be typed here. A list or a function is changed in the code. */
const isCode = ({ schema, value }: Pick<Setting, 'schema' | 'value'>) => {
  const now = valueIn(value);
  return (
    (value && 'code' in value) ||
    (now !== null && typeof now === 'object') ||
    !(TYPED.has(schema.type ?? 'string') || typeof now === 'string')
  );
};
/** Something that is not set and cannot be set here has nothing to show. */
const canShow = (f: Setting) =>
  f.schema.type !== 'function' && (!!f.schema.options || !!f.value || !isCode(f));

const LABELS: Record<string, string> = {
  align: 'Align',
  alt: 'Description',
  asChild: 'Draw as what it holds',
  as: 'HTML tag',
  background: 'Fill',
  block: 'Full width',
  defaultValue: 'Value',
  defaultChecked: 'On',
  defaultOpen: 'Open',
  defaultPressed: 'Pressed',
  href: 'Goes to',
  justify: 'Spread',
  numeric: 'Numbers',
  tabular: 'Even digits',
  paddingX: 'Side padding',
  paddingY: 'Top and bottom',
  radius: 'Corners',
  src: 'File',
  strokeWidth: 'Thickness',
};

/** What a control starts with, and the setting that holds it there instead, whatever a person does. */
const HELD: Record<string, string> = {
  defaultValue: 'value',
  defaultChecked: 'checked',
  defaultOpen: 'open',
  defaultPressed: 'pressed',
};
const startOf = (name: string) => `default${name.charAt(0).toUpperCase()}${name.slice(1)}`;
const FIXED: Record<string, string> = {
  value: 'Fixed value',
  checked: 'Always on',
  open: 'Always open',
  pressed: 'Always pressed',
};

const CURRENCIES: Record<string, string> = {
  eur: 'Euros',
  gbp: 'Pounds',
  jpy: 'Yen',
  usd: 'US dollars',
};

/** One of a prop's options in words: `lg` is "Large". */
const optionName = (option: string | number) =>
  // A number is one already: `1.5` is not "1 5".
  Number.isFinite(Number(option))
    ? String(option)
    : (CURRENCIES[String(option).toLowerCase()] ?? words(spaced(String(option)).toLowerCase()));

function PropField({
  name,
  label,
  schema,
  value,
  elsewhere,
  onChange,
}: Setting & { label: string; onChange: (value: string | number | boolean | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const back = useContext(KeysBack);
  const worked = useSums();
  const done = useRef(false);
  if (schema.options) {
    const { options } = schema;
    // Tags are names of their own.
    const nameOf = name === 'as' ? String : optionName;
    return (
      <SelectField
        label={label}
        value={value}
        required={elsewhere}
        unset={
          schema.default === undefined ? 'Automatic' : nameOf(schema.default as string | number)
        }
        options={options
          .filter(
            (o) =>
              elsewhere || o !== schema.default || (value && 'value' in value && value.value === o),
          )
          .map((o) => ({ value: String(o), label: nameOf(o) }))}
        onChange={(v) => onChange(options.find((o) => String(o) === v) ?? null)}
      />
    );
  }
  const now = valueIn(value);
  if (schema.type === 'boolean')
    return (
      <label className="dz-property">
        <span className="dz-property-label">{label}</span>
        <span className="dc-check">
          {' '}
          <input
            type="checkbox"
            checked={(now ?? schema.default ?? false) === true}
            onChange={(e) =>
              onChange(
                e.currentTarget.checked === (schema.default ?? false)
                  ? null
                  : e.currentTarget.checked,
              )
            }
          />
        </span>
      </label>
    );
  if (schema.type === 'number' && IN_PIXELS.test(name) && typeof (now ?? 0) === 'number')
    return (
      <div className="dz-property">
        <span className="dz-property-label" aria-hidden="true">
          {label}
        </span>
        <NumberField
          name={label}
          unit="px"
          least={0}
          value={(now as number | undefined) ?? null}
          shows={schema.default === undefined ? undefined : String(schema.default)}
          onChange={onChange}
        />
      </div>
    );
  const save = (typed: string) => {
    setDraft(null);
    if (typed === String(now ?? '')) return;
    if (schema.type === 'number') {
      if (!typed.trim()) return onChange(null);
      const n = worked(typed);
      if (n !== null) onChange(n);
    } else onChange(typed || null);
  };
  return (
    <label className="dz-property">
      <span className="dz-property-label">{label}</span>
      <input
        className="dz-text"
        type="text"
        data-setting={name}
        data-settled={draft === null ? '' : undefined}
        value={draft ?? String(now ?? '')}
        placeholder={String(schema.default ?? '')}
        onChange={(e) => {
          const typed = e.currentTarget.value;
          setDraft(typed === String(now ?? '') ? null : typed);
        }}
        onFocus={() => (done.current = false)}
        onBlur={(e) => draft !== null && !done.current && save(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || !['Enter', 'Escape'].includes(e.key)) return;
          if (e.key === 'Enter') save(e.currentTarget.value);
          else {
            if (draft !== null) e.stopPropagation();
            setDraft(null);
          }
          done.current = true;
          back();
        }}
      />
    </label>
  );
}
