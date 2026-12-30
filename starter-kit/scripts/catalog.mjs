// @ts-check
/**
 * Reads the components' types and comments into the catalog that Claude, the properties panel and the
 * kit checker use. Only what the kit itself documents is listed, plus the few Radix props a design
 * sets by hand; every component also takes the HTML attributes of its element.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** Props that come from Radix and belong in a design, with a note where the type says too little. */
const PRIMITIVE_PROPS = {
  value: 'What is picked or typed. With it, keep the state yourself.',
  defaultValue: 'What is picked or typed at first.',
  checked: 'Whether it is on. With it, keep the state yourself.',
  defaultChecked: 'Whether it is on at first.',
  open: 'Whether it is open. With it, keep the state yourself.',
  defaultOpen: 'Whether it starts open, as when designing that state.',
  pressed: 'Whether it is pressed. With it, keep the state yourself.',
  defaultPressed: 'Whether it is pressed at first.',
  onValueChange: undefined,
  onCheckedChange: undefined,
  onOpenChange: undefined,
  onPressedChange: undefined,
  onSelect: undefined,
  disabled: 'Turns it off.',
  required: undefined,
  placeholder: 'Shown until there is a value.',
  type: undefined,
  collapsible: 'Lets the open section close again.',
  orientation: undefined,
  side: 'Which side of the trigger it opens on.',
  align: 'How it lines up with the trigger.',
  sideOffset: 'Pixels between it and the trigger.',
  asChild: 'Gives its behaviour to the single child instead of adding an element.',
  min: undefined,
  max: undefined,
  step: undefined,
  rows: undefined,
  mode: 'How many days can be picked.',
  selected: 'The picked day: one date, a list in mode "multiple", or { from, to } in mode "range".',
  numberOfMonths: undefined,
  defaultMonth: undefined,
  heading: 'The title above the group.',
  href: undefined,
  src: undefined,
};

/** HTML attributes worth listing, by component. @type {Record<string, string[]>} */
const HTML_PROPS = {
  Button: ['disabled', 'type'],
  IconButton: ['disabled', 'type'],
  Image: ['src'],
  Input: ['type', 'placeholder', 'defaultValue', 'value', 'disabled', 'required'],
  Textarea: ['placeholder', 'defaultValue', 'value', 'disabled', 'required', 'rows'],
  Combobox: ['disabled'],
  DatePicker: ['disabled'],
  Checkbox: ['disabled'],
  Switch: ['disabled'],
  Toggle: ['disabled'],
  ToggleGroupItem: ['disabled'],
  TabsTrigger: ['disabled'],
  SelectTrigger: ['disabled'],
};

/** Parts whose own element draws nothing: an id set on them lands on no element. */
const NO_ELEMENT = new Set([
  'AlertDialog',
  'ContextMenu',
  'Dialog',
  'DropdownMenu',
  'HoverCard',
  'Popover',
  'Select',
  'Sheet',
]);

const GROUPS = {
  layout: 'Layout',
  typography: 'Text',
  icon: 'Icons',
  button: 'Actions',
  form: 'Forms',
  select: 'Forms',
  calendar: 'Forms',
  display: 'Content',
  table: 'Content',
  chart: 'Charts',
  navigation: 'Navigation',
  overlay: 'Over the page',
  disclosure: 'Sections that open',
  wireframe: 'Wireframes',
};

/** Families whose parts do not start with the family's name, or start with another's. */
const FAMILY = {
  InputGroup: 'InputGroup',
  InputGroupAddon: 'InputGroup',
  ButtonGroup: 'ButtonGroup',
  ToggleGroup: 'ToggleGroup',
  ToggleGroupItem: 'ToggleGroup',
  AvatarGroup: 'Avatar',
  ItemGroup: 'Item',
  Step: 'Stepper',
  Toaster: 'Toast',
  NavigationMenu: 'NavigationMenu',
  AlertDialog: 'AlertDialog',
  ...Object.fromEntries(
    ['Trigger', 'Content', 'Title', 'Description', 'Action', 'Cancel'].map((p) => [
      `AlertDialog${p}`,
      'AlertDialog',
    ]),
  ),
  IconButton: 'IconButton',
  CodeInput: 'CodeInput',
  TextLines: 'TextLines',
  DescriptionItem: 'DescriptionList',
  DescriptionTerm: 'DescriptionList',
  DescriptionValue: 'DescriptionList',
};

/**
 * What is put on an artboard when a person inserts each component, as code, from `inserts.tsx`.
 * @param {string} root
 */
function insertsOf(root) {
  const file = path.join(root, 'scripts/inserts.tsx');
  const text = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2023, true, ts.ScriptKind.TSX);
  /** @type {Record<string, { code: string, says?: string, width?: number | string, over?: true } | false>} */
  const out = {};
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'inserts')
      return ts.forEachChild(node, visit);
    const all = /** @type {ts.ObjectLiteralExpression} */ (node.initializer);
    for (const one of all.properties) {
      if (!ts.isPropertyAssignment(one)) continue;
      // It is not offered.
      if (one.initializer.kind === ts.SyntaxKind.FalseKeyword) out[one.name.getText()] = false;
      if (!ts.isObjectLiteralExpression(one.initializer)) continue;
      /** @type {Record<string, ts.Expression>} */
      const said = {};
      for (const p of one.initializer.properties)
        if (ts.isPropertyAssignment(p)) said[p.name.getText()] = p.initializer;
      let { code } = said;
      while (code && ts.isParenthesizedExpression(code)) code = code.expression;
      if (!code) throw new Error(`inserts.tsx has no code for ${one.name.getText()}.`);
      // Without the space that every line but the first has before it.
      const { character } = source.getLineAndCharacterOfPosition(code.getStart());
      const written = code.getText().replaceAll(`\n${' '.repeat(character)}`, '\n');
      const { says, width, over } = said;
      out[one.name.getText()] = {
        code: written,
        ...(says && ts.isStringLiteral(says) ? { says: says.text } : {}),
        ...(width
          ? { width: ts.isStringLiteral(width) ? width.text : Number(width.getText()) }
          : {}),
        ...(over ? { over: true } : {}),
      };
    }
  };
  visit(source);
  return out;
}

/** @param {string} root */
export function catalog(root) {
  const inserts = insertsOf(root);
  const entry = path.join(root, 'kit/components/index.ts');
  const program = ts.createProgram([entry], {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const symbol = source && checker.getSymbolAtLocation(source);
  if (!source || !symbol) throw new Error('kit/components/index.ts could not be read.');
  const own = path.join(root, 'kit/components') + path.sep;

  const all = checker.getExportsOfModule(symbol).flatMap((exported) => {
    const target =
      exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    const declaration = target.valueDeclaration;
    if (!declaration || !/^[A-Z]/.test(exported.name)) return [];
    const signature = checker.getTypeOfSymbolAtLocation(target, declaration).getCallSignatures()[0];
    if (!signature) return [];
    return [{ name: exported.name, target, declaration, signature }];
  });
  const names = all.map((c) => c.name);

  /** @type {Record<string, string[]>} */
  const examples = {};
  const folder = path.join(root, 'kit/examples');
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith('.tsx'))
    .sort()) {
    const text = readFileSync(path.join(folder, file), 'utf8');
    examples[`examples/${file}`] = [...text.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1] ?? '');
  }

  const components = all.map(({ name, target, declaration, signature }) => {
    const parameter = signature.getParameters()[0];
    const props = parameter ? checker.getTypeOfSymbolAtLocation(parameter, declaration) : undefined;
    const family = familyOf(name, names);
    /** @type {Record<string, unknown>} */
    const listed = {};
    for (const [prop, always] of props ? propsOf(props, checker) : []) {
      const described = describe(name, prop, checker, declaration, own);
      if (!described) continue;
      if (!always) delete described.required;
      listed[prop.name] = described;
    }
    const description = ts.displayPartsToString(target.getDocumentationComment(checker));
    if (!description) throw new Error(`${name} has no description. Add a comment above it.`);
    const example = exampleOf(name, family, examples);
    if (!example) throw new Error(`${name} is in no example. Use it in one under kit/examples.`);
    const file = path.basename(declaration.getSourceFile().fileName, '.tsx');
    return {
      name,
      group: GROUPS[/** @type {keyof typeof GROUPS} */ (file)],
      ...(family === name ? {} : { partOf: family }),
      ...(NO_ELEMENT.has(name) ? { element: false } : {}),
      description,
      props: listed,
      example,
      ...(name in inserts ? { insert: inserts[name] } : {}),
    };
  });

  const icons = readdirSync(path.join(root, 'kit/icons'))
    .filter((f) => f.endsWith('.svg'))
    .map((f) => f.slice(0, -4))
    .sort();
  return {
    version: 1,
    import: '@kit',
    note: 'Written by scripts/build.mjs from the components. Every component with an element also takes className, style, ref and the HTML attributes of its element.',
    components,
    functions: { toast: 'Shows a toast: toast("Saved"), toast.success(...), toast.error(...).' },
    icons,
  };
}

/**
 * Every prop, and whether each form of the component has it. A type such as Accordion's is a union of
 * "single" and "multiple", and the compiler lists only what the two share.
 * @param {ts.Type} props @param {ts.TypeChecker} checker @returns {[ts.Symbol, boolean][]}
 */
function propsOf(props, checker) {
  const shared = checker.getPropertiesOfType(props);
  const names = new Set(shared.map((p) => p.name));
  /** @type {[ts.Symbol, boolean][]} */
  const found = shared.map((p) => [p, true]);
  for (const form of props.isUnion() ? props.types : []) {
    for (const prop of checker.getPropertiesOfType(form)) {
      if (names.has(prop.name)) continue;
      names.add(prop.name);
      found.push([prop, false]);
    }
  }
  return found;
}

/** @param {string} name @param {string[]} names */
function familyOf(name, names) {
  const set = FAMILY[/** @type {keyof typeof FAMILY} */ (name)];
  if (set) return set;
  const parents = names.filter(
    (n) => n !== name && name.startsWith(n) && /[A-Z]/.test(name[n.length] ?? ''),
  );
  return parents.sort((a, b) => a.length - b.length)[0] ?? name;
}

/** The example named after the component or its family, else the first that uses it.
 * @param {string} name @param {string} family @param {Record<string, string[]>} examples */
function exampleOf(name, family, examples) {
  const using = Object.keys(examples).filter((file) => examples[file]?.includes(name));
  const kebab = (/** @type {string} */ s) => s.replace(/(?<!^)([A-Z])/g, '-$1').toLowerCase();
  const named = [name, family].map((n) => `examples/${kebab(n)}.tsx`);
  return named.find((file) => using.includes(file)) ?? using[0];
}

/** @param {string} component @param {ts.Symbol} prop @param {ts.TypeChecker} checker @param {ts.Node} at @param {string} own */
function describe(component, prop, checker, at, own) {
  const home = prop.declarations?.[0]?.getSourceFile().fileName ?? '';
  const mine = path.resolve(home).startsWith(own);
  if (['className', 'style', 'ref', 'key', 'children'].includes(prop.name)) return undefined;
  // Sections side by side are not styled.
  if (component === 'Accordion' && prop.name === 'orientation') return undefined;
  // Which days can be picked is said with props of its own, which are days and not rules.
  if (component === 'Calendar' && ['disabled', 'min', 'max', 'required'].includes(prop.name))
    return undefined;
  if (!mine && !Object.hasOwn(PRIMITIVE_PROPS, prop.name)) return undefined;
  // HTML attributes are left out, except the few a design sets on these elements.
  if (/@types[\\/]react/.test(home) && !HTML_PROPS[component]?.includes(prop.name))
    return undefined;
  // Radix offers asChild on every part; it matters where the part is a button of your own.
  if (!mine && prop.name === 'asChild' && !/(Trigger|Close|Cancel|Action)$/.test(component)) {
    return undefined;
  }
  const tags = Object.fromEntries(
    prop.getJsDocTags(checker).map((t) => [t.name, ts.displayPartsToString(t.text).trim()]),
  );
  const type = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(prop, at));
  const text = mine
    ? ts.displayPartsToString(prop.getDocumentationComment(checker)).trim()
    : PRIMITIVE_PROPS[/** @type {keyof typeof PRIMITIVE_PROPS} */ (prop.name)];
  const optional = (prop.flags & ts.SymbolFlags.Optional) !== 0;
  return {
    ...typeOf(prop, type, checker),
    ...(optional ? {} : { required: true }),
    ...(mine && tags.default ? { default: JSON.parse(tags.default) } : {}),
    ...(tags.token ? { token: tags.token } : {}),
    ...(text ? { description: text } : {}),
  };
}

/** @param {ts.Symbol} prop @param {ts.Type} type @param {ts.TypeChecker} checker */
function typeOf(prop, type, checker) {
  const name = prop.name;
  const members = type.isUnion() ? type.types : [type];
  const flags = (/** @type {ts.TypeFlags} */ f) => members.every((t) => (t.flags & f) !== 0);
  if (/^on[A-Z]/.test(name)) return { type: 'function' };
  if (flags(ts.TypeFlags.BooleanLike)) return { type: 'boolean' };
  if (name === 'icon' || (name === 'name' && members.length > 50)) return { type: 'icon' };
  if (members.every((t) => t.isStringLiteral() || t.isNumberLiteral())) {
    const options = members.map((t) => /** @type {ts.LiteralType} */ (t).value);
    // The compiler orders a union its own way; the panel should show the order it was written in.
    const alias = type.aliasSymbol?.declarations?.[0] ?? prop.declarations?.[0];
    const written = alias?.getText() ?? '';
    const place = (/** @type {unknown} */ o) =>
      written.indexOf(typeof o === 'number' ? String(o) : `'${o}'`);
    return {
      type: 'enum',
      options: options.sort((a, b) =>
        typeof a === 'number' && typeof b === 'number' ? a - b : place(a) - place(b),
      ),
    };
  }
  if (flags(ts.TypeFlags.StringLike)) return { type: 'string' };
  if (flags(ts.TypeFlags.NumberLike)) return { type: 'number' };
  const text = checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation);
  if (/^CheckedState$/.test(text)) return { type: 'enum', options: [true, false, 'indeterminate'] };
  if (text === 'string | number | readonly string[]' || text === 'HTMLInputTypeAttribute')
    return { type: 'string' };
  if (/ReactNode|ReactElement/.test(text) || members.length > 8) return { type: 'content' };
  if (checker.isArrayType(type)) return { type: 'list', of: text };
  return { type: 'any', of: text };
}
