// Only the selected, authorized aggregate is rendered. No job, draft or team copy is created.
const title = '公开功能请求周报';

function el(tag, name, ...children) {
  const node = document.createElement(tag);
  if (name) node.className = 'studio-' + name;
  node.append(...children);
  return node;
}

function button(name, text, action, signal) {
  const node = el('button', name, text);
  node.type = 'button';
  node.addEventListener('click', action, { signal });
  return node;
}

// Match the PPT Studio exporter's line budget and tie-break order.
function sheets(data) {
  const rows = [...data.rows].sort((a, b) =>
    b.source_count - a.source_count || (a.topic < b.topic ? -1 : a.topic > b.topic ? 1 : 0));
  if (!rows.length || rows.length > 20 || !Number.isInteger(data.total) ||
    rows.some(r => typeof r.topic !== 'string' || !r.topic.trim() ||
      Array.from(r.topic).length > 64 || !Number.isInteger(r.source_count) || r.source_count < 1) ||
    rows.reduce((n, r) => n + r.source_count, 0) !== data.total || data.total > 20) {
    throw new Error('周报统计未通过核对');
  }
  const groups = [];
  let lines = 0;
  for (const row of rows) {
    const label = `${row.topic}（${row.source_count} 条）`;
    const height = Math.ceil(Array.from(label).length / 28);
    if (!groups.length || lines + height > 5) {
      groups.push([]);
      lines = 0;
    }
    groups.at(-1).push(row);
    lines += height;
  }
  return [
    { label: '封面', type: 'cover' },
    ...groups.map((group, i) => ({
      label: groups.length === 1 ? '主题分布' : `主题分布 ${i + 1}`,
      type: 'chart', group, part: groups.length > 1 ? ` · ${i + 1} / ${groups.length}` : '',
    })),
    { label: '统计口径', type: 'notes' },
  ];
}

function coverArt() {
  const art = el('div', 'skyline');
  art.setAttribute('aria-hidden', 'true');
  for (const face of ['east', 'west', 'near', 'side', 'edge']) art.append(el('i', face));
  return art;
}

// The exported deck uses Python's nearest-even rounding for half percentages.
function percentage(count, total) {
  const n = 100 * count;
  const floor = Math.floor(n / total);
  return ((n % total) * 2 === total ? floor + floor % 2 : Math.round(n / total)) + '%';
}

function slide(page, data, captured) {
  const card = el('article', 'page', el('div', 'brand', '清扬  DataOps'));
  card.classList.add('studio-' + page.type);
  if (page.type === 'cover') {
    card.append(coverArt(), el('h2', '', title),
      el('p', '', `GitHub  ${data.source}`, el('br'), `采集周始于 ${data.week_start}`));
  } else if (page.type === 'chart') {
    const bars = el('ul', 'bars');
    for (const { topic, source_count: count } of page.group) {
      const bar = el('progress', 'bar');
      bar.setAttribute('aria-hidden', 'true');
      bar.max = data.total;
      bar.value = count;
      const pct = percentage(count, data.total);
      bars.append(el('li', '', el('span', '', topic), el('b', '', `${count} 条`), bar, el('span', '', pct)));
    }
    card.append(el('h2', '', `${data.total} 条请求涉及 ${data.rows.length} 个主题`),
      el('p', '', '按全部样本计算各主题占比' + page.part), bars);
  } else {
    card.append(el('h2', '', '样本范围与计数方法'),
      el('p', '', `采集于 ${captured}（上海时间）`),
      el('ul', '',
        el('li', '', `本版最多采集 ${data.sample_limit ?? 20} 条公开功能请求，样本不能代表全量需求。`),
        el('li', '', '周次按采集时间划分，不能用来统计本周新增请求。'),
        el('li', '', '同一条请求只计一次，无法据此推算提出需求的人数。')));
  }
  return card;
}

function references(data) {
  const list = el('dl');
  for (const [label, value] of [['DataOps 版本', data.version_id], ['报告编号', data.report_id],
    ['报告修订', data.revision_id], ['汇总 SHA-256', data.digest]]) {
    if (value) list.append(el('dt', '', label), el('dd', '', value));
  }
  return el('details', 'sources', el('summary', '', '查看文稿依据'), list);
}

export function mount(root, { detail, canDownload, download }) {
  const events = new AbortController();
  const { signal } = events;
  const pages = sheets(detail);
  const captured = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(detail.as_of));
  const stage = el('div', 'stage');
  stage.tabIndex = 0;
  stage.setAttribute('aria-label', '幻灯片，按左右方向键翻页');
  const counter = el('output', 'counter');
  const nav = el('nav', 'rail');
  nav.setAttribute('aria-label', '跳转到指定幻灯片');
  let index = 0;
  const prev = button('step', '上一页', () => show(index - 1), signal);
  const next = button('step', '下一页', () => show(index + 1), signal);
  const play = button('play', '全屏演示', present, signal);
  const controls = el('div', 'controls', prev, counter, next, play);
  const player = el('div', 'player', stage, controls);
  const viewer = el('div', 'viewer', nav, player);
  const dialog = el('dialog', 'modal');
  dialog.setAttribute('aria-label', '全屏演示');
  const main = el('section', 'deck');
  main.setAttribute('aria-label', '网页版演示');
  const toolbar = el('div', 'toolbar', el('strong', '', '网页版演示'),
    el('span', '', `共 ${pages.length} 页`));
  const status = el('div', 'notice');
  status.setAttribute('role', 'status');
  if (canDownload === true) {
    const save = button('download', '下载 PPTX 原件', async () => {
      save.disabled = true;
      status.textContent = '';
      try {
        await download('slides');
      } catch {
        if (!signal.aborted) status.textContent = '下载失败，请重新确认授权和文稿版本。';
      } finally {
        if (!signal.aborted) save.disabled = false;
      }
    }, signal);
    toolbar.append(save);
  } else toolbar.append(el('small', '', '仅可在线查看'));
  main.append(toolbar, status, viewer, references(detail), dialog);

  const tabs = pages.map(({ label }, n) => {
    const tab = button('jump', label, () => show(n), signal);
    tab.prepend(el('span', '', String(n + 1).padStart(2, '0')));
    tab.setAttribute('aria-label', `第 ${n + 1} 页，${label}`);
    return tab;
  });
  nav.append(...tabs);

  function show(n) {
    if (signal.aborted || n < 0 || n >= pages.length) return;
    index = n;
    stage.replaceChildren(slide(pages[n], detail, captured));
    stage.scrollTop = 0;
    counter.textContent = `${n + 1} / ${pages.length}`;
    prev.disabled = n === 0;
    next.disabled = n === pages.length - 1;
    tabs.forEach((tab, i) => {
      if (i === n) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    const tab = tabs[n];
    if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
    if (nav.scrollHeight > nav.clientHeight) nav.scrollTop = tab.offsetTop - (nav.clientHeight - tab.offsetHeight) / 2;
  }

  function fullscreen() {
    const active = document.fullscreenElement === player || dialog.open;
    play.textContent = active ? '退出全屏' : '全屏演示';
    if (active) stage.focus({ preventScroll: true });
  }

  async function present() {
    if (document.fullscreenElement === player) {
      await document.exitFullscreen();
    } else if (dialog.open) {
      dialog.close();
    } else {
      try {
        await player.requestFullscreen();
      } catch {
        // Mobile WebKit may only support native fullscreen for video.
        if (signal.aborted || !main.isConnected) return;
        dialog.append(player);
        dialog.showModal();
        fullscreen();
      }
    }
  }

  player.addEventListener('fullscreenchange', fullscreen, { signal });
  dialog.addEventListener('close', () => {
    viewer.append(player);
    fullscreen();
    play.focus({ preventScroll: true });
  }, { signal });
  main.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const offsets = { ArrowLeft: -1, ArrowRight: 1, PageUp: -1, PageDown: 1 };
    if (event.key === 'Home') show(0);
    else if (event.key === 'End') show(pages.length - 1);
    else if (event.key === ' ' && event.target === stage) show(index + 1);
    else if (Object.hasOwn(offsets, event.key)) show(index + offsets[event.key]);
    else return;
    event.preventDefault();
  }, { signal });

  show(0);
  root.replaceChildren(main);
  return () => {
    events.abort();
    if (document.fullscreenElement === player) document.exitFullscreen().catch(() => {});
    if (dialog.open) dialog.close();
    stage.replaceChildren();
    main.replaceChildren();
    main.remove();
  };
}
