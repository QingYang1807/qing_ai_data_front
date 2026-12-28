import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const file = new URL('../src/components/atlas/remote.ts', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { providers, searchRemote } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
);

const fixtures = [
  [
    '欧盟开放数据',
    'data.europa.eu',
    'q',
    (rows) => ({ result: { results: rows } }),
    {
      id: 'a-1~~2',
      title: { en: 'City' },
      description: { en: 'Daily' },
      publisher: { name: 'City lab' },
      issued: '2024-01-01',
    },
    'https://data.europa.eu/data/datasets/a-1~~2?locale=en',
  ],
  [
    'OpenAlex',
    'api.openalex.org',
    'search',
    (rows) => ({ results: rows }),
    { id: 'https://openalex.org/W3472', title: 'Temperature', publication_year: 2024 },
    'https://openalex.org/works/W3472',
  ],
  [
    'Hugging Face',
    'huggingface.co',
    'search',
    (rows) => rows,
    { id: 'open/Climate', description: '<b>Daily</b>\n temperatures', createdAt: '2024-01-01' },
    'https://huggingface.co/datasets/open/Climate',
  ],
  [
    'NASA Earthdata',
    'cmr.earthdata.nasa.gov',
    'keyword',
    (rows) => ({ feed: { entry: rows } }),
    { id: 'C382-LARC_CLOUD', title: 'Satellite data', summary: 'Coverage', data_center: 'NASA' },
    'https://cmr.earthdata.nasa.gov/search/concepts/C382-LARC_CLOUD.html',
  ],
];
const run = (name, q = 'climate') => searchRemote(name, q, new AbortController().signal);

test('explicit public requests send the query as a single parameter and return canonical record links', async (t) => {
  assert.deepEqual(
    providers,
    fixtures.map(([name]) => name),
  );
  for (const [name, host, key, wrap, row, link] of fixtures) {
    const search = '气候 & weather?track=7#';
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      Response.json(
        wrap([
          null,
          { ...row, id: '../admin' },
          { ...row, id: 'https://openalex.org.evil/W12' },
          { ...row, id: 'x/%2e%2e' },
          { ...row, id: '//external.com' },
          row,
          row,
        ]),
      ),
    );
    const hits = await run(name, '  ' + search + '  ');
    const [request, options] = fetch.mock.calls[0].arguments;
    const url = new URL(request);
    assert.equal(url.origin, 'https://' + host);
    assert.equal(url.searchParams.get(key), search);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(
      hits.map((x) => x.url),
      [link],
    );
    assert.ok(hits[0].publisher && hits[0].title);
    assert.doesNotMatch(hits[0].detail, /<b>|\n/);
    if (name !== 'NASA Earthdata') assert.equal(hits[0].year, '2024');
    fetch.mock.mockImplementation(async () => Response.json(wrap([])));
    assert.deepEqual(await run(name), []);
    fetch.mock.mockImplementation(async () => Response.json(wrap([{ ...row, id: '../admin' }])));
    await assert.rejects(run(name), /格式/);
    fetch.mock.restore();
  }
});

test('invalid requests and cancelled searches do not contact upstreams', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  assert.deepEqual(await run(providers[0], '   '), []);
  await assert.rejects(run('constructor'), /目录/);
  await assert.rejects(run(providers[0], 'a'.repeat(500)), /过长/);
  await assert.rejects(searchRemote(providers[0], 'climate', AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(fetch.mock.callCount(), 0);
});

test('catalog changes, upstream outages and rate limits remain distinct from zero matches', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ failure: true }));
  for (const provider of providers) await assert.rejects(run(provider), /格式/);
  fetch.mock.mockImplementation(async () => new Response('<html>not json</html>'));
  await assert.rejects(run(providers[0]), /格式/);
  fetch.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(run(providers[0]), /频繁/);
  fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  await assert.rejects(run(providers[0]), /503/);
  fetch.mock.mockImplementation(async () => {
    throw new TypeError('network');
  });
  await assert.rejects(run(providers[0]), /连接/);
});

test('caps results and cancels in-flight requests', async (t) => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ id: 'test/sets' + i }));
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(rows));
  assert.equal((await run('Hugging Face')).length, 12);
  fetch.mock.mockImplementation(
    (_, { signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      }),
  );
  const controller = new AbortController();
  const pending = searchRemote('OpenAlex', 'climate', controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const slow = searchRemote('OpenAlex', 'climate', new AbortController().signal);
  t.mock.timers.tick(20000);
  await assert.rejects(slow, /超时/);
});
