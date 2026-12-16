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

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Diagnosis, Finding } from '@/lib/api/types';

const when = (iso: string): string => new Date(iso).toLocaleString();

function FindingView({ finding: f, onOpenRun, buttonClassName }: {
  finding: Finding; onOpenRun?: (id: string) => void; buttonClassName?: string;
}) {
  return (
    <div className="space-y-1.5 break-words">
      <p className="font-medium">{f.title}</p>
      {(f.since || f.until) && (
        <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          {f.since && <span>{`Since ${when(f.since)}`}</span>}
          {f.until && <span>{`Until ${when(f.until)}`}</span>}
        </p>
      )}
      {f.details.map((d) => <p key={d}>{d}</p>)}
      {f.values.length > 0 && (
        <div className="text-xs">
          <div className="text-muted-foreground">Values at the last check</div>
          <dl className="mt-0.5 space-y-0.5">
            {f.values.map((v) => (
              <div key={v.name} className="flex gap-2">
                <dt className="text-muted-foreground">{v.name}</dt>
                <dd className="min-w-0 break-all">{v.value === '' ? '(empty)' : v.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {f.errorText && (
        <div className="text-xs">
          <div className="text-muted-foreground">Original message</div>
          <p className="mt-0.5 whitespace-pre-wrap break-all font-mono">{f.errorText}</p>
        </div>
      )}
      {f.suggestions.length > 0 && (
        <div>
          <div className="text-xs text-muted-foreground">What you can do</div>
          <ul className="list-disc pl-5">{f.suggestions.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
      )}
      {onOpenRun && f.runs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {f.runs.map((r) => (
            <Button key={r.id} type="button" variant="outline" size="sm" className={buttonClassName} onClick={() => onOpenRun(r.id)}>{`Open ${r.label}`}</Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Why a run or step waits or failed. Asks when it opens and on Check again, never by itself:
 *  an answer may have asked an action server. Give it a `key` per run or step. */
export function WhyPanel({ load, onOpenRun, onClose, buttonClassName }: {
  load: () => Promise<Diagnosis>; onOpenRun?: (id: string) => void; onClose: () => void;
  /** Mission XO makes them larger on a phone or tablet. */
  buttonClassName?: string;
}) {
  const [answer, setAnswer] = useState<Diagnosis | null>(null);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const request = useRef(0);

  const check = useCallback(async () => {
    const mine = ++request.current;
    setChecking(true);
    try {
      const next = await loadRef.current();
      if (mine === request.current) { setAnswer(next); setFailed(false); }
    } catch {
      if (mine === request.current) { setAnswer(null); setFailed(true); }
    } finally {
      if (mine === request.current) setChecking(false);
    }
  }, []);
  useEffect(() => {
    void check();
    return () => { request.current += 1; }; // an answer for a closed panel is dropped
  }, [check]);

  return (
    <div className="w-full space-y-3 rounded border border-border bg-muted/40 p-3 text-sm">
      <div role="status" className="space-y-3">
        {checking && !answer && <p className="text-muted-foreground">Checking…</p>}
        {failed && !checking && <p className="text-destructive">Could not work this out. Try again.</p>}
        {answer?.findings.length === 0 && <p>There is nothing to explain: the run completed.</p>}
        {answer?.findings.map((f, i) => (
          <FindingView key={`${f.code}:${f.stepInstanceId ?? 'run'}:${i}`} finding={f} onOpenRun={onOpenRun} buttonClassName={buttonClassName} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" className={buttonClassName} disabled={checking} onClick={() => void check()}>Check again</Button>
        <Button type="button" variant="ghost" size="sm" className={buttonClassName} onClick={onClose}>Close</Button>
        {answer && <span className="text-xs text-muted-foreground">{`Checked ${when(answer.checkedAt)}`}</span>}
      </div>
    </div>
  );
}
