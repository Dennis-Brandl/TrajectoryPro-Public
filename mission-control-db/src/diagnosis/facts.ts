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

// The facts behind Commander's Why? button (spec 2026-12-15), read once per click. Reads only.
import { eq, inArray } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { role, stepInstance, workflowInstance } from '../db/schema/index.js';
import { listControlEvents, type ControlEventView } from '../dao/control-events.js';
import {
  getRuntimeWorkflowLive, listAssignmentCandidates,
  type AssignmentCandidate, type PilotLiveArmedGate, type RuntimeLiveStep, type RuntimeWorkflowSummary,
} from '../dao/runtime-workflows.js';
import {
  listInstanceResources, type SharedResourceView, type SharedResourceWaiter, type WorkflowResourceView,
} from '../dao/shared-state.js';
import { projectSpec, type DiagramSpec } from '../dao/workflow-diagram.js';
import { resolveStepAllowedRoles } from '../runtime/assignments.js';
import type { Schema } from '../db/client.js';

type Db = PgDatabase<any, Schema>;

export type StepFacts = RuntimeLiveStep & {
  nodeOid: string;
  /** The engine has an action instance on a server for this step. */
  actionDispatched: boolean;
  /** Roles that may do the step now; empty = any member. Only for offered or claimed steps. */
  allowedRoleNames: string[];
  candidates: AssignmentCandidate[];
  /** Input values the engine last resolved for the step. */
  snapshotInputs: Record<string, string>;
  armedGate: PilotLiveArmedGate | null;
  envWaits: { resource: SharedResourceView; waiter: SharedResourceWaiter; ahead: number }[];
  ownWaits: WorkflowResourceView[];
};

export type RunFacts = {
  summary: RuntimeWorkflowSummary;
  updatedAt: Date;
  /** The latest row of each step: a loop's earlier passes are not what the user is asking about. */
  steps: StepFacts[];
  /** The rows a later pass of a loop has replaced. They can still be on the user's screen. */
  earlier: RuntimeLiveStep[];
  /** Display names of every step in the recipe, by step oid. */
  stepNames: Record<string, string>;
  connections: { from: string; to: string }[];
  waitAll: Record<string, { expected: string[]; completed: string[] }>;
  childActive: Record<string, string>;
  controlEvents: ControlEventView[];
  /** Steps that finished during a pause: what follows them starts on Resume. */
  deferredRouting: string[];
  /** Failures recorded during a pause, by step oid: the engine acts on them on Resume. */
  deferredFailures: Record<string, string>;
};

type EngineStateShape = {
  waitAll?: RunFacts['waitAll']; childActive?: RunFacts['childActive'];
  armedGates?: Record<string, PilotLiveArmedGate>;
  stepSnapshots?: Record<string, { inputParameters?: Record<string, string> }>;
  deferredRouting?: string[]; deferredFailures?: { stepOid: string; message: string }[];
} | null;

export async function loadRunFacts(db: Db, instanceId: string): Promise<RunFacts | undefined> {
  const [inst] = await db.select({
    workflowId: workflowInstance.workflowId, specJsonb: workflowInstance.specJsonb,
    engineState: workflowInstance.engineState, updatedAt: workflowInstance.updatedAt,
  }).from(workflowInstance).where(eq(workflowInstance.id, instanceId));
  const live = inst ? await getRuntimeWorkflowLive(db, instanceId) : undefined;
  if (!inst || !live) return undefined;

  const rows = await db.select({
    id: stepInstance.id, stepOid: stepInstance.stepOid, nodeOid: stepInstance.nodeOid,
    orderIndex: stepInstance.orderIndex, createdAt: stepInstance.createdAt, actionInstanceId: stepInstance.actionInstanceId,
  }).from(stepInstance).where(eq(stepInstance.workflowInstanceId, instanceId));
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const prev = latest.get(r.stepOid);
    const newer = !prev || (r.orderIndex ?? -1) > (prev.orderIndex ?? -1)
      || ((r.orderIndex ?? -1) === (prev.orderIndex ?? -1) && r.createdAt > prev.createdAt);
    if (newer) latest.set(r.stepOid, r);
  }

  const state = inst.engineState as EngineStateShape;
  const resources = await listInstanceResources(db, instanceId);
  const steps: StepFacts[] = [];
  const earlier: RuntimeLiveStep[] = [];
  for (const s of live.steps) {
    const row = latest.get(s.stepOid);
    if (!row || row.id !== s.id) { earlier.push(s); continue; }
    let allowedRoleNames: string[] = [];
    let candidates: AssignmentCandidate[] = [];
    if (s.assignment) {
      const ids = await resolveStepAllowedRoles(db, { workflowId: inst.workflowId, specJsonb: inst.specJsonb, recipeNodeOid: row.nodeOid });
      if (ids.length > 0) {
        allowedRoleNames = (await db.select({ name: role.name }).from(role).where(inArray(role.id, ids)))
          .map((r) => r.name).sort((a, b) => a.localeCompare(b));
      }
      candidates = (await listAssignmentCandidates(db, s.assignment.id))?.candidates ?? [];
    }
    const envWaits: StepFacts['envWaits'] = [];
    for (const resource of resources?.environment ?? []) {
      const queue = resource.waiters.filter((w) => !w.granted);
      const at = queue.findIndex((w) => w.instanceId === instanceId && w.stepOid === s.stepOid);
      if (at < 0) continue;
      const waiter = queue[at]!;
      envWaits.push({ resource, waiter, ahead: queue.slice(0, at).filter((w) => w.kind === waiter.kind).length });
    }
    steps.push({
      ...s, nodeOid: row.nodeOid, actionDispatched: row.actionInstanceId !== null,
      allowedRoleNames, candidates, envWaits,
      ownWaits: (resources?.workflow ?? []).filter((r) => r.queuedSteps.some((q) => q.stepOid === s.stepOid)),
      snapshotInputs: state?.stepSnapshots?.[s.stepOid]?.inputParameters ?? {},
      armedGate: state?.armedGates?.[s.stepOid] ?? null,
    });
  }

  const connections: RunFacts['connections'] = [];
  const stepNames: Record<string, string> = {};
  const walk = (spec: DiagramSpec): void => {
    for (const s of spec.steps) stepNames[s.oid] = s.name;
    for (const c of spec.connections) connections.push({ from: c.fromStepOid, to: c.toStepOid });
    spec.children.forEach(walk);
  };
  walk(projectSpec(inst.specJsonb));

  return {
    summary: live.summary, updatedAt: inst.updatedAt, steps, earlier, stepNames, connections,
    waitAll: state?.waitAll ?? {}, childActive: state?.childActive ?? {},
    controlEvents: await listControlEvents(db, instanceId),
    deferredRouting: state?.deferredRouting ?? [],
    deferredFailures: Object.fromEntries((state?.deferredFailures ?? []).map((d) => [d.stepOid, d.message])),
  };
}
