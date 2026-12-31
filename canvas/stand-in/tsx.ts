// A stand-in for the engine's TSX compiler, for working on the page and testing it before the engine
// has one: the same shapes, on the TypeScript parser. Development only; nothing here ships.
import ts from 'typescript';
import libraries from '../libs/libraries.json' with { type: 'json' };
import type { Compiled, EditResult, Op, SourceElement, Written } from '../src/studio.ts';

interface Found {
  id: string;
  /** The element, or the self-closing one. */
  node: ts.JsxElement | ts.JsxSelfClosingElement;
  parent: Found | null;
  repeated: boolean;
}

const parse = (source: string) =>
  ts.createSourceFile('artboard.tsx', source, ts.ScriptTarget.ES2023, true, ts.ScriptKind.TSX);

const opening = (n: Found['node']) => (ts.isJsxElement(n) ? n.openingElement : n);

/** Every element in source order. Its id is the one written on it, or else its place. */
function find(file: ts.SourceFile): Found[] {
  const out: Found[] = [];
  const counts = new Map<Found | null, number>();
  const visit = (n: ts.Node, parent: Found | null, repeated: boolean) => {
    let here = parent;
    let again = repeated;
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const at = counts.get(parent) ?? 0;
      counts.set(parent, at + 1);
      const written = attribute(n, 'data-dc-id');
      const pinned = written && propOf(written);
      const place = parent ? `${parent.id}.${at}` : `n${at}`;
      here = {
        id: pinned && 'value' in pinned ? String(pinned.value) : place,
        node: n,
        parent,
        repeated,
      };
      out.push(here);
    } else if (parent && (ts.isArrowFunction(n) || ts.isFunctionExpression(n))) again = true;
    ts.forEachChild(n, (c) => visit(c, here, again));
  };
  visit(file, null, false);
  return out;
}

/** Whether an element is straight inside its parent, not in code that may or may not draw it. */
const direct = (f: Found) => !!f.parent && f.node.parent === f.parent.node;

/** The plain words an element holds, or null when it holds anything else. */
function wordsOf(n: Found['node']): string | null {
  if (!ts.isJsxElement(n)) return null;
  const [only, ...rest] = n.children.filter((c) => !ts.isJsxText(c) || c.text.trim());
  if (!only || rest.length > 0) return null;
  if (ts.isJsxText(only)) return only.text.replace(/\s+/g, ' ').trim();
  if (ts.isJsxExpression(only) && only.expression && ts.isStringLiteralLike(only.expression))
    return only.expression.text;
  return null;
}

function attribute(n: Found['node'], name: string): ts.JsxAttribute | undefined {
  return opening(n).attributes.properties.find(
    (a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === name,
  );
}

function valueOf(e: ts.Expression): Written {
  if (ts.isStringLiteralLike(e)) return { value: e.text };
  if (ts.isNumericLiteral(e)) return { value: Number(e.text) };
  if (ts.isPrefixUnaryExpression(e) && ts.isNumericLiteral(e.operand))
    return { value: -Number(e.operand.text) };
  if (e.kind === ts.SyntaxKind.TrueKeyword) return { value: true };
  if (e.kind === ts.SyntaxKind.FalseKeyword) return { value: false };
  return { code: e.getText() };
}

function propOf(a: ts.JsxAttribute): Written {
  const v = a.initializer;
  if (!v) return { value: true };
  if (ts.isStringLiteral(v)) return { value: v.text };
  return ts.isJsxExpression(v) && v.expression ? valueOf(v.expression) : { code: v.getText() };
}

const bare = (name: ts.PropertyName | undefined) => (name?.getText() ?? '').replace(/['"]/g, '');

/** The object an element's style is written as, or null when it is anything else. */
function styleOf(n: Found['node']): ts.ObjectLiteralExpression | null {
  const v = attribute(n, 'style')?.initializer;
  const e = v && ts.isJsxExpression(v) ? v.expression : undefined;
  return e && ts.isObjectLiteralExpression(e) ? e : null;
}

/** A value written out as plain data, or undefined when code works it out. */
function dataOf(e: ts.Expression): unknown {
  if (ts.isObjectLiteralExpression(e))
    return Object.fromEntries(
      e.properties.flatMap((p) =>
        ts.isPropertyAssignment(p) ? [[bare(p.name), dataOf(p.initializer)]] : [],
      ),
    );
  if (ts.isArrayLiteralExpression(e)) return e.elements.map(dataOf);
  const value = valueOf(e);
  return 'value' in value ? value.value : undefined;
}

/** The entries of `export const tweaks = { … }`. */
function tweaksOf(file: ts.SourceFile): Compiled['tweaks'] {
  const all = file.statements
    .filter(ts.isVariableStatement)
    .filter((s) => s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
    .flatMap((s) => [...s.declarationList.declarations]);
  const said = all.find((d) => d.name.getText() === 'tweaks')?.initializer;
  const entries = said && dataOf(said);
  return Object.entries(entries ?? {}).map(([name, value]) => ({ name, value: value as unknown }));
}

/** What the engine answers: the names of the libraries, whose code the page then asks for. */
type Answer = Omit<Compiled, 'libraries'> & { libraries: string[] };

export function compile(source: string): Answer {
  const file = parse(source);
  const found = find(file);
  const elements: SourceElement[] = found.map((f) => ({
    id: f.id,
    ...(f.parent ? { parent: f.parent.id } : {}),
    name: opening(f.node).tagName.getText(),
    text: wordsOf(f.node) !== null,
    texts: ts.isJsxElement(f.node)
      ? f.node.children.flatMap((c) => {
          if (ts.isJsxText(c)) return c.text.replace(/\s+/g, ' ').trim() || [];
          const said = ts.isJsxExpression(c) && c.expression;
          return said && ts.isStringLiteralLike(said) ? said.text : [];
        })
      : [],
    repeated: f.repeated,
    direct: direct(f),
    props: Object.fromEntries(
      opening(f.node).attributes.properties.flatMap((a) =>
        ts.isJsxAttribute(a) && !['style', 'data-dc-id', 'key'].includes(a.name.getText())
          ? [[a.name.getText(), propOf(a)]]
          : [],
      ),
    ),
    style: Object.fromEntries(
      (styleOf(f.node)?.properties ?? []).flatMap((p) =>
        ts.isPropertyAssignment(p) ? [[bare(p.name), valueOf(p.initializer)]] : [],
      ),
    ),
  }));
  let marked = source;
  for (const f of [...found].sort((a, b) => b.node.getStart() - a.node.getStart())) {
    if (attribute(f.node, 'data-dc-id')) continue;
    const at = opening(f.node).tagName.getEnd();
    marked = `${marked.slice(0, at)} data-dc-id="${f.id}"${marked.slice(at)}`;
  }
  const { outputText, diagnostics = [] } = ts.transpileModule(marked, {
    fileName: 'artboard.tsx',
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2023,
    },
  });
  const errors = diagnostics.map((d) => {
    const at = d.file?.getLineAndCharacterOfPosition(d.start ?? 0) ?? { line: 0, character: 0 };
    return {
      message: ts.flattenDiagnosticMessageText(d.messageText, ' '),
      line: at.line + 1,
      column: at.character + 1,
    };
  });
  const imported = file.statements
    .filter(ts.isImportDeclaration)
    .map((s) => (s.moduleSpecifier as ts.StringLiteral).text);
  return {
    code: errors.length > 0 ? '' : outputText,
    elements,
    tweaks: tweaksOf(file),
    errors,
    libraries: imported.filter((name) => Object.hasOwn(libraries, name)),
  };
}

class Refused extends Error {}

const quoted = (text: string) =>
  `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
const written = (v: string | number) => (typeof v === 'number' ? String(v) : quoted(v));
const asText = (text: string) =>
  /[{}<>&\n]/.test(text) || text !== text.trim() || !text ? `{${quoted(text)}}` : text;
const styleText = (style: Record<string, string | number | null>) =>
  Object.entries(style)
    .filter(([, v]) => v !== null)
    .map(([k, v]) => `${k}: ${written(v!)}`)
    .join(', ');

/** What can be inserted: the code of each component of the kit, by name. */
export type Offered = Record<string, { insert?: { code: string } }>;

/** The names that a statement of a component gives, such as `open` and `setOpen`. */
const declaredIn = (s: ts.Statement): string[] =>
  ts.isVariableStatement(s)
    ? s.declarationList.declarations.flatMap((d) => d.name.getText().match(/[\w$]+/g) ?? [])
    : [];

export function edit(source: string, ops: Op[], kit: Offered = {}): EditResult {
  // Each touched element is followed by where it starts, through every change.
  const marks = new Map<string, number>();
  let text = source;

  const splice = (from: number, to: number, put: string) => {
    text = text.slice(0, from) + put + text.slice(to);
    const by = put.length - (to - from);
    for (const [k, at] of marks) if (at >= to && at > from) marks.set(k, at + by);
  };
  const all = () => find(parse(text));
  const get = (id: string): Found => {
    const at = marks.get(id);
    const list = all();
    const f = at === undefined ? undefined : list.find((x) => x.node.getStart() === at);
    if (!f) throw new Refused('That element is not in the artboard any more.');
    return f;
  };
  /** Follow every element of the source as it was, so later changes can name any of them. */
  for (const f of all()) marks.set(f.id, f.node.getStart());

  const lineOf = (n: ts.Node): [number, number] => {
    let from = n.getStart();
    let to = n.getEnd();
    while (from > 0 && ' \t'.includes(text[from - 1]!)) from--;
    if (text[from - 1] !== '\n' || !(text[to] === '\n' || to === text.length))
      return [n.getStart(), n.getEnd()];
    to = Math.min(text.length, to + 1);
    return [from, to];
  };
  const childrenOf = (f: Found) =>
    all().filter((x) => x.parent?.node.getStart() === f.node.getStart() && direct(x));
  const settled = (f: Found) => {
    if (!direct(f)) throw new Refused('Code decides where this element goes, so it stays there.');
    return f;
  };
  const setStyle = (id: string, style: Record<string, string | number | null>) => {
    const { node } = get(id);
    const a = attribute(node, 'style');
    if (!a) {
      const put = styleText(style);
      const at = opening(node).tagName.getEnd();
      if (put) splice(at, at, ` style={{ ${put} }}`);
      return;
    }
    const e = styleOf(node);
    if (!e || e.properties.some(ts.isSpreadAssignment))
      throw new Refused('This element takes its style from code, so it has to be changed there.');
    const kept = e.properties.filter((p) => !(p.name && bare(p.name) in style));
    const parts = e.properties.flatMap((p) => {
      if (kept.includes(p)) return [p.getText()];
      const name = bare(p.name);
      const v = style[name];
      return v === null || v === undefined ? [] : [`${name}: ${written(v)}`];
    });
    const had = new Set(e.properties.map((p) => bare(p.name)));
    for (const [k, v] of Object.entries(style))
      if (v !== null && !had.has(k)) parts.push(`${k}: ${written(v)}`);
    if (parts.length === 0) splice(a.getFullStart(), a.getEnd(), '');
    else splice(e.getStart(), e.getEnd(), `{ ${parts.join(', ')} }`);
  };
  /** One that holds nothing yet gets an end of its own, so that something can go into it. */
  const openUp = (id: string) => {
    const { node } = get(id);
    if (!ts.isJsxSelfClosingElement(node)) return;
    const end = node.getEnd();
    splice(end - 2, end, `>\n</${node.tagName.getText()}>`);
  };
  const place = (parent: Found, index: number): { at: number; indent: string } => {
    if (!ts.isJsxElement(parent.node)) throw new Refused('That element cannot hold others.');
    const kids = childrenOf(parent);
    const indentOf = (pos: number) => /[ \t]*$/.exec(text.slice(0, pos))![0];
    const next = kids[index];
    if (next) {
      const [from] = lineOf(next.node);
      return { at: from, indent: indentOf(next.node.getStart()) };
    }
    const last = kids.at(-1);
    if (last) return { at: lineOf(last.node)[1], indent: indentOf(last.node.getStart()) };
    const close = parent.node.closingElement.getStart();
    return { at: close, indent: '' };
  };

  /** The element that shows a file. The file is imported first, once, under a name of its own. */
  const importOf = (src: string) => {
    const from = `'../${src}'`;
    const known = new RegExp(`^import (\\w+) from ${from.replace(/[.]/g, '\\.')};$`, 'm').exec(
      source,
    );
    let n = added.size + 1;
    while (new RegExp(`\\bpicture${n}\\b`).test(text)) n++;
    const name = known?.[1] ?? added.get(src) ?? `picture${n}`;
    if (!known) added.set(src, name);
    return name;
  };
  const pictureOf = (src: string, style: Record<string, string | number | null>) => {
    const name = importOf(src);
    return `<img src={${name}} alt="" style={{ ${styleText(style)} }} />`;
  };
  const added = new Map<string, string>();
  /** What a component is inserted as. It and the components in it are imported at the end. */
  const componentOf = (name: string) => {
    const code = kit[name]?.insert?.code ?? `<${name} />`;
    for (const m of code.matchAll(/<([A-Z]\w*)/g)) needs.add(m[1]!);
    return code;
  };
  const needs = new Set<string>();

  /** The code of a copied element, with other ids than are here and its imports noted. */
  let copied = '';
  const pasted = (op: Extract<Op, { op: 'paste' }>): string => {
    copied = op.source ?? copied;
    let held = copied;
    const styled = edit(held, [{ op: 'setStyle', id: op.id, style: op.style }]);
    if (styled.ok) held = styled.source;
    const file = parse(held);
    const of = find(file).find((f) => f.id === (styled.ok ? styled.ids[op.id] : op.id));
    if (!of) throw new Refused('What was copied could not be read. Copy it again.');
    const names = new Set<string>();
    const visit = (n: ts.Node) => {
      if (ts.isIdentifier(n)) names.add(n.text);
      ts.forEachChild(n, visit);
    };
    visit(of.node);
    const around: string[] = [];
    for (let up = of.node.parent; up; up = up.parent) {
      if (ts.isArrowFunction(up) || ts.isFunctionDeclaration(up))
        around.push(...up.parameters.map((p) => p.name.getText()));
      if (ts.isBlock(up)) for (const s of up.statements) around.push(...declaredIn(s));
    }
    if (around.some((name) => names.has(name)))
      throw new Refused(
        'What you copied is part of a list, or shows something that its artboard works out, so it cannot be pasted here by itself. Copy more of what is around it, or ask the AI to copy it over.',
      );
    for (const s of file.statements)
      if (ts.isVariableStatement(s) && !text.includes(s.getText()))
        if (s.declarationList.declarations.some((d) => names.has(d.name.getText()))) {
          visit(s);
          brought.add(s.getText());
        }
    const here = parse(text).statements.filter(ts.isImportDeclaration);
    for (const s of file.statements.filter(ts.isImportDeclaration)) {
      const named = s.importClause?.namedBindings;
      const locals = [
        ...(s.importClause?.name ? [s.importClause.name.text] : []),
        ...(named && ts.isNamedImports(named) ? named.elements.map((e) => e.name.text) : []),
      ].filter((n) => names.has(n) && !here.some((i) => i.getText().includes(n)));
      for (const n of locals)
        brought.add(
          `import ${s.importClause?.name?.text === n ? n : `{ ${n} }`} from ${s.moduleSpecifier.getText()};`,
        );
    }
    return of.node
      .getText()
      .replace(/ data-dc-id="([^"]+)"/g, (all, id: string) =>
        text.includes(all) ? '' : ` data-dc-id="${id}"`,
      );
  };
  const brought = new Set<string>();

  const created: (string | null)[] = [];
  try {
    for (const [n, op] of ops.entries()) {
      const made = `+${n}`;
      created.push(
        ['duplicate', 'group', 'insert', 'insertPicture', 'insertComponent', 'paste'].includes(
          op.op,
        )
          ? made
          : null,
      );
      if (
        op.op === 'copyItems' ||
        op.op === 'removeItems' ||
        op.op === 'insertLike' ||
        op.op === 'copyField'
      )
        throw new Refused('The stand-in does not change lists.');
      if (op.op === 'setData') throw new Refused('The stand-in does not change data.');
      if (op.op === 'setWords') throw new Refused('The stand-in does not style some of the words.');
      if (op.op === 'setText') {
        const { node } = get(op.id);
        const texts = ts.isJsxElement(node)
          ? node.children.filter((c) =>
              ts.isJsxText(c)
                ? c.text.trim()
                : ts.isJsxExpression(c) && c.expression && ts.isStringLiteralLike(c.expression),
            )
          : [];
        if ((op.run === undefined && wordsOf(node) === null) || !ts.isJsxElement(node))
          throw new Refused('These words come from code, so they have to be changed there.');
        const only =
          op.run === undefined
            ? node.children.find((c) => !ts.isJsxText(c) || c.text.trim())!
            : texts[op.run]!;
        const raw = only.getFullText();
        const lead = /^\s*/.exec(raw)![0];
        const tail = /\s*$/.exec(raw)![0];
        const from = only.getFullStart();
        splice(from + lead.length, from + raw.length - tail.length, asText(op.text));
      } else if (op.op === 'setStyle') setStyle(op.id, op.style);
      else if (op.op === 'setProp') {
        const { node } = get(op.id);
        const a = attribute(node, op.name);
        const v = op.value;
        const put =
          v === null
            ? ''
            : v === true
              ? ` ${op.name}`
              : typeof v === 'string' && !/["\\\n]/.test(v)
                ? ` ${op.name}="${v}"`
                : ` ${op.name}={${typeof v === 'string' ? quoted(v) : String(v)}}`;
        const at = opening(node).tagName.getEnd();
        if (a) splice(a.getFullStart(), a.getEnd(), put);
        else splice(at, at, put);
      } else if (op.op === 'replacePicture') {
        const value = attribute(get(op.id).node, 'src')?.initializer;
        if (!value) throw new Refused('This has no picture to replace.');
        splice(value.getStart(), value.getEnd(), `{${importOf(op.src)}}`);
      } else if (op.op === 'pin') {
        const { node } = get(op.id);
        const at = opening(node).tagName.getEnd();
        const n = [...`${text} ${op.id}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
        const id = op.name ?? `${opening(node).tagName.getText().toLowerCase()}-${n.toString(36)}`;
        if (!attribute(node, 'data-dc-id')) splice(at, at, ` data-dc-id="${id}"`);
      } else if (op.op === 'remove') {
        const [from, to] = lineOf(settled(get(op.id)).node);
        marks.delete(op.id);
        splice(from, to, '');
      } else if (op.op === 'move') {
        const f = settled(get(op.id));
        const parent = op.parent ?? f.parent!.id;
        const [from, to] = lineOf(f.node);
        const offset = f.node.getStart() - from;
        const taken = text.slice(from, to);
        const inside = [...marks].filter(([, at]) => at >= from && at < to);
        for (const [k] of inside) marks.delete(k);
        splice(from, to, '');
        openUp(parent);
        const { at } = place(get(parent), op.index);
        splice(at, at, taken);
        for (const [k, was] of inside) marks.set(k, at + was - from);
        marks.set(op.id, at + offset);
      } else if (op.op === 'duplicate') {
        const f = settled(get(op.id));
        const [from, to] = lineOf(f.node);
        const offset = f.node.getStart() - from;
        splice(to, to, text.slice(from, to));
        marks.set(made, to + offset);
        if (op.style) setStyle(made, op.style);
      } else if (op.op === 'group') {
        const list = op.ids
          .map((id) => settled(get(id)))
          .sort((a, b) => a.node.getStart() - b.node.getStart());
        const parent = list[0]!.parent;
        if (list.some((f) => f.parent?.id !== parent?.id))
          throw new Refused('Only elements that sit side by side can be grouped.');
        const starts = list.map((f) => f.node.getStart());
        const indent = /[ \t]*$/.exec(text.slice(0, starts[0]))![0];
        // Which element each of the ids given stands for now.
        const now = new Map(op.ids.map((id) => [id, get(id).id]));
        const get0 = (id: string) => now.get(id);
        const pieces = list.map((f) => f.node.getText());
        const first = starts[0]!;
        const put = [
          `<div${styleText(op.style) ? ` style={{ ${styleText(op.style)} }}` : ''}>`,
          ...pieces.map((p) => `${indent}  ${p.replace(/\n/g, '\n  ')}`),
          `${indent}</div>`,
        ].join('\n');
        for (const f of [...list].reverse()) {
          const [from, to] =
            f.node.getStart() === first ? [first, f.node.getEnd()] : lineOf(f.node);
          splice(from, to, '');
        }
        for (const id of op.ids) marks.delete(id);
        splice(first, first, put);
        marks.set(made, first);
        // The members keep their order inside it.
        const inside = childrenOf(get(made));
        list.forEach((f, i) => {
          const id = op.ids.find((x) => get0(x) === f.id)!;
          marks.set(id, inside[i]!.node.getStart());
        });
      } else if (op.op === 'ungroup') {
        const f = get(op.id);
        if (!ts.isJsxElement(f.node)) throw new Refused('There is nothing in this to take apart.');
        const [from, to] = lineOf(settled(f).node);
        const start = f.node.openingElement.getEnd();
        const end = f.node.closingElement.getStart();
        const body = text.slice(start, end);
        const trimmed = body.replace(/^\s*\n/, '').replace(/[ \t]*$/, '');
        const names = [...marks].filter(([, at]) => at >= start && at < end);
        for (const [id] of names) marks.delete(id);
        marks.delete(op.id);
        splice(from, to, trimmed);
        const lead = body.indexOf(trimmed);
        for (const [id, at] of names) marks.set(id, from + at - start - lead);
      } else if (op.op === 'import') {
        throw new Refused('Only the engine does this.');
      } else {
        openUp(op.parent);
        const { at, indent } = place(get(op.parent), op.index);
        const jsx =
          op.op === 'insert'
            ? op.jsx
            : op.op === 'paste'
              ? pasted(op)
              : op.op === 'insertPicture'
                ? pictureOf(op.src, op.style)
                : componentOf(op.name).replace(/\n/g, `\n${indent}`);
        splice(at, at, `${indent}${jsx}\n`);
        marks.set(made, at + indent.length);
        if (op.op === 'insertComponent') {
          for (const [name, value] of Object.entries(op.props ?? {})) {
            const at = attribute(get(made).node, name)?.initializer;
            if (at) splice(at.getStart(), at.getEnd(), JSON.stringify(value));
          }
          setStyle(made, op.style);
        }
      }
    }
    // Last, so nothing before it moved.
    const has = /^import \{([^}]*)\} from '@kit';$/m.exec(text);
    const known = has?.[1]!.split(',').map((name) => name.trim()) ?? [];
    const missing = [...needs].filter((name) => !known.includes(name));
    if (missing.length > 0) {
      const names = [...known.filter(Boolean), ...missing].join(', ');
      const from = has?.index ?? 0;
      splice(
        from,
        from + (has?.[0].length ?? 0),
        `import { ${names} } from '@kit';${has ? '' : '\n'}`,
      );
    }
    for (const line of brought) splice(0, 0, `${line}\n`);
    for (const [src, name] of added) splice(0, 0, `import ${name} from '../${src}';\n`);
    const { errors } = compile(text);
    if (errors.length > 0) throw new Refused('This change would break the artboard’s code.');
    const after = new Map(all().map((f) => [f.node.getStart(), f.id]));
    const ids = Object.fromEntries(
      [...marks].flatMap(([k, at]) => (after.has(at) && k[0] !== '+' ? [[k, after.get(at)!]] : [])),
    );
    const now = created.map((k) => (k === null ? null : (after.get(marks.get(k)!) ?? null)));
    return { ok: true, source: text, ids, created: now };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, message: e.message };
    throw e;
  }
}
