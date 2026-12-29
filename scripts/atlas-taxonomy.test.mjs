import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(read('src/components/atlas/taxonomy.ts'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { classify, extraTopics } = await import('data:text/javascript,' + encodeURIComponent(outputText));
const entry = (name, tags = [], overrides = {}) => ({
  name,
  tags,
  publisher: '',
  description: '',
  topic: '综合目录',
  ...overrides,
});

test('ordinary portal labels lead to useful Chinese and English filters', () => {
  for (const [name, tags, topic, keyword] of [
    ['National Laws', ['Administration'], '法律政治', '法律'],
    ['Draft Legislation', ['Administration'], '法律政治', '立法草案'],
    ['Procurement', ['Administration'], '财政采购', '招投标'],
    ['Election Results', ['Administration'], '法律政治', '选举'],
    ['National Statistics', ['Statistics'], '官方统计', '国家统计'],
    ['Statistique nationale', [], '官方统计', 'statistics'],
    ['Open Data Tirana', ['Local Government'], '地方政务', '市政'],
    ['Ayuntamiento de Saucedilla - Open Data', [], '地方政务', 'local government'],
    ['Ministério da Educação', [], '科技教育', '教育'],
    ['Registre des entreprises', [], '贸易企业', '企业注册'],
    ['Estadísticas de turismo', [], '消费旅游', '旅游'],
    ['雇用統計', [], '就业收入', 'employment'],
    ['월별 주택 가격', [], '房产建设', '房价'],
  ]) {
    const result = classify(entry(name, tags));
    assert.equal(result.topics[0], topic, name);
    assert.ok(result.keywords.includes(keyword), name);
  }
});

test('preserves curated primary topics while allowing industry and Chinese filters', () => {
  const sources = ['local', 'topics'].flatMap((x) => JSON.parse(read('src/components/atlas/' + x + '.json')));
  const find = (name) => classify(sources.find((s) => s.name === name));
  for (const source of sources) {
    const { topics, keywords } = classify(source);
    if (source.topic !== '综合目录') assert.equal(topics[0], source.topic, source.name);
    assert.equal(new Set(topics).size, topics.length);
    assert.equal(new Set(keywords).size, keywords.length);
  }
  assert.equal(find('世界银行开放数据').topics[0], '综合目录');
  assert.ok(find('70 城房价与月度数据发布').topics.includes('房产建设'));
  assert.ok(find('国际劳工统计').topics.includes('就业收入'));
  assert.ok(find('美国联邦支出与合同').topics.includes('财政采购'));
  assert.ok(find('工业和信息化运行统计').topics.includes('工业制造'));
  assert.ok(find('淘宝生意参谋').topics.includes('消费旅游'));
  assert.ok(find('国家数据').topics.includes('官方统计'));
  assert.ok(find('北京公共数据开放平台').topics.includes('地方政务'));
  assert.ok(find('中国气象数据网').keywords.includes('weather'));
  const series = classify(entry('总失业人数', ['unemployment'], { topic: '人口社会' }));
  assert.deepEqual(series.topics.slice(0, 2), ['人口社会', '就业收入']);
  assert.ok(series.keywords.includes('失业率'));
});

test('real re3data DFG subjects are searchable in Chinese without treating every repository as education', () => {
  // Repository names and subjectName examples from re3data export 2026-12-27.
  for (const [name, tags, topic, keyword] of [
    ['ESO Science Archive Facility', ['Astrophysics and Astronomy', 'Natural Sciences', 'Physics'], '自然科学', '天文'],
    ['Datenbank Gesprochenes Deutsch', ['Humanities', 'Linguistics'], '人文历史', '语言学'],
    ['Catena', ['Construction Engineering and Architecture', 'Engineering Sciences'], '房产建设', '建筑工程'],
    [
      'MatDat.com',
      ['Engineering Sciences', 'Materials Science', 'Mechanical and Industrial Engineering'],
      '工业制造',
      '工业工程',
    ],
    ['CEDA Archive', ['Atmospheric Science', 'Geosciences', 'Natural Sciences'], '气候环境', '大气科学'],
    ['GEON', ['Artificial Intelligence and Machine Learning Methods', 'Computer Science'], '互联网与AI', '机器学习'],
  ]) {
    const result = classify(entry(name, tags));
    assert.ok(result.topics.includes(topic), name);
    assert.ok(result.keywords.includes(keyword), name);
  }
});

test('does not label by publisher country, weak terms, accidental substrings or broad metadata', () => {
  for (const subject of [
    entry('Open data', ['Administration'], { publisher: 'France' }),
    entry('Main airport dataset', [], { publisher: 'University' }),
    entry('Statistics and Econometrics', ['Statistics']),
    entry('Historic data series', ['Others']),
    entry('Science archive', ['Humanities and Social Sciences']),
    entry('Download API', ['Data', 'Science', 'Open Data Inception']),
    entry('Data portal', [], { publisher: 'Arctic Research University' }),
  ]) {
    const result = classify(subject);
    assert.ok(!result.topics.includes('官方统计'));
    assert.ok(!result.topics.includes('人文历史'));
    assert.ok(!result.topics.includes('互联网与AI'));
    if (!subject.name.includes('airport')) assert.deepEqual(result.topics, ['综合目录']);
  }
  const source = Object.freeze(entry('Housing and population census', Object.freeze(['Local Government'])));
  const result = classify(source);
  assert.ok(
    result.topics.includes('房产建设') && result.topics.includes('人口社会') && result.topics.includes('地方政务'),
  );
  assert.deepEqual(classify(source), result);
  assert.equal(extraTopics.length, new Set(extraTopics).size);
});
