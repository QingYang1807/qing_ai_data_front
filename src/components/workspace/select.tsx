'use client';

import { Check, ChevronDown, Search } from 'lucide-react';
import { Autocomplete, Button, ComboBox, Input, Label, ListBox, ListBoxItem, Popover, SearchField, Select, SelectValue, useFilter } from 'react-aria-components';

export type Choice = { id: string; label: string; detail?: string; disabled?: boolean };

export function FieldSelect({
  label, options, placeholder, name, value, defaultValue, onChange, onOpenChange,
  disabled, required, autoFocus, searchable, hideLabel, loading, className,
}: {
  label: string; options: Choice[]; placeholder?: string; name?: string;
  value?: string | null; defaultValue?: string; onChange?: (value: string) => void;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean; required?: boolean; autoFocus?: boolean; searchable?: boolean;
  hideLabel?: boolean; loading?: boolean; className?: string;
}) {
  const { contains } = useFilter({ sensitivity: 'base' });
  const list = <ListBox className="ops-select-list" items={options}
    renderEmptyState={() => <span className="ops-select-empty">{loading ? '正在读取更多选项' : '没有匹配的选项'}</span>}>
    {renderChoice}
  </ListBox>;

  return <Select className={className ? 'ops-select ' + className : 'ops-select'}
    aria-label={hideLabel ? label : undefined} name={name} value={value} defaultValue={defaultValue}
    onChange={selection => onChange?.(selection === null ? '' : String(selection))}
    onOpenChange={onOpenChange} isRequired={required} isDisabled={disabled}
    placeholder={placeholder} disabledKeys={options.filter(item => item.disabled).map(item => item.id)}
    allowsEmptyCollection={searchable}>
    {!hideLabel && <Label className="ops-select-label">{label}</Label>}
    <Button className="ops-select-trigger" autoFocus={autoFocus}>
      <SelectValue<Choice> className="ops-select-value">
        {({ selectedItem, defaultChildren }) => selectedItem ?
          <span title={selectedItem.label}>{selectedItem.label}</span> : defaultChildren}
      </SelectValue>
      <ChevronDown size={15} aria-hidden="true" />
    </Button>
    <Popover className={'ops-select-popover' + (searchable ? ' ops-select-searchable' : '')}
      placement="bottom start" offset={5} containerPadding={12} maxHeight={320}>
      {searchable ? <Autocomplete filter={contains}>
        <SearchField className="ops-select-search" aria-label={'搜索' + label} autoFocus>
          <Search size={15} aria-hidden="true" />
          <Input placeholder={'搜索' + label} />
        </SearchField>
        {list}
      </Autocomplete> : list}
      {loading && <p className="ops-select-progress" role="status">正在载入更多选项…</p>}
    </Popover>
  </Select>;
}

export function FieldNameInput({ label, options, value, onChange }: {
  label: string; options: string[]; value: string; onChange: (value: string) => void;
}) {
  const { contains } = useFilter({ sensitivity: 'base' });
  return <ComboBox<Choice> className="ops-select" defaultItems={options.map(id => ({ id, label: id }))}
    defaultFilter={contains} inputValue={value} onInputChange={onChange}
    allowsCustomValue isRequired menuTrigger="focus">
    <Label className="ops-select-label">{label}</Label>
    <div className="ops-field-choice">
      <Input />
      <Button className="ops-field-choice-button" aria-label={'展开' + label}><ChevronDown size={15} aria-hidden="true" /></Button>
    </div>
    <Popover className="ops-select-popover" placement="bottom start" offset={5} containerPadding={12} maxHeight={320}>
      <ListBox<Choice> className="ops-select-list">{renderChoice}</ListBox>
    </Popover>
  </ComboBox>;
}

function renderChoice(item: Choice) {
  return <ListBoxItem className="ops-select-item" id={item.id} textValue={item.label}>
    {({ isSelected }) => <>
      <span className="ops-select-item-name">{item.label}</span>
      {item.detail && <span className="ops-select-item-detail">{item.detail}</span>}
      {isSelected && <Check size={15} aria-hidden="true" />}
    </>}
  </ListBoxItem>;
}
