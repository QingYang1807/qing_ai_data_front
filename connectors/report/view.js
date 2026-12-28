// Only the headings, list items, strong text and code spans emitted by the weekly publisher.
function element(tag, name, text) {
  const node = document.createElement(tag);
  if (name) node.className = 'reader-' + name;
  if (text != null) node.textContent = text;
  return node;
}

function action(label, caption = label) {
  const button = element('button', 'button', caption);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
}

function inline(node, line) {
  // No URL, attribute or HTML is ever generated from report content.
  const parts = line.split(/(\x60[^\x60]+\x60|\*\*[^*]+\*\*)/g);
  parts.forEach((part, index) => {
    if (index % 2 === 0) node.append(part);
    else if (part.startsWith('**')) node.append(element('strong', null, part.slice(2, -2)));
    else node.append(element('code', null, part.slice(1, -1)));
  });
}

function documentBody(detail, dropdown) {
  const article = element('article', 'paper');
  const targets = [];
  function register(node, name) {
    const option = element('option', null, name);
    option.value = String(targets.length);
    node.tabIndex = -1;
    dropdown.append(option);
    targets.push(node);
  }
  const version = element('div', 'edition', '本次签发');
  version.append(element('span', null, detail.week_start + ' 当周'));
  article.append(version);
  let list;
  let section = 0;
  for (const line of detail.markdown.split(/\r?\n/)) {
    if (!line.startsWith('- ')) list = null;
    if (!line) continue;
    if (line.startsWith('# ')) {
      const title = element('h2', 'title', line.slice(2));
      register(title, '报告开头');
      article.append(title);
    } else if (line.startsWith('## ')) {
      const heading = element('h3', 'heading', line.slice(3));
      register(heading, heading.textContent);
      article.append(heading);
      section++;
    } else if (line.startsWith('- ')) {
      if (!list) {
        list = element('ul', section === 1 ? 'topics' : 'sources');
        article.append(list);
      }
      const item = element('li');
      if (section === 1) {
        // The publisher escapes topic names. Unescape once, always to a text node.
        const topic = line.slice(2).replace(/\\([\\\x60*_\[\]<>])/g, '$1');
        const count = topic.match(/（\d+ 条）$/);
        if (count) {
          const name = topic.slice(0, -count[0].length);
          item.append(element('span', null, name), element('span', 'count', count[0]));
          register(item, name);
        } else item.textContent = topic;
      } else inline(item, line.slice(2));
      list.append(item);
    } else {
      const p = element('p');
      inline(p, line);
      article.append(p);
    }
  }
  const receipt = element('dl', 'receipt');
  for (const [title, value] of [['报告编号', detail.report_id], ['报告修订', detail.revision_id]]) {
    if (value) receipt.append(element('dt', null, title), element('dd', null, value));
  }
  if (receipt.childElementCount) article.append(receipt);
  dropdown.onchange = () => {
    const target = targets[Number(dropdown.value)];
    if (!target) return;
    article.querySelector('.reader-target')?.classList.remove('reader-target');
    target.classList.add('reader-target');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center' });
    dropdown.value = '';
  };
  return article;
}

function searchTools(article) {
  const tools = element('div', 'find');
  const search = element('input', 'input');
  search.type = 'search';
  search.autocomplete = 'off';
  search.spellcheck = false;
  search.placeholder = '在报告中查找';
  search.setAttribute('aria-label', search.placeholder);
  search.maxLength = 100;
  const summary = element('span', 'matches');
  summary.setAttribute('role', 'status');
  const prev = action('上一处', '↑');
  const next = action('下一处', '↓');
  tools.append(search, summary, prev, next);
  let index = -1;
  let marks = [];
  function select(step) {
    if (!marks.length) return;
    marks[index]?.classList.remove('reader-current');
    index = (index + step + marks.length) % marks.length;
    const current = marks[index];
    current.classList.add('reader-current');
    summary.textContent = (index + 1) + '/' + marks.length;
    current.scrollIntoView({ block: 'center' });
  }
  function update() {
    for (const mark of marks) mark.replaceWith(mark.textContent);
    article.normalize();
    marks = [];
    index = -1;
    const needle = search.value.trim();
    if (needle) {
      const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
      const texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      const literal = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      for (const node of texts) {
        const parts = document.createDocumentFragment();
        let start = 0;
        for (const match of node.data.matchAll(literal)) {
          const mark = element('mark', null, match[0]);
          parts.append(node.data.slice(start, match.index), mark);
          marks.push(mark);
          start = match.index + match[0].length;
        }
        if (start) {
          parts.append(node.data.slice(start));
          node.replaceWith(parts);
        }
      }
    }
    prev.disabled = next.disabled = !marks.length;
    summary.textContent = !needle ? '' : marks.length ? marks.length + ' 处' : '无匹配';
  }
  prev.onclick = () => select(index < 0 ? 0 : -1);
  next.onclick = () => select(1);
  search.oninput = update;
  search.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      select(event.shiftKey ? (index < 0 ? 0 : -1) : 1);
    } else if (event.key === 'Escape') {
      search.value = '';
      update();
    }
  };
  update();
  return tools;
}

export function mount(root, { detail, canDownload, download }) {
  const view = element('div', 'view');
  const tools = element('div', 'tools');
  const dropdown = element('select', 'jump');
  dropdown.setAttribute('aria-label', '定位章节或主题');
  const prompt = element('option', null, '定位章节或主题');
  prompt.value = '';
  prompt.disabled = prompt.selected = true;
  dropdown.append(prompt);
  const article = documentBody(detail, dropdown);
  const font = action('大字阅读');
  font.setAttribute('aria-pressed', 'false');
  font.onclick = () => {
    const large = article.classList.toggle('reader-large');
    font.setAttribute('aria-pressed', String(large));
    font.textContent = large ? '恢复字号' : '大字阅读';
    font.setAttribute('aria-label', font.textContent);
    font.title = font.textContent;
  };
  const status = element('span', 'notice');
  status.setAttribute('role', 'status');
  const actions = element('div', 'actions');
  actions.append(dropdown, font);
  tools.append(searchTools(article), actions);
  if (canDownload) {
    const save = action('下载 Markdown');
    save.classList.add('reader-save');
    save.onclick = async () => {
      save.disabled = true;
      status.textContent = '';
      try {
        await download('report');
      } catch {
        status.textContent = '下载未完成，请核对当前权限和版本。';
      } finally {
        save.disabled = false;
      }
    };
    actions.append(save);
  }
  view.append(tools, status, article);
  root.replaceChildren(view);
  return () => {
    view.remove();
    for (const node of view.querySelectorAll('button, input, select')) {
      node.oninput = node.onchange = node.onkeydown = node.onclick = null;
    }
    view.replaceChildren();
    article.replaceChildren();
  };
}
