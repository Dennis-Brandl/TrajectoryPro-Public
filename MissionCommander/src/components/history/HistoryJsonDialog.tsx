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
import { useEffect, useState } from 'react';
import { FileJson } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { runtimeHistory } from '@/lib/api/runtime-history';
import type { HistoryExportParams } from '@/lib/api/types';
import { STATE_CHIPS } from './HistoryFilters';
import { rangeJsonFileName } from './record/history-json';

// Same window as PurgeDialog's count preview: a typed date fires a change per keystroke.
const COUNT_DEBOUNCE_MS = 300;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Saves every history in a date/time range as one JSON file, for analysis tools. Opened from a
 * History list; it follows that list's filters (`filters`) and starts with its From/To. The dates
 * here are the dialog's own: changing them does not change the list behind it. An empty From or To
 * means no limit on that side.
 *
 * Download is a plain link to the export route, so the browser writes the file to disk as it
 * arrives and nothing that size is held in memory. Commander's API calls carry no extra headers
 * (only Mission XO sets them), so the session cookie is all the link needs.
 *
 * `workCenterName` names the work center in the "Also applied" line; a History tab leaves it out,
 * since the tab is that work center.
 */
export function HistoryJsonDialog({ filters, workCenterName, onClose }: {
  filters: HistoryExportParams; workCenterName?: string; onClose: () => void;
}) {
  const [from, setFrom] = useState(filters.from ?? '');
  const [to, setTo] = useState(filters.to ?? '');
  const [counts, setCounts] = useState<{ workflowRuns: number; schedulePasses: number } | null>(null);
  const [countLoading, setCountLoading] = useState(true);
  const [countFailed, setCountFailed] = useState(false);

  // datetime-local values sort as text, so a plain comparison orders them.
  const badRange = from !== '' && to !== '' && from > to;
  const params: HistoryExportParams = { ...filters, from: from === '' ? undefined : from, to: to === '' ? undefined : to };
  const paramsKey = JSON.stringify(params);

  // The count is recounted COUNT_DEBOUNCE_MS after the last change. `countLoading` goes true at
  // once, so Download is off for the whole wait and an older range's count never passes for the
  // new one (PurgeDialog's rule).
  useEffect(() => {
    setCountFailed(false);
    if (badRange) {
      setCounts(null);
      setCountLoading(false);
      return;
    }
    let cancelled = false;
    setCountLoading(true);
    const timer = setTimeout(() => {
      runtimeHistory.exportCount(params)
        .then((res) => { if (!cancelled) setCounts(res); })
        .catch(() => { if (!cancelled) { setCounts(null); setCountFailed(true); } })
        .finally(() => { if (!cancelled) setCountLoading(false); });
    }, COUNT_DEBOUNCE_MS);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramsKey, badRange]);

  const applied = [
    filters.state ? STATE_CHIPS.find((chip) => chip.value === filters.state)?.label : undefined,
    filters.search ? `name contains "${filters.search}"` : undefined,
    filters.orphans ? 'Deleted work centers' : undefined,
    filters.workCenterId && workCenterName ? `Work center: ${workCenterName}` : undefined,
  ].filter((part): part is string => part !== undefined);

  const total = counts ? counts.workflowRuns + counts.schedulePasses : 0;
  const runsText = counts ? plural(counts.workflowRuns, 'workflow run', 'workflow runs') : '';
  // A state filter leaves schedule passes out (a pass has no single result), so don't mention them.
  const savedText = counts && (filters.state
    ? `${runsText} will be saved.`
    : `${runsText} and ${plural(counts.schedulePasses, 'schedule pass', 'schedule passes')} will be saved.`);
  const ready = !badRange && !countLoading && counts !== null && total > 0;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Download history as JSON</DialogTitle>
          <DialogDescription>
            Saves every history that finished in this range into one file. Leave a date empty for no limit on that side.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-3">
          <div className="space-y-1">
            <Label htmlFor="history-json-from">From</Label>
            <Input id="history-json-from" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="history-json-to">To</Label>
            <Input id="history-json-to" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>

        {applied.length > 0 && (
          <p className="text-xs text-muted-foreground">{`Also applied: ${applied.join(' · ')}`}</p>
        )}

        <p className="text-sm" role="status">
          {badRange ? <span className="text-destructive">From must be before To</span>
            : countFailed ? <span className="text-destructive">Could not count the histories</span>
            : countLoading || counts === null ? <span className="text-muted-foreground">Counting…</span>
            : total === 0 ? 'Nothing in this range.'
            : savedText}
        </p>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          {ready ? (
            <a className={buttonVariants()} href={runtimeHistory.exportUrl(params)}
              download={rangeJsonFileName(params.from, params.to)} onClick={onClose}>
              <FileJson /> Download
            </a>
          ) : (
            <Button type="button" disabled><FileJson /> Download</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
