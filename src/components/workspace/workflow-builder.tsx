'use client';

import { ArrowDown, Plus, Trash2 } from 'lucide-react';
import { type Operator } from './operators';
import { FieldSelect } from './select';

const tableInput = '$inputs.source';
const stepResult = (id: string) => '$nodes.' + id + '.dataset';

const forms = {
  'table.profile': [],
  'table.clean': ['trim', 'drop_null', 'deduplicate', 'quality'],
  'table.workflow': ['trim', 'drop_null', 'deduplicate', 'quality'],
  'table.snapshot': ['quality', 'schema_policy'],
  'table.deduplicate': ['key', 'priority'],
} as const;

type GuidedOperator = keyof typeof forms;
const isGuidedOperator = (id: string): id is GuidedOperator => Object.prototype.hasOwnProperty.call(forms, id);
type Params = {
  trim?: string[];
  drop_null?: string[];
  deduplicate?: boolean;
  quality?: { max_null_fraction?: number };
  schema_policy?: 'exact' | 'additive';
  key?: string;
  priority?: string;
};

type Step = { id: string; operator: string; input: string; params: Params };
export type WorkflowDraft = { name: string; steps: Step[]; result: string };

export const emptyWorkflow: WorkflowDraft = { name: '', steps: [], result: '' };

function operatorId(ref: string): string {
  return ref.split('@')[0];
}

export function operatorRef(operator: Operator): string {
  return operator.id + '@' + operator.version;
}

export function guidedOperator(operator: Operator): boolean {
  return operator.can_execute && operator.available && isGuidedOperator(operator.id);
}

function defaultParams(id: string): Params {
  if (id === 'table.clean' || id === 'table.workflow') return { deduplicate: true };
  return {};
}

export function cleaningDraft(operators: Operator[]): WorkflowDraft | null {
  const profile = operators.find(op => op.id === 'table.profile');
  const clean = operators.find(op => op.id === 'table.clean');
  if (!profile || !clean) return null;
  return { name: 'table-cleaning', result: 'clean', steps: [
    { id: 'profile', operator: operatorRef(profile), input: tableInput, params: {} },
    { id: 'clean', operator: operatorRef(clean), input: tableInput, params: { deduplicate: true } },
  ] };
}

export function workflowDefinition(draft: WorkflowDraft, operators: Operator[]) {
  const outputs: Record<string, string> = {};
  for (const step of draft.steps) {
    const operator = operators.find(item => operatorRef(item) === step.operator);
    for (const [port, contract] of Object.entries(operator?.outputs ?? {})) {
      if (port === 'profile' || (contract.required && contract.kind !== 'table')) {
        outputs[step.id + '_' + port] = '$nodes.' + step.id + '.' + port;
      }
    }
  }
  if (draft.result) outputs.dataset = stepResult(draft.result);
  return {
    name: draft.name.trim(), inputs: { source: { kind: 'table' } },
    nodes: draft.steps.map(step => ({
      id: step.id, operator: step.operator, inputs: { table: step.input }, params: step.params,
    })),
    outputs,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function guidedParams(value: unknown, id: GuidedOperator): value is Params {
  if (!isRecord(value)) return false;
  const keys: readonly string[] = forms[id];
  return Object.entries(value).every(([key, item]) => {
    if (!keys.includes(key)) return false;
    if (key === 'deduplicate') return typeof item === 'boolean';
    if (key === 'trim' || key === 'drop_null') {
      return Array.isArray(item) && item.every(column => typeof column === 'string' && !!column &&
        column === column.trim() && !/[,，\n]/.test(column));
    }
    if (key === 'quality') {
      return isRecord(item) && Object.keys(item).length === 1 && typeof item.max_null_fraction === 'number';
    }
    if (key === 'schema_policy') return item === 'exact' || item === 'additive';
    return typeof item === 'string';
  });
}

function canonical(value: unknown) {
  return JSON.stringify(value, (_key, item: unknown) =>
    isRecord(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
}

// Only open a definition in the form when it can round-trip without dropping any rules or outputs.
export function readWorkflowDraft(definition: unknown, operators: Operator[]): WorkflowDraft | null {
  if (!isRecord(definition) || typeof definition.name !== 'string' ||
      !Array.isArray(definition.nodes) || !isRecord(definition.outputs)) return null;
  const steps: Step[] = [];
  const { api_version, kind, parameters, policy, nodes, ...rest } = definition;
  if ((api_version !== undefined && api_version !== 'dataops/v1') ||
      (kind !== undefined && kind !== 'Pipeline') ||
      (parameters !== undefined && canonical(parameters) !== '{}') ||
      (policy !== undefined && canonical(policy) !== canonical({ require_quality_pass: true, publish_approval: 'required' }))) {
    return null;
  }
  if (!nodes.length || nodes.length > 10) return null;
  const normalizedNodes: unknown[] = [];
  for (const node of nodes) {
    if (!isRecord(node) || typeof node.id !== 'string' || typeof node.operator !== 'string' || !isRecord(node.inputs) ||
        typeof node.inputs.table !== 'string' || Object.keys(node.inputs).length !== 1 || steps.some(step => step.id === node.id)) {
      return null;
    }
    const id = operatorId(node.operator);
    if (!operators.some(op => operatorRef(op) === node.operator) || !isGuidedOperator(id)) return null;
    const { when, cache, timeout_seconds, max_attempts, ...base } = node;
    if ((when !== undefined && when !== true) || (cache !== undefined && cache !== false) ||
        (timeout_seconds !== undefined && timeout_seconds !== null) || (max_attempts !== undefined && max_attempts !== 3)) {
      return null;
    }
    const input = node.inputs.table;
    const params = node.params ?? {};
    if (!guidedParams(params, id) ||
        (input !== tableInput && !steps.some(step => stepResult(step.id) === input))) return null;
    steps.push({ id: node.id, operator: node.operator, input, params });
    normalizedNodes.push({ ...base, params });
  }
  const result = definition.outputs.dataset;
  const selected = steps.find(step => stepResult(step.id) === result);
  if (!selected || steps.some(step => step.input === stepResult(selected.id))) return null;
  const draft = { name: definition.name, steps, result: selected.id };
  return canonical(workflowDefinition(draft, operators)) === canonical({ ...rest, nodes: normalizedNodes }) ? draft : null;
}

export function WorkflowBuilder({ draft, operators, sourceOperators, columns, disabled, onChange }: {
  draft: WorkflowDraft; operators: Operator[]; sourceOperators?: Operator[]; columns: string[]; disabled: boolean;
  onChange: (draft: WorkflowDraft) => void;
}) {
  const workflow = cleaningDraft(operators);
  function setSteps(steps: Step[]) {
    const leaves = steps.filter(candidate => !steps.some(step => step.input === stepResult(candidate.id)));
    onChange({ ...draft, steps, result: leaves.some(step => step.id === draft.result) ? draft.result : (leaves.at(-1)?.id ?? '') });
  }

  function update(id: string, change: Partial<Step>) {
    setSteps(draft.steps.map(step => step.id === id ? { ...step, ...change } : step));
  }

  function add() {
    const operator = operators.find(item => item.id === 'table.clean') ?? operators.find(item => item.id === 'table.profile');
    if (!operator) return;
    const id = 'step-' + crypto.randomUUID().slice(0, 12);
    const previous = draft.steps.at(-1);
    const input = previous ? stepResult(previous.id) : tableInput;
    setSteps([...draft.steps, { id, operator: operatorRef(operator), input, params: defaultParams(operator.id) }]);
  }

  function remove(id: string) {
    setSteps(draft.steps.filter(step => step.id !== id));
  }

  const leaves = draft.steps.filter(candidate => !draft.steps.some(step => step.input === stepResult(candidate.id)));
  const stepTitle = (step: Step, index: number) =>
    (index + 1) + '. ' + (operators.find(item => operatorRef(item) === step.operator)?.title ?? step.operator);

  return <fieldset className="ops-workflow-builder" disabled={disabled}>
    <label>工作流名称<input value={draft.name} required maxLength={64} pattern="[A-Za-z][A-Za-z0-9_\-]{0,63}"
      placeholder="例如 company-cleaning" onChange={event => onChange({ ...draft, name: event.target.value })} />
      <small>使用英文字母开头，可包含数字、短横线和下划线。</small>
    </label>
    {!draft.steps.length && <div className="ops-workflow-start">
      <p>选择清洗模板，或添加第一步。</p>
      {workflow && <button type="button" className="ops-button" onClick={() => onChange({ ...workflow, name: draft.name || workflow.name })}>
        使用表格清洗模板
      </button>}
    </div>}
    <ol className="ops-workflow-steps">
      {draft.steps.map((step, index) => {
        const title = stepTitle(step, index);
        const catalog = (step.input === tableInput ? sourceOperators ?? operators : operators);
        const compatible = catalog.map(operatorRef);
        const invalid = !compatible.includes(step.operator);
        const used = draft.steps.some(other => other.input === stepResult(step.id));
        return <li key={step.id}>
          {index !== 0 && step.input === stepResult(draft.steps[index - 1].id) && <ArrowDown className="ops-workflow-arrow" size={15} aria-hidden="true" />}
          <section className="ops-workflow-step" aria-label={'步骤 ' + (index + 1)}>
            <div className="ops-workflow-step-heading">
              <h3>{title}</h3>
              <button className="ops-button ops-icon" type="button" aria-label={'移除步骤 ' + (index + 1)}
                disabled={used} title={used ? '请先更换下游步骤所使用的数据' : '移除步骤'}
                onClick={() => remove(step.id)}><Trash2 size={15} aria-hidden="true" /></button>
            </div>
            <div className="ops-form-grid">
              <FieldSelect label="处理方式" value={step.operator} disabled={disabled}
                options={operators.map(item => ({
                  id: operatorRef(item), label: item.title, disabled: operatorRef(item) !== step.operator && !compatible.includes(operatorRef(item)),
                }))}
                onChange={ref => update(step.id, { operator: ref, params: defaultParams(operatorId(ref)) })} />
              <FieldSelect label="本步骤使用的数据" value={step.input} disabled={disabled}
                options={[{ id: tableInput, label: '原始输入表格' },
                  ...draft.steps.slice(0, index).map((earlier, earlierIndex) => ({
                    id: stepResult(earlier.id), label: stepTitle(earlier, earlierIndex) + '的产物',
                  }))]} onChange={input => update(step.id, { input })} />
            </div>
            {invalid && <p className="ops-status-notice" role="status">当前输入与这一步的处理方式不兼容，请更换数据或处理方式。</p>}
            <StepFields key={step.operator} step={step} columns={columns} disabled={disabled} onChange={params => update(step.id, { params })} />
          </section>
        </li>;
      })}
    </ol>
    <div className="ops-actions">
      <button type="button" className="ops-button" disabled={draft.steps.length >= 10 || !workflow} onClick={add}>
        <Plus size={15} aria-hidden="true" />添加步骤
      </button>
    </div>
    {leaves.length > 1 && <FieldSelect label="最终产出表格" value={draft.result} disabled={disabled}
      options={leaves.map(step => ({ id: step.id, label: stepTitle(step, draft.steps.indexOf(step)) }))}
      onChange={result => onChange({ ...draft, result })} />}
  </fieldset>;
}

function StepFields({ step, columns, disabled, onChange }: {
  step: Step; columns: string[]; disabled: boolean; onChange: (params: Params) => void;
}) {
  const { params } = step;
  const id = operatorId(step.operator);
  if (id === 'table.profile') return null;
  if (id === 'table.deduplicate') {
    return <div className="ops-form-grid">
      <label>整数主键字段<input required value={params.key ?? ''} maxLength={256}
        onChange={event => onChange({ ...params, key: event.target.value })} /></label>
      <label>优先级字段<input required value={params.priority ?? ''} maxLength={256}
        onChange={event => onChange({ ...params, priority: event.target.value })} />
        <small>同一主键按优先级字段升序保留第一条记录。</small>
      </label>
    </div>;
  }
  const snapshot = id === 'table.snapshot';
  return <>
    {!snapshot && <>
      <label className="ops-checkbox"><input type="checkbox" checked={params.deduplicate ?? false}
        onChange={event => onChange({ ...params, deduplicate: event.target.checked })} />删除完全重复的记录</label>
      <div className="ops-form-grid">
        <ColumnSelection label="去除首尾空格的字段" columns={columns} values={params.trim ?? []}
          disabled={disabled} onChange={trim => onChange({ ...params, trim })} />
        <ColumnSelection label="必填字段" columns={columns} values={params.drop_null ?? []}
          help="缺少这些字段值的记录会从产物中剔除。" disabled={disabled}
          onChange={drop_null => onChange({ ...params, drop_null })} />
      </div>
    </>}
    <div className="ops-form-grid">
      {snapshot && <FieldSelect label="字段变更规则" value={params.schema_policy ?? 'exact'} disabled={disabled}
        options={[{ id: 'exact', label: '字段保持一致' }, { id: 'additive', label: '允许在末尾增加字段' }]}
        onChange={value => onChange({ ...params, schema_policy: value === 'additive' ? 'additive' : 'exact' })} />}
      <label>每列最大缺失率（%）<input type="number" min={0} max={100} step="any" placeholder="100"
        defaultValue={params.quality?.max_null_fraction !== undefined ? params.quality.max_null_fraction * 100 : ''}
        onChange={event => {
          const value = event.target.valueAsNumber;
          const next = { ...params };
          if (Number.isFinite(value)) next.quality = { max_null_fraction: value / 100 };
          else delete next.quality;
          onChange(next);
        }} />
        <small>填 0 要求无缺失，留空使用算子默认规则。</small>
      </label>
    </div>
  </>;
}

function ColumnSelection({ label, columns, values, help, disabled, onChange }: {
  label: string; columns: string[]; values: string[]; help?: string; disabled: boolean;
  onChange: (values: string[]) => void;
}) {
  const supported = columns.filter(column => column === column.trim() && !/[,，\n]/.test(column));
  if (!supported.length) {
    return <label>{label}<input defaultValue={values.join(', ')} placeholder="例如 name, city"
      onChange={event => onChange(event.target.value.split(/[,，\n]/).map(column => column.trim()).filter(Boolean))} />
      {help && <small>{help}</small>}
    </label>;
  }
  const options = [...new Set(supported)].filter(column => !values.includes(column));
  return <div className="ops-workflow-columns">
    <FieldSelect label={label} options={options.map(id => ({ id, label: id }))} searchable value={null}
      placeholder={options.length ? '选择要添加的字段' : '已选择所有可用字段'} disabled={disabled || !options.length}
      onChange={value => onChange([...values, value])} />
    {help && <small>{help}</small>}
    {!!values.length && <ul aria-label={label + '已选'}>
      {values.map((column, index) => <li key={index}>
        <button className="ops-button" type="button" aria-label={'移除字段 ' + column}
          onClick={() => onChange(values.filter((_, position) => position !== index))}>
          <span>{column}</span><span aria-hidden="true">×</span>
        </button>
      </li>)}
    </ul>}
  </div>;
}
