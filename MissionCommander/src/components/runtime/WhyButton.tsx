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

import { Button } from '@/components/ui/button';

/** Opens the explanation of a run or a step. Reading only, so it needs no command rights. */
export function WhyButton({ label, open, onToggle, className }: {
  label: string; open: boolean; onToggle: () => void; className?: string;
}) {
  return (
    <Button type="button" variant="outline" size="sm" className={className}
      aria-label={`Why? ${label}`} aria-expanded={open}
      title="What is this waiting on, or why did it fail?" onClick={onToggle}>
      Why?
    </Button>
  );
}
