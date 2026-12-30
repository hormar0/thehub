import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { inputCls } from './ui';

type EmployerOption = { id: string; name: string; code?: string; kind: 'entity' | 'customer' };

export default function EmployerSelect({ company, entityId, onChange }: {
  company: string;
  entityId?: string;
  onChange: (company: string, entityId: string) => void;
}) {
  const [options, setOptions] = useState<EmployerOption[]>([]);
  const [selection, setSelection] = useState(entityId ? `entity:${entityId}` : '');
  useEffect(() => setSelection(entityId ? `entity:${entityId}` : ''), [entityId]);
  useEffect(() => {
    let active = true;
    Promise.all([api<any[]>('/entities'), api<any[]>('/customers')]).then(([entities, customers]) => {
      if (!active) return;
      setOptions([
        ...(entities || []).map(entity => ({ id: entity.id, name: entity.name, code: entity.code, kind: 'entity' as const })),
        ...(customers || []).map(customer => ({ id: customer.id, name: customer.name, code: customer.industry || customer.country, kind: 'customer' as const })),
      ]);
    }).catch(() => { if (active) setOptions([]); });
    return () => { active = false; };
  }, []);
  return (
    <div className="grid min-w-0 gap-2 sm:grid-cols-2">
      <select aria-label="Employer company or entity" value={selection} onChange={event => {
        const value = event.target.value;
        setSelection(value);
        if (!value) {
          onChange(company, '');
          return;
        }
        const [kind, ...idParts] = value.split(':');
        const id = idParts.join(':');
        const option = options.find(row => row.kind === kind && row.id === id);
        onChange(option?.name || company, kind === 'entity' ? id : '');
      }} className={inputCls + ' min-w-0 py-1.5 text-xs'}>
        <option value="">— type a new employer below —</option>
        <optgroup label="Entities">{options.filter(option => option.kind === 'entity').map(option => <option key={`entity:${option.id}`} value={`entity:${option.id}`}>{option.name}{option.code ? ` · ${option.code}` : ''}</option>)}</optgroup>
        <optgroup label="Customer companies">{options.filter(option => option.kind === 'customer').map(option => <option key={`customer:${option.id}`} value={`customer:${option.id}`}>{option.name}{option.code ? ` · ${option.code}` : ''}</option>)}</optgroup>
      </select>
      <input aria-label="Employer company" value={company || ''} placeholder="Employer / payroll company" onChange={event => { setSelection(''); onChange(event.target.value, ''); }} className={inputCls + ' min-w-0 py-1.5 text-xs'} />
    </div>
  );
}
