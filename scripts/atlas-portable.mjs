// Build the same React view and index as a self-contained, double-clickable preview.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';

const read = (path) => readFileSync(path, 'utf8');
const build = (cmd, args, input) => execFileSync(cmd, args, { input, encoding: 'utf8', maxBuffer: 48 * 1024 * 1024 });
const app = build(
  'npm',
  [
    'exec',
    '--yes',
    '--package=esbuild@0.28.2',
    '--',
    'esbuild',
    '--bundle',
    '--minify',
    '--loader=tsx',
    '--jsx=automatic',
    '--charset=utf8',
    '--define:process.env.NODE_ENV="production"',
    '--define:process.env.NEXT_PUBLIC_ATLAS_PREVIEW="1"',
  ],
  `import {createRoot} from 'react-dom/client';
   import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
   import Atlas from './src/components/atlas/atlas';
   import snapshot from './public/atlas/index.json';
   createRoot(document.getElementById('app')).render(<QueryClientProvider client={new QueryClient()}><Atlas snapshot={snapshot}/></QueryClientProvider>);`,
);
const base = build(
  'node_modules/.bin/tailwindcss',
  ['-i', '-', '--minify', '--content', 'src/components/atlas/*.tsx'],
  '@tailwind base; @tailwind utilities;',
);
const shared = read('src/components/workspace/workspace.css').split('.ops-top-actions')[0];
const map = Buffer.from(read('public/atlas/world.svg')).toString('base64');
const css = read('src/components/atlas/atlas.css').replace('/atlas/world.svg', 'data:image/svg+xml;base64,' + map);
const sources = [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@tanstack/react-query',
  '@tanstack/query-core',
  'tailwindcss',
];
const notices = sources.map((lib) => lib + '\n' + read('node_modules/' + lib + '/LICENSE')).join('\n\n');
const html = `<!DOCTYPE html><html lang="zh-CN" class="ops-document"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>全球数据源地图 · 清扬 DataOps</title>
<style>${base}\n${shared}\n${css}</style></head><body><div id="app"></div>
<script>${app.replace(/<\/script/gi, '<\\/script')}</script>
<script type="text/plain" id="licenses">${notices.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
writeFileSync(process.argv[2] || '../全球数据源地图.html', html);
