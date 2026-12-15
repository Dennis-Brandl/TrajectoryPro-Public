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

export type SectionClass = 'procedure' | 'equipment' | 'rules' | 'background';
export interface Paragraph { id: string; page: number; text: string; fromTable: boolean }
export interface Section { id: string; heading: string; paragraphs: Paragraph[]; class?: SectionClass }
export interface SetAside { kind: 'table' | 'figure'; page: number; note: string }
export interface ExtractedDocument { fileName: string; pageCount: number; sections: Section[]; setAside: SetAside[] }

/** `value` is kept exactly as the document wrote it. */
export interface StepValue { kind: ValueKind; name: string; value: string }
export type ValueKind = 'Material' | 'Amount' | 'TargetTemperature' | 'Duration' | 'Rate' | 'Speed'
  | 'Pressure' | 'Destination' | 'EndCondition' | 'Other';
export interface DraftStep {
  id: string; procedureId: string; paragraphId: string; order: number;
  sourceQuote: string; verb: string; label: string; equipment: string;
  materials: { name: string; amount: string }[];
  values: StepValue[];
  endCondition: string; precondition: string;
  marks: StepMark[];
}
export type StepMark = 'check_wording' | 'not_placed' | 'new_action' | 'extract_failed';

export type Relation =
  | { kind: 'parallel'; stepId: string; withStepId: string }
  | { kind: 'decision'; beforeStepId: string; question: string; optional: boolean };
export interface Procedure {
  id: string; name: string; sectionIds: string[]; steps: DraftStep[];
  relations: Relation[]; structureNotResolved: boolean;
}

export interface ActionParam { name: string; kind: ValueKind; description: string }
export interface DraftAction {
  name: string; description: string; isNew: boolean;
  /** An existing library's name, or the job's new library name. */
  library: string;
  /** The oid of an existing action, when the caller knows it. */
  oid?: string;
  inputs: ActionParam[]; outputs: ActionParam[]; marks: ('renamed' | 'review_params')[];
}
export interface Assignment { stepId: string; actionName: string }

export type ResourceRule = 'binary exclusive use' | 'binary shared use with pool limits' | 'countable use with pool limits';
export interface DraftResource { name: string; rule: ResourceRule; limit?: number; sourceQuote: string; page: number }

export interface ExistingAction { library: string; name: string; description: string; inputs: string[]; outputs: string[]; oid?: string }
export interface JobInput {
  pdfPath: string; draftName: string; existingActions: ExistingAction[];
  /** The document's own name, when `pdfPath` is only where an upload was put. */
  fileName?: string;
  /** Who started the job. Left out by the command line. */
  owner?: { userId: string; userName: string; teamId: string; libraryId: string };
}
export interface Failure { stage: string; pieceId: string; reason: string }
export interface JobResult {
  document: ExtractedDocument; procedures: Procedure[]; actions: DraftAction[];
  assignments: Assignment[]; resources: DraftResource[]; failures: Failure[];
  timings: Record<string, number>;
}
