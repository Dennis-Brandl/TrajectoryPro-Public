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

import type { StageName } from '../job/run.ts';
import { nameKey, newActionParams, normaliseName, placeValues } from '../stages/parameters.ts';
import type { DraftAction, DraftStep, JobResult, SectionClass, StepMark } from '../types.ts';

/** What the author changed in the review. Kept apart from the stage results, keyed to what each change is about. */
export interface Edits {
  /** section id -> class. Used when the job is read again from the classify stage. */
  sectionClass: Record<string, SectionClass>;
  /** step id -> the action it should call */
  stepAction: Record<string, string>;
  /** a new action's name -> its new name */
  actionRename: Record<string, string>;
  /** a new action's name -> the action it becomes part of */
  actionMerge: Record<string, string>;
  /** names of found resources the author does not want */
  resourcesDropped: string[];
}
/** An edit that cannot be made. The message is a sentence for the author. */
export class EditError extends Error {}

export const EMPTY_EDITS: Edits = { sectionClass: {}, stepAction: {}, actionRename: {}, actionMerge: {}, resourcesDropped: [] };

const CLASSES: readonly string[] = ['procedure', 'equipment', 'rules', 'background'];
const GROUPS = ['sectionClass', 'stepAction', 'actionRename', 'actionMerge', 'resourcesDropped'];

export function parseEdits(value: unknown): Edits {
  const bad = (): never => { throw new EditError('Not a valid set of edits.'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return bad();
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some((k) => !GROUPS.includes(k))) return bad();
  const record = (x: unknown, ok: (s: string) => boolean = () => true): Record<string, string> => {
    if (x === undefined) return {};
    if (!x || typeof x !== 'object' || Array.isArray(x)) return bad();
    for (const s of Object.values(x)) if (typeof s !== 'string' || !ok(s)) return bad();
    return { ...(x as Record<string, string>) };
  };
  const dropped = v.resourcesDropped ?? [];
  if (!Array.isArray(dropped) || dropped.some((s) => typeof s !== 'string')) return bad();
  return {
    sectionClass: record(v.sectionClass, (s) => CLASSES.includes(s)) as Record<string, SectionClass>,
    stepAction: record(v.stepAction), actionRename: record(v.actionRename), actionMerge: record(v.actionMerge),
    resourcesDropped: [...(dropped as string[])],
  };
}

/** The stages whose results each group of edits changes. Running one of them again makes those edits meaningless. */
const REGENERATED_BY: Record<Exclude<keyof Edits, 'sectionClass'>, StageName[]> = {
  stepAction: ['extract', 'classify', 'steps', 'structure', 'actions'],
  actionRename: ['extract', 'classify', 'steps', 'structure', 'actions'],
  actionMerge: ['extract', 'classify', 'steps', 'structure', 'actions'],
  resourcesDropped: ['extract', 'classify', 'steps', 'structure', 'actions', 'resources'],
};
const size = (group: Record<string, string> | string[]): number => (Array.isArray(group) ? group.length : Object.keys(group).length);

/** How many of the author's changes a re-run from this stage discards. */
export function editsLostBy(edits: Edits, from: StageName): number {
  let n = from === 'extract' ? size(edits.sectionClass) : 0;
  for (const [group, stages] of Object.entries(REGENERATED_BY)) if (stages.includes(from)) n += size(edits[group as keyof Edits] as string[]);
  return n;
}

/** The edits that still mean something after a re-run from this stage. */
export function keepEditsFor(edits: Edits, from: StageName): Edits {
  const lost = (group: Exclude<keyof Edits, 'sectionClass'>): boolean => REGENERATED_BY[group].includes(from);
  return {
    sectionClass: from === 'extract' ? {} : { ...edits.sectionClass },
    stepAction: lost('stepAction') ? {} : { ...edits.stepAction },
    actionRename: lost('actionRename') ? {} : { ...edits.actionRename },
    actionMerge: lost('actionMerge') ? {} : { ...edits.actionMerge },
    resourcesDropped: lost('resourcesDropped') ? [] : [...edits.resourcesDropped],
  };
}

/**
 * The edits as they are stored: every action named by the name Buzz first gave it. The author names an action
 * by what the screen shows, which is the name after the renames saved so far (`prev`), written with or without
 * the characters a name cannot hold. Stored this way, an edit still means the same action after a later rename.
 * A name that is no action is left as it is.
 */
export function canonicalEdits(result: JobResult, prev: Edits, next: Edits): Edits {
  const first = new Map(result.actions.map((a) => [nameKey(a.name), a.name]));
  const shown = new Map<string, string>();
  for (const [from, to] of Object.entries(prev.actionRename)) {
    const name = first.get(nameKey(from));
    if (name !== undefined) shown.set(nameKey(normaliseName(to)), name);
  }
  const firstName = (name: string): string => shown.get(nameKey(normaliseName(name))) ?? shown.get(nameKey(name)) ?? first.get(nameKey(name)) ?? name;
  const actionRename: Record<string, string> = {};
  for (const [from, to] of Object.entries(next.actionRename)) actionRename[firstName(from)] = to;
  return {
    sectionClass: { ...next.sectionClass },
    stepAction: Object.fromEntries(Object.entries(next.stepAction).map(([stepId, name]) => [stepId, firstName(name)])),
    actionRename,
    actionMerge: Object.fromEntries(Object.entries(next.actionMerge).map(([from, into]) => [firstName(from), firstName(into)])),
    resourcesDropped: [...next.resourcesDropped],
  };
}

/**
 * The job's result with the author's changes made. Pure: the argument is not changed. A change about a step,
 * action or resource that is no longer in the result is ignored; a change that cannot be made (a name already
 * in use, an existing action renamed) throws with a sentence for the author.
 */
export function applyEdits(result: JobResult, edits: Edits): JobResult {
  const byKey = new Map(result.actions.map((a) => [nameKey(a.name), a]));
  // The author sees the new names, so a name in any edit may be the new one. Work is done in the original names.
  const renames = new Map<string, string>();
  for (const [from, to] of Object.entries(edits.actionRename)) {
    const action = byKey.get(nameKey(from));
    if (!action) continue;
    if (!action.isNew) throw new EditError('Only a new action can be renamed.');
    const name = normaliseName(to);
    if (to.trim() === '' || name === '') throw new EditError('An action needs a name.');
    renames.set(nameKey(action.name), name);
  }
  const original = (name: string): string => {
    for (const [fromKey, to] of renames) if (nameKey(to) === nameKey(name)) return fromKey;
    return nameKey(name);
  };
  for (const [fromKey, to] of renames) {
    // A new name may be neither the name another action has now nor the one it started with: a name always means one action.
    const clash = result.actions.find((a) => nameKey(a.name) !== fromKey && (nameKey(renames.get(nameKey(a.name)) ?? a.name) === nameKey(to) || nameKey(a.name) === nameKey(to)));
    if (clash) throw new EditError(`"${renames.get(nameKey(clash.name)) ?? clash.name}" is already an action.`);
  }

  const actionOfStep = new Map(result.assignments.map((a) => [a.stepId, nameKey(a.actionName)]));
  const touched = new Set<string>();
  const chosen = new Set<string>();
  const mergedInto = new Map<string, string>();
  for (const [from, into] of Object.entries(edits.actionMerge)) {
    const a = byKey.get(original(from));
    const b = byKey.get(original(into));
    if (!a || !b || a === b) continue;
    if (!a.isNew) throw new EditError('Only a new action can be merged into another.');
    const aKey = nameKey(a.name);
    const bKey = nameKey(b.name);
    for (const [stepId, key] of actionOfStep) if (key === aKey) actionOfStep.set(stepId, bKey);
    mergedInto.set(aKey, bKey);
    touched.add(aKey).add(bKey);
  }
  /** Where a step sent to this action ends up, once merges are followed. */
  const afterMerges = (key: string): string => {
    const seen = new Set<string>();
    while (mergedInto.has(key) && !seen.has(key)) { seen.add(key); key = mergedInto.get(key)!; }
    return key;
  };
  for (const [stepId, name] of Object.entries(edits.stepAction)) {
    const target = byKey.get(afterMerges(original(name)));
    const now = actionOfStep.get(stepId);
    if (!target || now === undefined) continue;
    const key = nameKey(target.name);
    chosen.add(stepId);
    if (key === now) continue;
    actionOfStep.set(stepId, key);
    touched.add(now).add(key);
  }

  const allSteps = result.procedures.flatMap((p) => p.steps);
  const stepsOf = (key: string): DraftStep[] => allSteps.filter((s) => actionOfStep.get(s.id) === key);
  const actions: DraftAction[] = [];
  for (const a of result.actions) {
    const key = nameKey(a.name);
    const steps = stepsOf(key);
    if (a.isNew && steps.length === 0) continue;
    const name = renames.get(key) ?? a.name;
    if (a.isNew && touched.has(key)) {
      const { inputs, outputs, review } = newActionParams(steps);
      const marks = a.marks.filter((m) => m !== 'review_params');
      actions.push({ ...a, name, inputs, outputs, marks: review ? [...marks, 'review_params'] : marks });
    } else {
      actions.push({ ...a, name, inputs: a.inputs.map((p) => ({ ...p })), outputs: a.outputs.map((p) => ({ ...p })), marks: [...a.marks] });
    }
  }
  const finalByKey = new Map(result.actions.map((a) => [nameKey(a.name), actions.find((x) => x.name === (renames.get(nameKey(a.name)) ?? a.name))]));

  const procedures = result.procedures.map((p) => ({
    ...p, relations: p.relations.map((r) => ({ ...r })),
    steps: p.steps.map((s) => {
      const action = finalByKey.get(actionOfStep.get(s.id) ?? '');
      let marks: StepMark[] = s.marks.filter((m) => m !== 'not_placed' && !(m === 'new_action' && chosen.has(s.id)));
      if (action && placeValues(s, action).notPlaced.length > 0) marks = [...marks, 'not_placed'];
      return { ...s, materials: s.materials.map((m) => ({ ...m })), values: s.values.map((x) => ({ ...x })), marks };
    }),
  }));
  const dropped = new Set(edits.resourcesDropped);
  return {
    ...result,
    procedures, actions,
    assignments: result.assignments.map((a) => ({ stepId: a.stepId, actionName: finalByKey.get(actionOfStep.get(a.stepId)!)?.name ?? a.actionName })),
    resources: result.resources.filter((r) => !dropped.has(r.name)).map((r) => ({ ...r })),
  };
}
