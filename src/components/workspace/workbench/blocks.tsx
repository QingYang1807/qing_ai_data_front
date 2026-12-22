import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, Download, Filter, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import { apiRoot } from '../api';
import { Busy, ErrorNotice, Pager } from '../shared';
import { type Block, type Delivery, type Params, type Report, type Rows, type View, type Workbench, pageOptions, pageSize } from './contract';

type Props = {
  board: Workbench;
  path: string;
  locked: boolean;
  edit: (params: Params) => void;
  change: (view: View) => void;
};

export function Blocks(props: Props) {
  const board = props.board;
  const order = board.view.order;
  const items = board.spec.blocks;
  const blocks = order ? [...items].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : items;
  function move(index: number, by: number) {
    const ids = blocks.map(block => block.id);
    ids.splice(index + by, 0, ...ids.splice(index, 1));
    props.change({ order: ids });
  }

  return <div className="wb-blocks">
    {blocks.map((block, index) => <section key={block.id} data-block-id={block.id} data-block-type={block.type}
      data-ref={block.ref} className={'wb-block' + (block.span === 'half' ? ' wb-half' : '')}>
      <header>
        <h3>{block.title}</h3>
        {blocks.length > 1 && <div className="wb-reorder">
          <button aria-label={'上移' + block.title} title="上移区块" disabled={props.locked || !index} onClick={() => move(index, -1)}>
            <ArrowUp size={15} />
          </button>
          <button aria-label={'下移' + block.title} title="下移区块" disabled={props.locked || index === blocks.length - 1} onClick={() => move(index, 1)}>
            <ArrowDown size={15} />
          </button>
        </div>}
      </header>
      <Content {...props} block={block} />
    </section>)}
  </div>;
}

type BlockProps = Props & { block: Block };
type RuleProps = Pick<Props, 'board' | 'locked' | 'edit'>;

export function EvidenceSummary({ board, locked, edit, change }: Omit<Props, 'path'>) {
  const blocks = board.spec.blocks;
  const controls = new Set(blocks.flatMap(item => item.type === 'rules' ? item.fields ?? Object.keys(board.params) : []));
  const hidden = Object.fromEntries(Object.entries(board.params).filter(entry => !controls.has(entry[0])));
  const quality = board.report && !blocks.some(block => block.type === 'quality') ? board.report : null;
  const downloads = canDownload(board) && !blocks.some(block => block.type === 'downloads');
  const result = board.report && !blocks.some(block => block.type === 'metrics' && block.ref !== 'source')
    ? board.report : null;
  const removed = blocks.filter(block => block.type === 'table' && block.ref === 'removed');
  const summary = describe(hidden);
  if (!summary && !quality && !result && !downloads) return null;
  return <div className="wb-summary">
    {!!summary && <p>{summary}</p>}
    {(summary || result || downloads) && <details className="wb-plan">
      <summary>方案详情</summary>
      <div className="wb-panel">
        {summary && <Rules board={board} locked={locked} edit={edit} bindings={Object.keys(hidden)} />}
        {result && (removed.length === 1
          ? <Metrics board={board} report={result} locked={locked} change={change} target={removed[0].id} reference="dataset" />
          : <StepCounts steps={result.steps} />)}
        {downloads && <Downloads items={board.downloads} />}
      </div>
    </details>}
    {quality && (quality.quality_status === 'failed' ? <Quality report={quality} /> :
      <details>
        <summary>质量核验通过 · 查看 {quality.checks.length} 项检查</summary>
        <Quality report={quality} />
      </details>)}
  </div>;
}

function Content(props: BlockProps) {
  const board = props.board;
  const block = props.block;
  if (block.type === 'rules') return <Rules {...props} bindings={block.fields} />;
  if (block.type === 'downloads') {
    if (board.report?.quality_status === 'failed') return <p className="wb-fail">质量未通过，已阻止交付。</p>;
    if (!canDownload(board)) {
      return <p className="wb-muted">全量执行并通过质量核验后，可下载完整结果。</p>;
    }
    return <Downloads items={board.downloads} />;
  }
  if (!board.report) return <p className="wb-muted">尚无可查看的结果</p>;
  if (block.type === 'quality') return <Quality report={board.report} />;
  if (block.type === 'metrics') return <Metrics {...props} reference={block.ref} target={block.target} report={board.report} />;
  if (board.report.quality_status === 'failed') return <p className="wb-muted">请根据质量核验结果调整规则后重新试跑。</p>;
  const filter = board.view.filters?.[block.id];
  const sort = board.view.sorts?.[block.id];
  return <DataBlock {...props} key={JSON.stringify([board.revision, filter, sort])} />;
}

function canDownload(board: Workbench) {
  return board.full?.status === 'succeeded' && board.report?.quality_status === 'passed' && board.downloads.length > 0;
}

export function Downloads({ items, past }: { items: Delivery[]; past?: boolean }) {
  return <div className="ops-actions">
    {items.filter(item => item.url.startsWith(apiRoot + '/workspaces/')).map(item => (
      <div key={item.role} className="ops-actions">
        <a href={item.url} download className="ops-button"
          data-download={past ? undefined : item.role} data-past-download={past ? item.role : undefined}>
          <Download size={15} />{item.label} · 全量 CSV
        </a>
        <a href={item.url + '&format=xlsx'} download className="ops-button"
          data-download-xlsx={past ? undefined : item.role} data-past-download-xlsx={past ? item.role : undefined}>
          <Download size={15} />{item.label} · 全量 Excel
        </a>
      </div>
    ))}
  </div>;
}

const names = {
  field: '目标字段', trim: '去掉首尾空格', lower: '转为小写', email: '检查邮箱格式', drop_empty: '分出空值',
  keep: '保留策略', order_by: '排序字段', tie_break: '同日保留最小编号', group_by: '分组字段',
  min_rows: '最少行数', blank_missing: '纯空格计入缺失',
};

const strategies = { latest: '最新', earliest: '最早' };
export function describe(params: Params, compare?: Params) {
  const keys = Object.keys(names) as (keyof Params)[];
  return keys.flatMap(key => {
    const value = params[key];
    if (compare ? value === compare[key] : value === undefined) return [];
    return [names[key] + ' ' + (value === undefined ? '未设置' : key === 'keep' && params.keep ? strategies[params.keep]
      : typeof value === 'boolean' ? value ? '是' : '否' : value)];
  }).join(' · ');
}

function Rules({ board, bindings, locked, edit }: RuleProps & { bindings?: string[] }) {
  const fields = (bindings ?? Object.keys(board.params)).filter((key): key is keyof Params =>
    Object.keys(names).includes(key) && board.params[key as keyof Params] !== undefined);
  return <>
    <p className="wb-muted">改动规则会直接重新试跑，原数据保持不变。</p>
    <fieldset className="wb-rules" disabled={locked}>
      {fields.map(key => {
        const label = names[key];
        const value = board.params[key];
        if (typeof value === 'boolean') return <label key={key} className="wb-toggle" data-param={key}>
          <input type="checkbox" checked={value} onChange={event => edit({ [key]: event.target.checked })} />{label}
        </label>;
        if (key === 'min_rows') return <label key={key} data-param={key}>{label}
          <input key={String(value)} type="number" required min={1} max={1000000000} step={1} defaultValue={String(value)}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
            onBlur={event => {
              const field = event.currentTarget;
              if (field.reportValidity() && field.valueAsNumber !== value) edit({ min_rows: field.valueAsNumber });
              field.value = String(value);
            }} />
        </label>;
        return <label key={key} data-param={key}>{label}
          <select aria-label={label} value={String(value)} onChange={event => edit({ [key]: event.target.value })}>
            {key === 'keep'
              ? Object.entries(strategies).map(([id, text]) => <option value={id} key={id}>{text}</option>)
              : board.columns.map(column => <option value={column} key={column}>{column}</option>)}
          </select>
        </label>;
      })}
    </fieldset>
    {fields.includes('tie_break') && <p className="wb-muted">按日期排序，忽略时分秒。同日按 {board.params.tie_break} 数值升序保留第一条。</p>}
    {fields.includes('keep') && !board.params.tie_break && <p className="wb-muted">按完整时间排序，时间相同时按原表顺序保留第一条。</p>}
    {fields.includes('email') && board.params.email && <p className="wb-muted">仅检查邮箱格式，无法确认是否可投递。</p>}
  </>;
}

function setFilter(view: View, target: string, column: string, value: unknown) {
  return { filters: { ...view.filters, [target]: { column, value: value === null ? null : String(value) } } };
}

function Metrics({ board, reference, target, locked, change, report }: Pick<Props, 'board' | 'locked' | 'change'> & {
  reference?: Block['ref']; target?: string; report: Report;
}) {
  const nonempty = report.original_nonempty;
  if (reference === 'source') return <>
    <div className="wb-metrics">
      <div>输入<strong>{report.input_rows.toLocaleString()}</strong></div>
      {nonempty != null && <>
        <div>非空数<strong>{nonempty.toLocaleString()}</strong></div>
        <div>缺失率<strong>{report.input_rows ? format(1 - nonempty / report.input_rows, 'missing_rate') : '无记录'}</strong></div>
      </>}
      {report.changed_cells != null && <div>标准化变更<strong>{report.changed_cells.toLocaleString()} 处</strong></div>}
    </div>
    <p className="wb-muted">原始字段 {board.params.field} · {board.params.blank_missing || board.params.trim ? '纯空格计入缺失' : '保留纯空格'}</p>
  </>;
  return <>
    <div className="wb-metrics">
      {reference !== 'dataset' && <div>输入<strong>{report.input_rows.toLocaleString()}</strong></div>}
      <div>输出<strong>{report.output_rows.toLocaleString()}</strong></div>
      {reference !== 'dataset' && report.changed_cells != null && <div>标准化变更<strong>{report.changed_cells.toLocaleString()} 处</strong></div>}
      {Object.entries(report.reasons).map(([reason, count]) => target
        ? <button key={reason} disabled={locked || report.quality_status === 'failed'} title="只筛选当前视图" aria-pressed={board.view.filters?.[target]?.value === reason}
          onClick={() => change(setFilter(board.view, target, 'reason', reason))}>
          {reason}<strong>{count} 行 <Filter size={13} /></strong>
        </button>
        : <div key={reason}>{reason}<strong>{count} 行</strong></div>)}
    </div>
    <StepCounts steps={report.steps} />
  </>;
}

function StepCounts({ steps }: { steps: Report['steps'] }) {
  return <ol className="wb-steps" aria-label="各步骤行数">{steps.map((step, index) =>
    <li key={index}>{step.label} <b>{step.rows}</b> 行</li>)}</ol>;
}

export function Quality({ report }: { report: Report }) {
  const failed = report.quality_status === 'failed';
  return <div className="wb-checks">
    <strong className={failed ? 'wb-fail' : 'wb-ok'}>{failed ? '质量核验未通过，不能交付' : '质量核验通过'}</strong>
    {report.checks.map((check, index) => <div key={index} className={check.passed ? '' : 'wb-fail'}>
      {check.passed ? <CheckCircle2 className="wb-ok" size={16} aria-label="通过" /> : <XCircle size={16} aria-label="失败" />}
      <span>{check.label}</span><b>{check.actual}</b>
    </div>)}
    {report.examples?.map((example, index) => <p key={index}>{example}</p>)}
  </div>;
}

function DataBlock(props: BlockProps) {
  const [offset, setOffset] = useState(0);
  const block = props.block;
  const page = useQuery(pageOptions(props.path, props.board, block, offset));
  const filter = props.board.view.filters?.[block.id];
  function clear() {
    const filters = { ...props.board.view.filters };
    delete filters[block.id];
    props.change({ filters });
  }
  return <>
    <div className="wb-toolbar">
      {page.data && <span>共 {page.data.total.toLocaleString()} 条</span>}
      {filter && <>
        <span>{filter.column} = {display(filter.value)}</span>
        <button className="ops-link" disabled={props.locked} onClick={clear}><X size={14} />解除筛选</button>
      </>}
      <span>仅影响当前视图</span>
    </div>
    {page.isPending && <Busy label="正在读取结果" />}
    <ErrorNotice error={page.error} retry={() => void page.refetch()} />
    {page.data && !page.error && (!page.data.rows.length
      ? <p className="wb-muted">{filter ? '没有符合筛选条件的记录。' : block.ref === 'removed' ? '未发现异常记录。' : '暂无记录。'}</p>
      : block.type === 'bar' || block.type === 'filter'
        ? <Chart {...props} data={page.data} />
        : <Table {...props} data={page.data} />)}
    {page.data && <Pager offset={offset} size={pageSize} next={offset + pageSize < page.data.total ? offset + pageSize : null} setOffset={setOffset} />}
  </>;
}

function display(value: unknown) {
  if (value === null) return '空值';
  if (value === '') return '空字符串';
  return String(value);
}

const labels = new Map([
  ['normalized_value', '标准化后'], ['kept_row_id', '保留行 ID'], ['reason', '剔除原因'],
  ['record_count', '记录数'], ['nonempty_count', '非空数'], ['missing_rate', '缺失率'],
]);

function format(value: unknown, column: string) {
  if (column === 'missing_rate' && typeof value === 'number') return (value * 100).toFixed(2) + '%';
  return display(value);
}

type Results = BlockProps & { data: Rows };
function Table({ data, board, block, locked, change }: Results) {
  const fields = block.fields?.length ? block.fields : data.columns;
  const columns = fields.map(field => data.columns.indexOf(field));
  const sort = board.view.sorts?.[block.id];
  if (columns.includes(-1)) return <p role="alert">结果缺少字段 {fields.filter((_, index) => columns[index] < 0).join('、')}，请修订工作台。</p>;
  return <div className="ops-table-wrap wb-table" role="region" aria-label={block.title} tabIndex={0}>
    <table className="ops-table">
      <thead><tr>{fields.map(column => {
        const active = sort?.column === column;
        const label = board.columns.includes(column) ? column : labels.get(column) ?? column;
        return <th scope="col" key={column} aria-sort={active ? sort.desc ? 'descending' : 'ascending' : 'none'}>
          <button disabled={locked} title={column + ' · 排序'} onClick={() => change({
            sorts: { ...board.view.sorts, [block.id]: { column, desc: active && !sort.desc } },
          })}>
            {label}
            {active ? sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} /> : <ArrowUpDown size={13} />}
          </button>
        </th>;
      })}</tr></thead>
      <tbody>{data.rows.map((row, index) => <tr key={index}>
        {columns.map(at => {
          const column = data.columns[at];
          const value = row[at];
          const before = (block.ref === 'changes' || block.ref === 'removed') && column === board.params.field;
          const normalized = column === 'normalized_value' && !board.columns.includes(column);
          const empty = value === null || value === '';
          return <td key={column} data-column={column} className={empty ? 'wb-null' : normalized ? 'wb-normal' : undefined}>
            {column === 'reason' && block.ref === 'changes' && value === null ? '保留' : before && typeof value === 'string' && value.trim() !== value
              ? <mark title="高亮区域含首尾空格">{value}</mark>
              : board.columns.includes(column) ? display(value) : format(value, column)}
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}

function Chart({ board, block, data, locked, change }: Results) {
  const dimension = block.dimension ?? '';
  const measure = block.measure ?? '';
  const group = data.columns.indexOf(dimension);
  const at = data.columns.indexOf(measure);
  const context = board.params.group_by && block.ref === 'dataset'
    ? data.columns.filter(column => column !== measure && column !== dimension && labels.has(column))
    : [];
  const target = block.target;
  if (group < 0 || (block.type === 'bar' && at < 0)) return <p role="alert">图表字段与当前结果不一致，请修订工作台。</p>;
  const selected = target && board.view.filters?.[target];
  const choices = [...new Set(data.rows.map(row => row[group]))];
  const columns = board.view.charts?.[block.id] === 'column';
  const max = Math.max(1, ...data.rows.map(row => Number(row[at])));
  function select(value: unknown) {
    if (target) change(setFilter(board.view, target, dimension, value));
  }
  if (block.type === 'filter') return <div className="ops-actions">
    {choices.map((value, index) => <button key={index} className="ops-button" disabled={locked || !target}
      onClick={() => select(value)}>{display(value)}</button>)}
  </div>;
  return <>
    <div className="wb-toolbar">
      <span>{dimension === 'reason' ? '原因' : dimension} · {labels.get(measure) ?? measure}</span>
      {target && <span>点击查看明细</span>}
      <button className="ops-link" disabled={locked} onClick={() => change({
        charts: { ...board.view.charts, [block.id]: columns ? 'bar' : 'column' },
      })}>{columns ? '切换条形图' : '切换柱状图'}</button>
    </div>
    <div className={columns ? 'wb-bars wb-columns' : 'wb-bars'}>
      {data.rows.map((row, index) => {
        const value = row[group];
        const size = (Number(row[at]) / max) * 100 + '%';
        return <button key={index} aria-label={display(value)} disabled={locked || !target}
          aria-pressed={!!selected && selected.column === dimension && selected.value === (value === null ? null : String(value))}
          onClick={() => select(value)}>
          <span className="wb-category">{display(value)}
            {context.length > 0 && <small>{context.map(key => labels.get(key) + ' ' + format(row[data.columns.indexOf(key)], key)).join(' · ')}</small>}
          </span>
          <span className="wb-track"><span style={columns ? { height: size } : { width: size }} /></span>
          <b>{format(row[at], measure)}</b>
        </button>;
      })}
    </div>
  </>;
}
