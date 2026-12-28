import { classify, extraTopics } from './taxonomy';

export const regions = ['亚洲', '欧洲', '北美洲', '南美洲', '非洲', '大洋洲'];
export const topics = [
  '综合目录',
  '经济金融',
  '贸易企业',
  '人口社会',
  '医疗健康',
  '地理空间',
  '气候环境',
  '能源资源',
  '农业食品',
  '交通物流',
  '科技教育',
  '互联网与AI',
  '文化体育',
  ...extraTopics,
];
export const kinds = ['全部', '精选来源', '开放门户', '统计指标'] as const;
export type Kind = (typeof kinds)[number];
export type Place = { name: string; en: string; region: string; iso: string };
export type Health = { state: string; at: string; code: number; alt?: [string, string, string] };
export const healthLabels: Record<string, string> = {
  data: '发现数据入口',
  file: '文件或接口响应',
  page: '网页可达',
  review: '内容待核验',
  redirect: '跳转待核验',
  auth: '需要登录',
  blocked: '访问受限',
  rate: '限流',
  missing: '链接不存在',
  suspect: '单次未找到',
  soft404: '疑似错误页',
  parked: '疑似停放域名',
  server: '服务异常',
  timeout: '请求超时',
  dns: '域名解析异常',
  tls: '证书或连接异常',
  network: '网络异常',
  other: '其他响应',
  unsafe: '地址不符合安全要求',
  error: '检查程序异常',
};
export type Index = {
  health?: Record<string, Health>;
  updated?: string;
  backup?: boolean;
  asOf: string;
  modified: string;
  places: Record<string, Place>;
  portals: [string, string, string, string, string, string, string, string][];
  indicators: [string, string, string, string][];
};
export type Source = {
  id: string;
  topic: string;
  name: string;
  publisher: string;
  url: string;
  scope: string;
  description: string;
  guide: string;
  tags: string[];
  access: string;
  formats: string[];
  api?: string;
};
export type Entry = Source & {
  kind: Exclude<Kind, '全部'>;
  titleKey: string;
  text: string;
  topics: string[];
  origin: string;
  health?: Health;
};
export type Filter = {
  area: string;
  topic: string;
  format: string;
  access: string;
  q: string;
  kind: Kind;
  health: string;
  origin: string;
};
export const initial: Filter = {
  area: '',
  topic: '',
  format: '',
  access: '',
  q: '',
  kind: '全部',
  health: '',
  origin: '',
};
export const emptyIndex: Index = { asOf: '', modified: '', places: {}, portals: [], indicators: [] };
export const world = { name: '全球', iso: 'WLD', en: 'World', region: '' };
export const label = (places: Index['places'], code: string) => places[code]?.name || code;
export const displayCount = (n: number) => n.toLocaleString('en-US');
const normalize = (x: string) => x.normalize('NFKC').toLowerCase().trim();
const priority = [
  'NY.GDP.MKTP.CD',
  'SP.POP.TOTL',
  'NY.GDP.PCAP.CD',
  'NY.GDP.MKTP.KD.ZG',
  'SP.POP.GROW',
  'FP.CPI.TOTL.ZG',
  'EN.GHG.CO2.MT.CE.AR5',
  'SL.UEM.TOTL.ZS',
  'IT.NET.USER.ZS',
];
const groups = [
  ['gdp', '国内生产总值', '经济总量'],
  ['人均gdp', 'gdp per capita'],
  ['人均', 'per capita'],
  ['gdp增长率', 'gdp growth', 'gdp增速'],
  ['人口', 'population'],
  ['总人口', 'population, total', '人口总数', '人口，总数'],
  ['人口增长', 'population growth', '人口增长率'],
  ['失业', '失业率', 'unemployment', 'unemployment rate'],
  ['黄金价格', '金价', '黄金', 'gold price'],
  ['原油价格', '石油价格', '油价', '原油'],
  ['纽约', 'new york'],
  ['伦敦', 'london'],
  ['多伦多', 'toronto'],
  ['洛杉矶', 'los angeles'],
  ['巴黎', 'paris'],
  ['东京', 'tokyo'],
  ['悉尼', 'sydney'],
  ['股价', '股市', '股票', '证券', 'stock price'],
  ['财报', '年报', '公司公告', '财务报表'],
  ['工商', '企业注册', '企业信息', '企业登记'],
  ['舆情', '新闻', '媒体报道', 'news'],
  ['旅游', '游客', 'tourism'],
  ['专利', 'patent'],
  ['票房', '电影', 'movie'],
  ['工资', '薪资', '薪酬', 'wage'],
  ['招聘', '职位', '求职'],
  ['消费价格', '物价', 'cpi'],
  ['出生人口', '出生率', 'birth rate'],
  ['二氧化碳排放', 'co2 emissions'],
  ['空气污染指数', '空气质量', 'air quality'],
  ['房价走势', '房价', '住宅价格'],
  ['电商', '网购', '线上消费'],
  ['进出口额', '贸易额', '进出口', '商品贸易'],
  ['卫星影像', '卫星图像', '遥感影像', '卫星', 'satellite imagery', 'satellite'],
  ['世界银行', '世行', 'world bank'],
  ['大模型', 'llm', '语言模型', '机器学习'],
  ['数据集', 'dataset'],
  ['出生率', 'birth rate'],
  ['房价', '房地产', '住宅价格', 'house price'],
  ['上市公司', '上市企业', '股票', 'listed companies'],
  ['公司', '企业', 'company', 'companies'],
  ['进出口', '海关', '国际贸易', '关税', 'trade'],
  ['国际贸易额', 'trade volume'],
  ['出口', 'exports'],
  ['进口', 'imports'],
  ['碳排放', '二氧化碳', 'carbon emissions', 'co2', 'co₂', 'carbon dioxide'],
  ['气候变化', 'climate change'],
  ['气候', 'climate'],
  ['气温', 'temperature', '温度'],
  ['降雨', '降水', 'precipitation'],
  ['天气', '气象', 'weather'],
  ['遥感', '卫星', 'satellite'],
  ['地图', '地理', 'gis', 'geospatial', 'map'],
  ['就业', 'employment'],
  ['通胀', '通货膨胀', 'cpi', 'inflation'],
  ['医疗', '卫生', '健康', 'health'],
  ['教育', 'education'],
  ['农业', 'agriculture'],
  ['能源', 'energy'],
  ['统计', 'statistics'],
  ['交通', 'transport'],
  ['人工智能', '机器学习', 'ai', 'machine learning'],
  ['语料', 'corpus', '训练数据'],
  ['学术', '论文', '文献', 'research'],
  ['社交媒体', '社媒', 'social media'],
  ['电力', 'electricity', '发电'],
  ['空气质量', '空气污染', 'pm2.5', 'air quality'],
  ['汇率', 'exchange rate'],
  ['航班', '航空', 'flight'],
].map((group) => group.map(normalize));
const phrases = [...new Set(groups.flat())].sort((a, b) => b.length - a.length);
const alias = new Map(phrases.map((term) => [term, [...new Set(groups.filter((g) => g.includes(term)).flat())]]));
const keyIndicators: Record<string, string[]> = {
  'NY.GDP.MKTP.CD': ['gdp', '国内生产总值', '经济总量'],
  'NY.GDP.MKTP.KD.ZG': ['gdp增速', 'gdp增长率', 'gdp growth'],
  'NY.GDP.PCAP.CD': ['人均gdp', 'gdp per capita'],
  'SP.POP.TOTL': ['人口', '人口总数', '总人口', 'population'],
  'SP.POP.GROW': ['人口增长率', '人口增长', 'population growth'],
  'SL.UEM.TOTL.ZS': ['失业率', '失业', 'unemployment', 'unemployment rate'],
  'FP.CPI.TOTL.ZG': ['通胀', '通货膨胀', 'cpi', 'inflation'],
  'EN.GHG.CO2.MT.CE.AR5': ['碳排放', '二氧化碳排放', 'co2 emissions'],
};
const common = [
  'world-bank',
  'cn-nbs',
  'un-data',
  'imf',
  'owid',
  'comtrade',
  'who',
  'eurostat',
  'fred',
  'faostat',
  'earthdata',
  'hf',
];
function position(id: string, ids: string[]) {
  const index = ids.indexOf(id);
  return index < 0 ? ids.length : index;
}
function portalOrigin(id: string) {
  if (id.startsWith('re3-')) return 're3data';
  if (id.startsWith('gov-')) return 'Dateno';
  return 'Open Data Inception';
}

function indexed(source: Source, kind: Entry['kind'], health?: Health): Entry {
  const origin = kind === '开放门户' ? portalOrigin(source.id) : kind === '统计指标' ? '世界银行' : '精选来源';
  const { topics, keywords } = classify(source);
  const titleKey = normalize(source.name);
  const text = normalize(
    [
      source.id,
      titleKey,
      source.publisher,
      origin,
      ...topics,
      ...keywords,
      source.description,
      ...source.tags,
      ...source.formats,
    ].join(' '),
  );
  return { ...source, topic: topics[0], topics, origin, health, kind, titleKey, text };
}

function availability(health?: Health) {
  if (!health) return '未检测';
  if (health.state === 'data' || health.state === 'file') return '有数据线索';
  if (health.state === 'page') return '网页可达';
  if (health.state === 'missing') return '连续失效';
  return '待复核';
}

function portalScore(health?: Health) {
  switch (health?.state) {
    case 'data':
    case 'file':
      return 4;
    case 'page':
      return 2;
    case 'missing':
    case 'parked':
    case 'unsafe':
      return -120;
    case 'suspect':
    case 'soft404':
      return -12;
    default:
      return health ? -2 : 0;
  }
}

const canonical = (url: string) => url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '');
export function assemble(sources: Source[], data: Index) {
  const seen = new Set<string>();
  const entries: Entry[] = [];
  function add(source: Source, kind: Entry['kind']) {
    const key = canonical(source.url);
    if (!seen.has(key)) entries.push(indexed(source, kind, kind === '开放门户' ? data.health?.[source.id] : undefined));
    seen.add(key);
  }
  for (const source of [...sources].sort((a, b) => position(a.id, common) - position(b.id, common)))
    add(source, '精选来源');
  const series = [...data.indicators].sort((a, b) => position(a[0], priority) - position(b[0], priority));
  for (const [id, topic, name, en] of series) {
    add(
      {
        id,
        topic,
        name,
        description: en,
        publisher: '世界银行 · WDI',
        scope: '全球',
        tags: ['世界发展指标', 'world bank', id, ...(keyIndicators[id] || [])],
        access: '开放',
        formats: ['CSV', 'API', 'JSON'],
        url: 'https://data.worldbank.org/indicator/' + id,
        guide: '按经济体查看年度观测值。部分地区或年份没有数据，缺失年份不计为零。',
      },
      '统计指标',
    );
  }
  for (const [id, scope, topic, name, org, url, type, subjects] of data.portals) {
    const tags = subjects.split(', ').filter(Boolean);
    const location = tags.find((t) => t.startsWith('机构所在地 '));
    const summary = [type, location, ...tags.filter((t) => t !== location).slice(0, 4)].filter(Boolean).join(' · ');
    add(
      {
        id,
        scope,
        topic,
        name,
        url,
        publisher: org || type,
        description: summary,
        tags: [type, ...tags],
        access: '待核实',
        formats: ['网页'],
        guide: id.startsWith('re3-')
          ? '在科研仓储检索主题并查看数据许可。机构所在地不代表数据覆盖范围。'
          : '进入原站查找数据集，按主题、年份或地区筛选，并核对下载条件与许可。',
      },
      '开放门户',
    );
  }
  return entries;
}

// Match the most specific place first. Only infer an area when the user has not set one explicitly.
export function parseQuery(input: string, places: Index['places']) {
  let value = normalize(input)
    .replace(/^(请帮我找|帮我找|我想查|我想找|查询|查找|搜索|下载)/, '')
    .trim();
  const year = value.match(/(?:^|[^0-9])((?:19|20)\d{2})(?:年|$|\s)/)?.[1];
  if (year) value = value.replace(new RegExp(year + '年?'), ' ').trim();
  let area = '';
  const names: [string, string][] = [
    ['英国', 'GB'],
    ['美国', 'US'],
    ['韩国', 'KR'],
    ['香港', 'HK'],
    ['澳门', 'MO'],
    ['台湾', 'TW'],
    ['usa', 'US'],
    ['uk', 'GB'],
    ['south korea', 'KR'],
    ['russia', 'RU'],
    ['india', 'IN'],
    ['indonesia', 'ID'],
    ['印尼', 'ID'],
  ];
  for (const [code, place] of Object.entries(places)) names.push([place.name, code], [normalize(place.en), code]);
  for (const region of regions) names.push([region, region]);
  for (const [name, code] of names.sort((a, b) => b[0].length - a[0].length)) {
    if (
      name &&
      (value === name ||
        value.startsWith(name + ' ') ||
        value.endsWith(' ' + name) ||
        (/[\u4e00-\u9fff]/.test(name) && (value.startsWith(name) || value.endsWith(name))))
    ) {
      value = value.replace(name, '').trim();
      area = code;
      break;
    }
  }
  value = value.replace(/^(全球|世界各国|各国|全世界|全国)/, '').trim();
  const city = value.match(
    /^(北京|上海|广州|深圳|杭州|重庆|天津|武汉|成都|南京|西安|苏州|长沙|郑州|厦门|青岛|合肥|宁波|无锡|佛山|东莞|济南|南宁|昆明|石家庄|福州|沈阳|哈尔滨|大连|南昌|贵阳|太原|兰州|乌鲁木齐|长春)(?:市)?/,
  );
  if (city && (!area || area === 'CN')) {
    area = 'CN';
    value = value.slice(city[0].length).trim() || city[1];
  }
  value = value
    .replace(/^的/, '')
    .replace(/(的数据|数据集|数据)$/, '')
    .trim();
  const terms: string[] = [];
  if (alias.has(value)) terms.push(value);
  else
    for (const word of value.split(/[\s,，。/]+/).filter(Boolean)) {
      if (!/[\u4e00-\u9fff]/.test(word) || alias.has(word)) {
        terms.push(word);
        continue;
      }
      let rest = word;
      while (rest) {
        const phrase = phrases.find((p) => rest.startsWith(p));
        if (!phrase) {
          terms.push(rest);
          break;
        }
        terms.push(phrase);
        rest = rest.slice(phrase.length).replace(/^的/, '');
      }
    }
  return { area, year, terms, city: city?.[1], keywords: value };
}
export function search(entries: Entry[], places: Index['places'], filter: Filter, saved?: Set<string>) {
  const parsed = parseQuery(filter.q, places);
  const area =
    parsed.area ||
    (Object.prototype.hasOwnProperty.call(places, filter.area) ||
    regions.includes(filter.area) ||
    filter.area === '全球'
      ? filter.area
      : '');
  const region = places[area]?.region || area;
  const hasTerms = !!parsed.terms.length;
  const terms = parsed.terms.map((term) => ({ term, words: alias.get(term) || [term] }));
  const indicatorKey = parsed.terms.join(' ');
  const matches: { entry: Entry; score: number }[] = [];
  const byKind = new Map<Kind, number>();
  const byTopic = new Map<string, number>();
  for (const entry of entries) {
    if (
      (saved && !saved.has(entry.id)) ||
      (filter.origin && entry.origin !== filter.origin) ||
      (filter.health &&
        (filter.health === '有备用入口' ? !entry.health?.alt?.length : availability(entry.health) !== filter.health)) ||
      (filter.format && !entry.formats.includes(filter.format)) ||
      (filter.access && filter.access !== entry.access)
    )
      continue;
    const isSeries = entry.kind === '统计指标';
    const direct = entry.scope === area || places[entry.scope]?.region === area;
    // Cross-country sources are leads, not guarantees of local observations.
    if (parsed.city && isSeries) continue;
    if (
      area &&
      !direct &&
      !(isSeries && places[area]?.iso) &&
      !(hasTerms && !isSeries && (entry.scope === '全球' || entry.scope === region))
    )
      continue;
    let score = (area && direct ? 28 : 0) + (entry.kind === '精选来源' ? 15 : 0);
    if (parsed.city && entry.text.includes(parsed.city)) score += 44;
    // Availability only ranks catalog records. A successful HTTP response
    // makes no assertion about licensing, downloads or curated sources.
    if (entry.kind === '开放门户') score += portalScore(entry.health) - (hasTerms ? 20 : 5);
    let valid = true;
    for (const { term, words } of terms) {
      if (!words.some((w) => (w === 'ai' ? /(?:^|[^a-z])ai(?![a-z])/.test(entry.text) : entry.text.includes(w)))) {
        valid = false;
        break;
      }
      if (entry.id.toLowerCase() === term || entry.titleKey === term) score += 100;
      else if (entry.titleKey.includes(term)) score += 36;
      else if (entry.text.includes(term)) score += 20;
      else score += 10;
    }
    if (!valid) continue;
    if (isSeries && keyIndicators[entry.id]?.includes(indicatorKey)) score += 70;
    if (isSeries && hasTerms && !parsed.terms.some((t) => entry.titleKey.includes(t))) score -= 5;
    if (!isSeries && parsed.terms.some((t) => normalize(entry.publisher).startsWith(t))) score += 22;
    if (filter.kind === '全部' || entry.kind === filter.kind) {
      for (const topic of entry.topics) byTopic.set(topic, (byTopic.get(topic) || 0) + 1);
      byTopic.set('', (byTopic.get('') || 0) + 1);
    }
    if (filter.topic && !entry.topics.includes(filter.topic)) continue;
    byKind.set(entry.kind, (byKind.get(entry.kind) || 0) + 1);
    byKind.set('全部', (byKind.get('全部') || 0) + 1);
    if (filter.kind === '全部' || filter.kind === entry.kind) matches.push({ entry, score });
  }
  return {
    items: matches.sort((a, b) => b.score - a.score).map((i) => i.entry),
    area,
    year: parsed.year,
    city: parsed.city,
    byKind,
    byTopic,
  };
}
export function seriesUrl(id: string, iso: string) {
  return (
    'https://api.worldbank.org/v2/country/' +
    encodeURIComponent(iso) +
    '/indicator/' +
    encodeURIComponent(id) +
    '?format=json&per_page=100&source=2'
  );
}
export type Observation = { date: string; value: number | null };
export function parseSeries(data: unknown, id: string, iso: string) {
  if (!Array.isArray(data) || !Array.isArray(data[1]) || data[0]?.total !== data[1].length || data[0]?.pages > 1)
    throw new Error('世界银行未返回完整的年度数据。');
  const rows: Observation[] = data[1].map((row) => {
    if (
      row?.indicator?.id !== id ||
      row?.countryiso3code !== iso ||
      !/^\d{4}$/.test(row.date) ||
      (row.value !== null && !Number.isFinite(row.value))
    )
      throw new Error('返回的指标或经济体不匹配。');
    return { date: String(row.date), value: row.value };
  });
  if (new Set(rows.map((row) => row.date)).size !== rows.length) throw new Error('观测年份重复。');
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
export function csv(rows: (string | number | null)[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            const raw = String(value ?? '');
            const safe = typeof value === 'string' && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
            return '"' + safe.replace(/"/g, '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}

// A suggestion only. The user can edit it before any request goes to another catalog.
export function suggestEnglish(text: string, places: Index['places']) {
  if (!/[\u4e00-\u9fff]/.test(text)) return '';
  const { area, year, terms, city } = parseQuery(text, places);
  if (city) return '';
  const names: Record<string, string> = {
    亚洲: 'Asia',
    欧洲: 'Europe',
    北美洲: 'North America',
    南美洲: 'South America',
    非洲: 'Africa',
    大洋洲: 'Oceania',
    KR: 'South Korea',
    RU: 'Russia',
    HK: 'Hong Kong',
    MO: 'Macao',
    IR: 'Iran',
    EG: 'Egypt',
  };
  const termsEn = terms.map((t) =>
    /^[a-z0-9 .-]+$/.test(t) ? t : alias.get(t)?.find((v) => /^[a-z0-9 .-]+$/.test(v)),
  );
  if (termsEn.some((t) => !t)) return '';
  return [names[area] || places[area]?.en, ...termsEn, year].filter(Boolean).join(' ');
}
