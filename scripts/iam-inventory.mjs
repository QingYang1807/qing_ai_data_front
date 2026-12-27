// Read the actual workspace components. The installation manifest carries no grants.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const workspace = 'src/components/workspace/';
const read = (f) => fs.readFileSync(path.resolve(root, f), 'utf8');
function inspect(file, cb) {
  const tree = ts.createSourceFile(
    file,
    read(file),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  function walk(node) {
    cb(node, tree);
    ts.forEachChild(node, walk);
  }
  walk(tree);
}
function files(dir) {
  return fs.readdirSync(path.resolve(root, dir), { withFileTypes: true }).flatMap((item) => {
    const name = dir + '/' + item.name;
    return item.isDirectory() ? files(name) : name.endsWith('.tsx') ? [name] : [];
  });
}
function strings(file, field) {
  const found = [];
  inspect(file, (node, tree) => {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(tree) === field &&
      ts.isArrayLiteralExpression(node.initializer)
    ) {
      for (const v of node.initializer.elements) if (ts.isStringLiteral(v)) found.push(v.text);
    }
  });
  return found;
}
const views = strings(workspace + 'navigation.ts', 'items');
const sidebar = strings('app/dashboard/page.tsx', 'views');
const key = (view) => 'page.' + view.replaceAll('-', '_') + '.view';
const tools = [];
inspect(workspace + 'tool-library.tsx', (node, tree) => {
  if (!ts.isObjectLiteralExpression(node)) return;
  const row = {};
  for (const prop of node.properties)
    if (ts.isPropertyAssignment(prop) && ts.isStringLiteral(prop.initializer))
      row[prop.name.getText(tree)] = prop.initializer.text;
  if (!row.view || !row.action) return;
  if (!views.includes(row.view)) throw Error('unregistered view ' + row.view);
  if (row.href && row.href !== '/subtitles') throw Error('unregistered tool link ' + row.href);
  tools.push({
    id: row.recipe ?? row.href ?? row.view,
    view: row.view,
    capability: row.recipe ? 'operator.' + row.recipe + '.execute' : row.href ? 'page.subtitles.view' : key(row.view),
  });
});
if (
  !views.length ||
  !tools.length ||
  new Set(views).size !== views.length ||
  new Set(tools.map((t) => t.id)).size !== tools.length
)
  throw Error('empty or duplicate UI registration');
for (const item of sidebar) if (!views.includes(item)) throw Error('missing page registration ' + item);
const controls = [];
for (const file of [...files('app'), ...files('src/components/workspace')].sort()) {
  inspect(file, (node, tree) => {
    if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
    const element = node.tagName.getText(tree);
    const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
    const action = attrs.find((a) => a.name.getText(tree) === 'data-qy-action');
    if (!action && !['Link', 'button', 'input', 'select', 'a', 'summary', 'textarea'].includes(element)) return;
    const value = action?.initializer;
    controls.push({
      file,
      line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      element,
      action: !value ? null : ts.isStringLiteral(value) ? value.text : 'dynamic',
    });
  });
}
const manifest = { version: 1, pages: views.map((view) => ({ view, capability: key(view) })), tools };
const output = process.argv[2];
if (output) {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(manifest, null, 2) + '\n');
}
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(controls, null, 2) + '\n');
console.log(
  JSON.stringify({
    pages: views.length,
    tools: tools.length,
    controls: controls.length,
    additional: views.filter((x) => !sidebar.includes(x)),
  }),
);
