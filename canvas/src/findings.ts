// What the check says, in the words of the panels. The studio writes for whoever changes the code: it names
// variables and gives the line. A person picks values by their names.
import type { Finding } from './studio';
import { lengthOf } from './inUse';
import { colourWords, words } from './tokens';

/** What each group of the kit's values is to a person. */
const GROUPS: Record<string, string> = {
  color: 'color',
  control: 'height',
  font: 'font',
  leading: 'line height',
  radius: 'corner size',
  shadow: 'shadow',
  size: 'text size',
  space: 'spacing',
  tracking: 'letter spacing',
  weight: 'text weight',
};

/** `var(--weight-semibold)` as "Semibold", which is what the menus call it. */
const named = (message: string): string =>
  message
    .replace(/`calc\(-1 \* (var\(--[\w-]+\))\)`/g, '`$1`')
    .replace(/`var\(--([a-z]+)-([\w-]+)\)`/g, (_, group: string, name: string) =>
      group === 'color' ? colourWords(name) : words(name),
    )
    .replace(/`--([a-z]+)-([\w-]+)`/g, (_, group: string, name: string) =>
      group === 'color' ? colourWords(name) : words(name),
    );

/** The studio writes for code, with straight quotes, and people read curly ones. */
export const curly = (words: string): string =>
  words.replace(/(\w)'(\w)/g, '$1’$2').replace(/"([^"`]+)"/g, '“$1”');

/** What a link that has lost its start began on, as the check calls it. */
export const startOf = ({ message }: Finding): string | undefined =>
  message.match(/^This flow starts on the element `([^`]+)`, which is not/)?.[1];

/** A finding as a person reads it. */
export const inWords = (finding: Finding): string => curly(plainly(finding));

/** A step that the kit only numbers, such as `var(--space-1)`, which people know by its size. */
const NUMBERED = '`(?:calc\\(-1 \\* )?var\\(--[a-z]+-[\\d.-]+\\)\\)?`';

/** A value that is not on one of the kit's scales, with sizes as the panels give them. */
function offScale(message: string): string {
  const said = message.match(/^`([^`]*)` is not on the kit's (\S+) scale\. (.*)$/s);
  if (!said) return named(message);
  const [, value = '', group = '', hint = ''] = said;
  const what = `The ${GROUPS[group] ?? group} ${lengthOf(value) || value}`;
  if (new RegExp(`^Use ${NUMBERED}, which is the same\\.$`).test(hint))
    return `${what} is typed in. The kit has the same one to choose.`;
  const close = hint
    .replace(new RegExp(`^(The closest is )${NUMBERED}, `), '$1')
    .replace(new RegExp(`^Use ${NUMBERED}(?:,| or ).*$`, 's'), 'Choose one of those.')
    .replace(/(-?[\d.]+(?:px|rem))\.$/, (all, size: string) => `${lengthOf(size) || size}.`);
  return `${what} is not one of the kit’s. ${named(close)}`;
}

function plainly({ rule, message, missing }: Finding): string {
  if (rule === 'missing-state')
    return message.replace(
      / Add each as .*$/,
      ` You can add ${missing?.length === 1 ? 'it' : 'them'} in the properties.`,
    );
  if (rule === 'off-scale') return offScale(message);
  if (startOf({ rule, message } as Finding))
    return 'A link starts on something that is not here any more.';
  const said = named(message);
  if (rule === 'raw-color')
    return said
      .replace(
        /^`([^`]*)` is written out, not a color of the kit\./,
        'The color $1 is not one of the kit’s.',
      )
      .replace("Use one of the kit's. The", 'The');
  if (rule === 'unknown-token')
    return said.replace(
      /^The kit has no (.*?), so this has no effect\./,
      'The kit has nothing called $1, so this has no effect.',
    );
  if (rule === 'tap-target')
    return said.replace(
      /Give it `(\w+)="(\w+)"`\./,
      (_, name: string, value: string) =>
        `Set its ${name} to ${words(value).toLowerCase()} in the properties.`,
    );
  return said;
}

/** What a mark beside the name stands for. What a design still lacks is only in the list. */
export const marksOf = (list: Finding[]): Finding[] =>
  list.filter((f) => f.rule !== 'missing-state');
