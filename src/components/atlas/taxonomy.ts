// Existing classifications are retained. These facets describe either the
// scope of a portal or an explicit subject, never its access permissions.
export const extraTopics: string[] = [
  '官方统计',
  '地方政务',
  '法律政治',
  '财政采购',
  '房产建设',
  '就业收入',
  '工业制造',
  '消费旅游',
  '自然科学',
  '人文历史',
];

type Source = { name: string; publisher: string; description: string; tags: string[]; topic: string };
type Concept = { topic: string; keywords: string[] };
const concepts = new Map<string, Concept>();

// Each row describes a single concept. The first part is indexed for search.
// The optional second part only recognizes translations and spelling variants.
function vocabulary(topic: string, rows: [string, string?][]) {
  for (const [terms, variants] of rows) {
    const concept = { topic, keywords: terms.split('|') };
    for (const phrase of [...concept.keywords, ...(variants?.split('|') || [])]) {
      concepts.set(fold(phrase), concept);
    }
  }
}

vocabulary('官方统计', [
  [
    '国家统计|官方统计|statistics|national statistics',
    'national statistics|national statistical|central statistics office|statistics bureau|national bureau of statistics|bureau of statistics|office of statistics|statistics office|statistics department|department of statistics|official statistics|统计局|統計局|政府统计|统计年鉴|联邦统计局|statistique nationale|statistiques nationales|instituto nacional de estadistica|instituto nacional de estatistica|institut national de la statistique|office national des statistiques|statistisches bundesamt|statistical office|statistical institute|national institute of statistics|政府統計|국가통계|eurostat',
  ],
]);
vocabulary('地方政务', [
  [
    '地方政府|地方政务|市政|local government|municipal',
    'local administration|city government|city council|county council|city of|municipality|regional government|ayuntamiento|municipalidad|municipio|comune di|provincial government|town council|county of|市政厅|prefeitura|mairie|metropole|ville de|ajuntament|stadtverwaltung|diputacion|gobierno de la ciudad|市政府|省政府|区政府|市人民政府|省人民政府|地方自治体|지방정부',
  ],
]);

vocabulary('法律政治', [
  [
    '法律|法规|法律法规|legislation|laws',
    'legal system|lois|leyes|legislacao|gesetzgebung|legislacion|legislative|法令|法律法規|법령',
  ],
  ['立法|立法草案|draft legislation', 'projets de loi|proyectos de ley'],
  ['选举|投票|elections|election results', 'election|electoral|elecciones|eleicoes|wahlen|選挙|선거'],
  ['司法|法院|justice|courts', 'court|judicial|judiciary|justicia|justica|jurisprudence|裁判|judgments|司法部'],
  ['议会|议员|parliament', 'parliamentary|senate|congressional|knesset|chamber of deputies|parlamento|parlement'],
  ['政治学|political science', 'politics|political sciences'],
  ['公共安全|public safety', '警务|crime|犯罪|police|刑事'],
]);
vocabulary('财政采购', [
  [
    '政府采购|招投标|招标|中标|procurement|tenders',
    'tender|public contracts|public contracting|open contracting|marches publics|contratacion publica|licitaciones|compras publicas|vergabeverfahren|政府調達|入札|조달',
  ],
  [
    '财政|预算|budget|public finance',
    'budgets|presupuesto|orcamento|haushaltsplan|财政支出|federal spending|public spending|联邦支出|政府支出|政府开支|government expenditure|財政|予算|예산',
  ],
  ['税收|税务|taxation|tax revenue', 'taxes|impuestos|tributaria|impots|税金|财政收入'],
]);
vocabulary('房产建设', [
  ['住房|住宅|housing', 'logement|logements|wohnungswesen|vivienda|moradia|住宅統計|주택'],
  [
    '房价|住宅价格|house prices|housing prices',
    'house price|housing price|property prices|成交房价|房产成交价|房價|住宅価格|주택 가격',
  ],
  ['房地产|房产|不动产|real estate', 'immobilier|inmobiliario|immobilien|不動産|부동산'],
  ['地籍|土地登记|cadastre', 'cadastral|catastro|kataster|land registry|land registration|土地出让'],
  [
    '建筑|建筑工程|建设工程|construction',
    'building permits|building footprints|construction engineering|建筑业|建築|建設|construction industry',
  ],
  ['城市规划|用地规划|urban planning', 'zoning|spatial planning|urbanism|urbanisme|urbanismo|town planning|城乡规划'],
  ['房租|租金|rents', 'rental prices|rent prices|loyers|mieten'],
]);
vocabulary('就业收入', [
  ['就业|就业率|employment', 'employment rate|empleo|emploi|beschaftigung|雇用統計|취업'],
  ['失业|失业率|unemployment', 'unemployed|chomage|desempleo|arbeitslosigkeit|失業|실업률'],
  [
    '劳工|劳动力|劳动力市场|labour market|labor market',
    'labor force|labour force|workforce|劳动参与|labor statistics|labour statistics|travail|empleabilidad|労働力',
  ],
  ['招聘|求职|职位|job vacancies', 'recruitment|job listings|job openings|jobs portal|vacancies|offres d emploi|求人'],
  ['工资|薪资|薪酬|wages|salary', 'wage|salaries|earnings|salaires|salarios|工资水平|賃金|임금'],
  [
    '居民收入|家庭收入|household income',
    '人均收入|可支配收入|income distribution|income inequality|收入分配|收入差距|disposable income|revenu des menages',
  ],
]);
vocabulary('工业制造', [
  [
    '制造业|工业制造|manufacturing',
    '工业生产|工业增加值|工业和信息化|industrial production|industria manufacturera|produktion im produzierenden gewerbe|製造業|제조업',
  ],
  [
    '工业工程|机械工程|industrial engineering',
    'mechanical engineering|mechanical and industrial engineering|mechanical design',
  ],
  ['材料科学|材料工程|materials science', 'materials engineering|复合材料|新材料'],
  ['半导体|芯片|semiconductor', 'semiconductors|microelectronics|集成电路|半導体|반도체'],
  ['汽车制造|汽车工业|automotive', '汽车产量|汽车销量|automobile industry|vehicle production'],
  ['钢铁|钢材|steel', 'siderurgie|粗钢|steelmaking|钢产量'],
]);
vocabulary('消费旅游', [
  ['旅游|游客|tourism', 'tourist|tourists|tourisme|turismo|tourismus|观光|观光客|観光|관광'],
  ['酒店|住宿|hotels', 'hotel|lodging|hotel occupancy|hotellerie|旅馆'],
  ['消费市场|零售|retail', '零售额|retail sales|零售业|commerce de detail|retail trade|小売業'],
  ['电商|电子商务|网购|e-commerce', 'ecommerce|online shopping|online retail|电商平台|网店|电商交易|电子商贸'],
  [
    '消费支出|家庭消费|consumer spending',
    'household consumption|household expenditure|consumer expenditure|居民消费支出',
  ],
]);

vocabulary('自然科学', [
  ['自然科学|natural sciences', 'natural science|naturwissenschaften'],
  ['天文|天文学|astronomy', 'astrophysics|天体物理|星系|astronomie|astronomia'],
  ['物理学|physics', 'physik|physique|fisica|物理学科'],
  ['化学|chemistry', 'chimie|chemie|quimica|biochemistry'],
  ['数学|mathematics', 'mathematik|mathematiques|matematica'],
  ['生物学|生命科学|biology|life sciences', 'zoology|plant sciences|botany|biota|biologie|biologia|植物学|动物学'],
  ['地球科学|geosciences', 'geoscience|geoscientific information|地球系统科学|地球物理|geophysics'],
  ['地质|地质学|geology', 'geological survey|geologie|geologia'],
  ['自然历史|natural history', '博物学'],
]);
vocabulary('人文历史', [
  [
    '历史学|历史档案|archival databases',
    'archives historiques|history research|historical archives|ancient cultures|古籍|地方志|史料|史学|geschichte|histoire|historia',
  ],
  ['人文学科|人文科学|humanities', 'digital humanities|数字人文'],
  ['语言学|linguistics', 'linguistik|linguistique|linguistica|方言|语言学研究'],
  ['考古|考古学|archaeology', 'archeology|archaeologie|archeologie|arqueologia|遗址|文物'],
  ['文学研究|literary studies', 'literary criticism|文学史'],
]);

vocabulary('经济金融', [
  ['宏观经济|经济学|economics', 'macroeconomics|macroeconomic|economy|economie|economia|wirtschaft'],
  ['国内生产总值|GDP', 'gross domestic product|国民生产总值'],
  ['金融|finance', 'financial markets|金融机构|finanzas|finances'],
  ['央行|中央银行|central bank', 'banque centrale|banco central|central banking|national bank'],
  ['股票|证券|股市|stock market', 'stocks traded|stock exchange|listed companies|上市公司|股价|证券交易所|equities'],
  ['债券|bond market', '债市|国债|bonds|bond yield|债券收益率'],
  ['期货|futures market', 'commodity futures|期货交易所|商品期货|futures exchange'],
  ['物价|通胀|通货膨胀|inflation', 'cpi|consumer price index|消费者价格|消费价格指数'],
  ['利率|interest rates', 'interest rate|lending rate|贷款利率'],
  ['汇率|exchange rates', 'exchange rate|foreign exchange|外汇|taux de change'],
]);
vocabulary('贸易企业', [
  [
    '工商|企业注册|企业登记|company register',
    'companies register|business register|company registration|companies house|company registry|registre des entreprises|registro mercantil|handelsregister|工商登记|法人识别',
  ],
  [
    '贸易|国际贸易|进出口|trade',
    'foreign trade|进口|出口|imports|exports|commerce exterieur|comercio exterior|aussenhandel|貿易',
  ],
  ['海关|关税|customs', 'tariffs|douanes|aduanas|zoll|税関'],
  ['财报|财务报表|financial statements', '年度报告|年度财报|业绩公告|公司公告|annual reports|corporate filings'],
  ['企业调查|营商环境|enterprise surveys', 'business environment|doing business|business demography|企业普查'],
]);
vocabulary('人口社会', [
  ['人口|人口统计|population', 'demographic|demography|demographics|bevölkerung|poblacion|populacao|人口学'],
  ['普查|census', 'recensement|censo|volkszahlung|国勢調査|인구총조사'],
  ['移民|人口迁移|migration', 'refugees|难民|流离失所|immigration|migrants'],
  ['社会科学|社会调查|social sciences', 'social surveys|social research|household surveys|家庭调查|sociology|社会学'],
  ['贫困|贫困率|poverty', 'pauvrete|pobreza|armut'],
]);
vocabulary('医疗健康', [
  [
    '医疗|健康|卫生|health|healthcare',
    'public health|health care|medicine|医学|health services|sante|salud|saude|gesundheit|医療|보건',
  ],
  ['医院|hospital', 'hospitals|hopitaux|hospitales|klinik|病院'],
  ['疾病|疾病负担|disease', 'diseases|mortality|死亡率|患病率|epidemiology'],
  ['药品|药物|pharmaceuticals', 'pharmacy|药品目录|医药|pharmacology'],
]);
vocabulary('地理空间', [
  [
    '地图|地理空间|GIS|geospatial',
    'map|maps|mapping|geoportal|cartography|geography|geoinformation|geoinformatics|base maps|地理信息|地理要素|地名|cartographie|cartografia|geodaten|地図|지도',
  ],
  ['遥感|卫星影像|remote sensing', 'satellite imagery|earth observation|卫星图像|地球观测|地表覆盖|earth cover'],
  ['行政区划|行政边界|boundaries', 'administrative divisions|行政区界|行政区划代码'],
]);
vocabulary('气候环境', [
  ['气候|climate', 'climatology|climat|clima|klima|氣候|기후'],
  ['天气|气象|weather', 'meteorology|meteorological|weather forecast|meteo|meteorologia|wetter|気象|기상'],
  ['大气科学|atmospheric science', 'atmospheric sciences|atmosphere|大气观测'],
  ['气温|温度|temperature', 'temperatures|降温|气温观测'],
  ['降水|降雨|precipitation|rainfall', '雨量|降雨量|降水量'],
  ['环境|生态环境|environment', 'environmental|environnement|medio ambiente|meio ambiente|umwelt|環境|환경'],
  ['生物多样性|生态学|biodiversity', 'ecology|ecosystems|biodiversite|biodiversidad|物种分布'],
  ['空气质量|空气污染|air quality', 'air pollution|pm2 5|大气污染'],
  ['碳排放|二氧化碳排放|carbon emissions', 'co2 emissions|carbon dioxide emissions|co2排放'],
  ['水文|水资源|hydrology', 'water resources|water research|inland waters|水质|water quality'],
  ['海洋|海洋学|oceanography', 'ocean|oceans|oceanographic|marine science'],
]);
vocabulary('能源资源', [
  ['能源|energy', 'energie|energia|エネルギー|에너지'],
  ['电力|发电|electricity', 'power plants|power generation|electric power|electricite|electricidad|电厂|電力'],
  ['石油|原油|crude oil|petroleum', '油价|oil prices|oil production|原油价格'],
  ['天然气|natural gas', 'lng|液化天然气'],
  ['煤炭|煤矿|coal', '燃煤|煤电'],
  ['矿产|采矿|mineral resources', 'mines|minerals|矿业|矿山|mining industry|mining concessions'],
]);
vocabulary('农业食品', [
  ['农业|农产品|agriculture', 'agricultural|farming|agricultura|landwirtschaft|農業|농업'],
  ['粮食|食品|food', 'food security|alimentation|alimentos|粮价'],
  ['渔业|水产|fisheries', 'fishing|aquaculture|捕捞|水产养殖|pesca|peche'],
  ['林业|森林|forestry', 'forest|forests|林地|forstwirtschaft|bosques'],
  ['畜牧|牲畜|livestock', '畜牧业|养殖业|cattle'],
]);
vocabulary('交通物流', [
  ['交通|运输|transport', 'transportation|traffic|transporte|verkehr|transports|道路交通|運輸|교통'],
  ['公交|公共交通|public transit', 'public transport|公交车|地铁|公交线路|公共运输|gtfs'],
  ['航空|航班|flight', 'aviation|flights|航线|民航'],
  ['机场|airport', 'airports|aeroports|aeropuertos|flughafen'],
  ['铁路|列车|railway', 'railroads|railways|rail transport|火车|高铁|鉄道'],
  ['海运|航运|shipping', 'maritime transport|maritime traffic|船舶|港口|seaports|港航'],
  ['物流|货运|logistics', 'freight|快递|货物运输|cargo'],
]);
vocabulary('科技教育', [
  ['教育|education', 'educational|educacion|educacao|bildung|enseignement|教育统计|교육'],
  ['学校|school', 'schools|ecoles|escuelas|schulen|学校名录'],
  ['专利|patents|patent', '专利申请|brevets|patentes|特許'],
  ['论文|学术出版|publications', '学术论文|科研成果|academic publishing|scientific papers|preprints|预印本'],
]);
vocabulary('互联网与AI', [
  ['互联网|internet', '宽带|broadband|internet access|上网人数'],
  ['通信|电信|telecommunications', 'telecom|通信业|telecommunication|移动通信|移动电话'],
  ['人工智能|AI|artificial intelligence', '机器智能|人工知能|인공지능'],
  ['机器学习|machine learning', 'deep learning|深度学习'],
  ['计算机科学|computer science', 'software engineering|计算机技术|计算机学科'],
  ['语料|语料库|corpus', 'corpora|文本语料|训练语料|语料集'],
  ['社交媒体|社媒|social media', '社交网络|social networks|短视频'],
]);
vocabulary('文化体育', [
  ['文化|culture', 'cultura|kultur'],
  ['文化遗产|cultural heritage', 'patrimoine|文化財'],
  ['博物馆|museum', 'museums|museum collections'],
  ['体育|运动赛事|sports', 'sport|sporting events|deportes|足球|篮球|奥运会|football|soccer|olympics'],
  ['电影|影视|film', 'movie|movies|films|cinema|票房|影视剧'],
  ['音乐|music', 'musique|musica|musik|音乐节|唱片'],
  ['图书|书目|books', '图书馆|book catalog|bibliotheque|biblioteca|library catalog'],
]);

function fold(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/[^a-z0-9|\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, ' ')
    .trim();
}

// All terms and input text use the same restricted alphabet. Longest phrases
// win, and boundaries keep "AI" out of "rail" and "tax" out of "taxonomy".
const phrases = [...concepts.keys()].sort((a, b) => b.length - a.length);
// Factor the boundary out of individual alternatives so V8 can combine
// common prefixes when scanning tens of thousands of multilingual records.
const latin = phrases.filter((p) => /^[a-z0-9]/.test(p));
const eastAsian = phrases.filter((p) => !/^[a-z0-9]/.test(p));
const matcher = new RegExp('\\b(?:' + latin.join('|') + ')\\b|' + eastAsian.join('|'), 'g');
const directory = '综合目录';
const knownTopics = new Set([...concepts.values()].map((c) => c.topic));

export function classify(source: Source): { topics: string[]; keywords: string[] } {
  const scores = new Map<string, number>();
  const keywords = new Set<string>();
  function record(concept: Concept, score: number) {
    scores.set(concept.topic, Math.max(score, scores.get(concept.topic) || 0));
    for (const word of concept.keywords) keywords.add(word);
  }
  function scan(text: string, score: number) {
    // A DFG parent label alone is insufficient evidence of either discipline.
    const value = fold(text).replace(/\bhumanities and social sciences\b|人文社会科学/g, '');
    for (const word of value.match(matcher) || []) {
      if (word === 'statistics') continue;
      const concept = concepts.get(word);
      if (concept) record(concept, score);
    }
  }
  scan(source.name, 4);
  // Only explicit administrative bodies can supply a role by publisher alone.
  const publisher = fold(source.publisher);
  for (const word of publisher.match(matcher) || []) {
    const concept = concepts.get(word);
    if (!concept || word === 'statistics') continue;
    if (
      concept.topic === '官方统计' ||
      (concept.topic === '地方政务' && !/university|大学|universidad/.test(publisher))
    ) {
      record(concept, 3);
    }
  }
  const tags = source.tags;
  if (
    tags.includes('Statistics') &&
    (tags.includes('政府部门') || tags.includes('地方政府')) &&
    /statist|estadist|estatist|statisk|statisic/i.test(fold(source.name))
  ) {
    record(concepts.get('statistics')!, 2);
  }
  // Portal descriptions often repeat the supplied tag list verbatim.
  // Keep imported facets as-is without turning each into narrower keywords.
  const terms: string[] = [];
  for (const tag of tags) {
    if (knownTopics.has(tag)) scores.set(tag, Math.max(2, scores.get(tag) || 0));
    else if (tag === 'History' || tag === '历史') record(concepts.get('历史学')!, 2);
    else if (tag !== 'Open Data Inception') terms.push(tag);
  }
  if (terms.length) scan(terms.join(' | '), 2);
  const summary = source.description.split(' · ');
  if (!summary.every((t) => tags.includes(t))) {
    scan(source.description, 1);
  }
  const topics = [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)!);
  // Explicit topic assignments take precedence. A broad portal should stay
  // discoverable in the general directory when only its examples were tagged.
  const primary = source.topic || directory;
  if (primary !== directory || !topics.length || (topics.length > 1 && scores.get(topics[0])! < 3)) {
    topics.unshift(primary);
  }
  return { topics: [...new Set(topics)], keywords: [...keywords] };
}
