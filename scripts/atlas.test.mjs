import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const compile = (path) =>
  ts.transpileModule(read('src/components/atlas/' + path + '.ts'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
const moduleUrl = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const source = compile('catalog').replace('./taxonomy', moduleUrl(compile('taxonomy')));
const { assemble, search, initial, topics, healthLabels, parseSeries, csv, suggestEnglish } = await import(
  moduleUrl(source)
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
    assert.equal(row.topic, row.topics[0]);
    assert.ok(
      row.topics.every((t) => topics.includes(t)),
      row.id,
    );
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
      list.items.every((e) => e.access === '开放' && e.formats.includes('API') && e.topics.includes('气候环境')),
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

test('portal metadata, health filters and ranking are independent from permissions', () => {
  const portals = ['odi-a', 'gov-b', 're3-c', 'odi-d', 'gov-e', 'odi-f', 'gov-g'].map((id, i) => [
    id,
    '全球',
    '综合目录',
    'Procurement ' + i,
    'Public sector',
    'https://catalog.example/' + i,
    i === 2 ? '科研仓储' : '政府部门',
    i === 2 ? '机构所在地 法国, Economics' : 'Administration',
  ]);
  const health = Object.fromEntries(
    ['missing', 'data', 'file', 'page', 'suspect', 'blocked'].map((state, i) => [
      portals[i][0],
      { state, code: 0, at: '2026-12-28' },
    ]),
  );
  health['odi-a'].alt = ['New site', 'https://next.example/', 'Same publisher'];
  const data = assemble(curated.slice(0, 1), {
    ...snapshot,
    indicators: snapshot.indicators.slice(0, 1),
    portals,
    health: { ...health, [curated[0].id]: health['odi-a'] },
  });
  const query = (filters = {}) => search(data, {}, { ...initial, q: '招投标', ...filters });
  const ids = (filters) => query(filters).items.map((e) => e.id);
  assert.deepEqual(ids({ health: '有数据线索' }), ['gov-b', 're3-c']);
  assert.deepEqual(ids({ health: '网页可达' }), ['odi-d']);
  assert.deepEqual(ids({ health: '连续失效' }), ['odi-a']);
  assert.deepEqual(ids({ health: '有备用入口' }), ['odi-a']);
  assert.deepEqual(ids({ health: '待复核' }).sort(), ['gov-e', 'odi-f']);
  assert.deepEqual(ids({ health: '未检测' }), ['gov-g']);
  assert.deepEqual(ids({ origin: 'Dateno', health: '有数据线索' }), ['gov-b']);
  assert.deepEqual(ids({ origin: 'Open Data Inception' }).sort(), ['odi-a', 'odi-d', 'odi-f']);
  assert.deepEqual(ids({ origin: 're3data', topic: '经济金融' }), ['re3-c']);
  assert.ok(query({ origin: 're3data' }).items[0].description.includes('机构所在地'));
  assert.equal(healthLabels.suspect, '单次未找到');
  assert.equal(query().byTopic.get('财政采购'), 7);
  assert.equal(query().byTopic.get('经济金融'), 1);
  assert.equal(query().byTopic.get(''), 7);
  assert.equal(query().byKind.get('全部'), 7);
  assert.deepEqual(ids({}).slice(0, 3), ['gov-b', 're3-c', 'odi-d']);
  assert.equal(ids({}).at(-1), 'odi-a');
  assert.ok(data.slice(2).every((row) => row.access === '待核实'));
  assert.deepEqual(
    data.slice(0, 2).map((row) => row.origin),
    ['精选来源', '世界银行'],
  );
  assert.ok(data.slice(0, 2).every((row) => row.health === undefined));
});
