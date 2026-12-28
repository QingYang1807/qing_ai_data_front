import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(read('src/components/atlas/catalog.ts'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { assemble, search, initial, topics, parseSeries, csv, suggestEnglish } = await import(
  'data:text/javascript,' + encodeURIComponent(outputText)
);
const snapshot = JSON.parse(read('public/atlas/index.json'));
const curated = ['topics', 'local'].flatMap((name) => JSON.parse(read('src/components/atlas/' + name + '.json')));
const entries = assemble(curated, snapshot);
const find = (q, filters = {}, ids) => search(entries, snapshot.places, { ...initial, q, ...filters }, ids);
test('atlas has unique https links, real coverage, recognized topics and no silent loss of curated sources', () => {
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
  assert.equal(new Set(entries.map((e) => e.url)).size, entries.length);
  assert.equal(curated.length, find('', { kind: '精选来源' }).items.length);
  assert.ok(curated.length >= 150 && snapshot.indicators.length >= 1400 && snapshot.portals.length >= 3500);
  assert.equal(find('', { kind: '统计指标' }).items.length, snapshot.indicators.length);
  for (const row of entries) {
    assert.ok(row.name && row.publisher && topics.includes(row.topic), row.id);
    for (const href of [row.url, row.api].filter(Boolean)) {
      const url = new URL(href);
      assert.ok(url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.'), row.id);
    }
    assert.ok(
      ['亚洲', '欧洲', '北美洲', '南美洲', '非洲', '大洋洲', '全球'].includes(row.scope) || snapshot.places[row.scope],
      row.scope,
    );
  }
});
test('common Chinese and English data tasks land on the right geography and indicator', () => {
  for (const [term, area, id] of [
    ['2022年中国GDP', 'CN', 'NY.GDP.MKTP.CD'],
    ['中国人口', 'CN', 'SP.POP.TOTL'],
    ['美国失业率', 'US', 'SL.UEM.TOTL.ZS'],
    ['日本 人均GDP', 'JP', 'NY.GDP.PCAP.CD'],
    ['Brazil GDP', 'BR', 'NY.GDP.MKTP.CD'],
    ['印度尼西亚GDP', 'ID', 'NY.GDP.MKTP.CD'],
    ['中国进出口', 'CN', 'cn-customs'],
    ['世界银行', '', 'world-bank'],
    ['黄金价格', '', 'wb-markets'],
  ]) {
    const r = find(term);
    assert.deepEqual([r.area, r.items[0]?.id], [area, id], term);
  }
  assert.equal(find('中国 GDP 2022').year, '2022');
  assert.ok(find('北京市房价').items.some((e) => e.id === 'cn-house-prices'));
  assert.ok(find('纽约').items.some((e) => e.name.includes('New York')));
  assert.equal(find('美国失业率').items[0].topic, '人口社会');
  assert.ok(find('碳排放').items.some((e) => e.id === 'co2'));
  assert.equal(find('xqyyz123455').items.length, 0);
});
test('facets, geography and bookmark filter do not leak unrelated results', () => {
  const africa = find('', { area: '非洲' });
  assert.ok(
    africa.items.length > 100 &&
      africa.items.every((e) => e.scope === '非洲' || snapshot.places[e.scope]?.region === '非洲'),
  );
  const list = find('', { format: 'API', kind: '精选来源', access: '开放', topic: '气候环境' });
  assert.ok(
    list.items.length &&
      list.items.every((e) => e.access === '开放' && e.formats.includes('API') && e.topic === '气候环境'),
  );
  assert.deepEqual(
    find('', {}, new Set(['world-bank'])).items.map((e) => e.id),
    ['world-bank'],
  );
  assert.equal(find('', {}, new Set()).items.length, 0);
});
test('series keeps zero and missing distinct, rejects mismatched, repeated, invalid or partial observations', () => {
  const row = { countryiso3code: 'CHN', indicator: { id: 'SP.POP.TOTL' }, date: '2022', value: 0 };
  const run = (r, total = r.length) => parseSeries([{ total, pages: 1 }, r], 'SP.POP.TOTL', 'CHN');
  assert.deepEqual(run([row, { ...row, date: '2023', value: null }]), [
    { date: '2023', value: null },
    { date: '2022', value: 0 },
  ]);
  for (const diff of [{ countryiso3code: 'USA' }, { date: 'invalid' }, { indicator: { id: 'OTHER' } }, { value: '0' }])
    assert.throws(() => run([{ ...row, ...diff }]));
  assert.throws(() => run([row, row]));
  assert.throws(() => run([row], 2));
  assert.throws(() => parseSeries([{ message: 'error' }], 'SP.POP.TOTL', 'CHN'));
});
test('CSV quotes cells, retains negative numeric values, neutralizes spreadsheet formulas', () => {
  assert.equal(csv([['=1+1', 'x"y', 'a,b', null, -1]]), '\uFEFF"\'=1+1","x""y","a,b","","-1"');
});

test('English suggestions preserve dates, use named places and do not drop unknown subjects', () => {
  assert.equal(suggestEnglish('2022年中国GDP', snapshot.places), 'China gdp 2022');
  assert.equal(suggestEnglish('气候变化', snapshot.places), 'climate change');
  assert.equal(suggestEnglish('冷门字串与关键词', snapshot.places), '');
});
