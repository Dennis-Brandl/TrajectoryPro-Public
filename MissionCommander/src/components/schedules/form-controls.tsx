// Copyright 2026 Dennis L. Brandl
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

// Small controls the Master Schedule editor shares. A native <select> is used where the options are a
// short fixed list: it is keyboard-complete and reads well for screen readers.

export const SELECT_CLASS =
  'h-9 rounded-md border border-input bg-background px-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(SELECT_CLASS, className)} {...props} />;
}

/** A whole-number field that lets the box be empty while typing; it reports only valid numbers. */
export function NumField({ label, value, onChange, min = 1, max, className }: {
  label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; className?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText((t) => (Number(t) === value ? t : String(value))); }, [value]);
  return (
    <Input type="number" aria-label={label} className={cn('w-20', className)} min={min} max={max} value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== '' && Number.isInteger(n) && n >= min && (max === undefined || n <= max)) onChange(n);
      }} />
  );
}

const WAIT_UNITS = [['seconds', 1], ['minutes', 60], ['hours', 3600]] as const;
/** The largest unit the value divides into, so a stored 120 reads back as 2 minutes. */
const unitFor = (seconds: number) => (seconds > 0 && seconds % 3600 === 0 ? 3600 : seconds > 0 && seconds % 60 === 0 ? 60 : 1);

/** An Offset or Delay: a whole number and a unit, reported in seconds. Empty means 0. */
export function WaitField({ label, hint, seconds, onChange }: {
  label: string; hint: string; seconds: number; onChange: (seconds: number) => void;
}) {
  const [unit, setUnit] = useState<number>(() => unitFor(seconds));
  const [text, setText] = useState(seconds === 0 ? '' : String(seconds / unit));
  useEffect(() => {
    setText((t) => (Math.round(Number(t) * unit) === seconds ? t : seconds === 0 ? '' : String(seconds / unit)));
  }, [seconds, unit]);
  const n = Number(text);
  const invalid = text !== '' && !(Number.isInteger(n) && n >= 0);
  return (
    <div role="group" aria-label={label} className="space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="flex items-center gap-2">
        <Input type="number" aria-label={`${label} amount`} aria-invalid={invalid || undefined} className="w-20" min={0} step={1} placeholder="0" value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value === '') onChange(0);
            else if (Number.isInteger(n) && n >= 0) onChange(n * unit);
          }} />
        <NativeSelect aria-label={`${label} unit`} value={unit}
          onChange={(e) => { const u = Number(e.target.value); setUnit(u); if (text !== '' && Number.isInteger(Number(text))) onChange(Number(text) * u); }}>
          {WAIT_UNITS.map(([name, u]) => <option key={u} value={u}>{name}</option>)}
        </NativeSelect>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </div>
      {invalid && (
        <p className="text-xs text-destructive">Use a whole number of {WAIT_UNITS.find(([, u]) => u === unit)![0]}, 0 or more.</p>
      )}
    </div>
  );
}

/** A radio with its label beside it. */
export function RadioRow({ name, label, checked, onSelect, children }: {
  name: string; label: string; checked: boolean; onSelect: () => void; children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name={name} checked={checked} onChange={onSelect} />
        {label}
      </label>
      {children}
    </div>
  );
}
