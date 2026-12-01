'use client';

import { Plus, Trash2 } from 'lucide-react';

type Mapping = { id: string; from: string; to: string };
export type FieldRule = {
  id: string;
  column: string;
  trim: boolean;
  casing: '' | 'lower' | 'upper';
  fillEnabled: boolean;
  fill: string;
  mappings: Mapping[];
};

export function newFieldRule(): FieldRule {
  return { id: crypto.randomUUID(), column: '', trim: true, casing: '', fillEnabled: false, fill: '', mappings: [] };
}

export function FieldRules({ rules, columns, onChange }: {
  rules: FieldRule[]; columns: string[]; onChange: (value: FieldRule[]) => void;
}) {
  function update(id: string, patch: Partial<FieldRule>) {
    onChange(rules.map(rule => rule.id === id ? { ...rule, ...patch } : rule));
  }

  return <div className="ops-field-rules">
    <datalist id="dataops-field-names">{columns.map(column => <option key={column} value={column} />)}</datalist>
    {rules.map((rule, index) => <fieldset key={rule.id} className="ops-fieldset">
      <legend>字段 {index + 1}</legend>
      <div className="ops-form-grid">
        <label>字段名称<input value={rule.column} list="dataops-field-names" required
          onChange={event => update(rule.id, { column: event.target.value })} /></label>
        <label>大小写<select value={rule.casing}
          onChange={event => update(rule.id, { casing: event.target.value as FieldRule['casing'] })}>
          <option value="">保留原样</option><option value="lower">转为小写</option><option value="upper">转为大写</option>
        </select></label>
      </div>
      <div className="ops-actions">
        <label className="ops-checkbox"><input type="checkbox" checked={rule.trim} onChange={event => update(rule.id, { trim: event.target.checked })} />去除首尾空格</label>
        <label className="ops-checkbox"><input type="checkbox" checked={rule.fillEnabled}
          onChange={event => update(rule.id, { fillEnabled: event.target.checked })} />填补缺失值</label>
      </div>
      {rule.fillEnabled && <label>填充值<input value={rule.fill}
        onChange={event => update(rule.id, { fill: event.target.value })} /></label>}
      {rule.mappings.map((item, mappingIndex) => <div className="ops-mapping" key={item.id}>
        <label>原值 {mappingIndex + 1}<input value={item.from} onChange={event => update(rule.id, {
          mappings: rule.mappings.map(row => row.id === item.id ? { ...row, from: event.target.value } : row),
        })} /></label>
        <label>替换为<input value={item.to} onChange={event => update(rule.id, {
          mappings: rule.mappings.map(row => row.id === item.id ? { ...row, to: event.target.value } : row),
        })} /></label>
        <button className="ops-button ops-icon" type="button" aria-label={'移除映射 ' + (mappingIndex + 1)}
          onClick={() => update(rule.id, { mappings: rule.mappings.filter(row => row.id !== item.id) })}>
          <Trash2 size={15} aria-hidden="true" /></button>
      </div>)}
      <div className="ops-actions">
        <button className="ops-button" type="button" onClick={() => update(rule.id, {
          mappings: [...rule.mappings, { id: crypto.randomUUID(), from: '', to: '' }],
        })}>添加精确映射</button>
        <button className="ops-button ops-danger" type="button"
          onClick={() => onChange(rules.filter(item => item.id !== rule.id))}>移除字段</button>
      </div>
    </fieldset>)}
    <button className="ops-button ops-fit" type="button" onClick={() => onChange([...rules, newFieldRule()])}>
      <Plus size={15} aria-hidden="true" />添加字段规则
    </button>
  </div>;
}
