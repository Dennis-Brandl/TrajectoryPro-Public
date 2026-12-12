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
import { proxyTimeoutMs, setProxyTimeout } from '@/lib/action-proxy/default-timeout'
import { carryAssignmentsToAction } from '@/lib/action-proxy/signature-sync'
import type { ParameterSpec, StepNodeData } from '@/types/nodes'

export interface SelectedAction {
  name: string
  libraryName: string
  actionOid: string
  environmentSpecId: string
  inputs: ParameterSpec[]
  outputs: ParameterSpec[]
}

/**
 * Maps a gear-picker selection onto the node draft. Besides the design-time
 * name fields, this WRITES the runtime oid binding (actionProxyConfig): the
 * picker resolved a concrete action spec, so the stored runtime contract must
 * follow the selection instead of fossilizing whatever the last import wrote
 * (spec 2026-08-21 action-proxy name binding). Authored timeout_ms survives;
 * there is no default, so an action picked with none authored gets no deadline.
 *
 * What the author already gave the step stays. The label is never written: a step is named for
 * what it does ("Set Oven In Use"), and one action (SetEquipmentProperty) serves many steps.
 * The parameter rows become the picked action's, each keeping the text or source already
 * entered (see carryAssignmentsToAction).
 */
export function actionSelectionToDraft(action: SelectedAction, prev: Partial<StepNodeData>): Partial<StepNodeData> {
  const identity: { action_oid: string; environment_oid: string; timeout_ms?: number } = {
    action_oid: action.actionOid,
    environment_oid: action.environmentSpecId,
  }
  const { inputs, outputs } = carryAssignmentsToAction(prev, action)
  return {
    actionName: action.name,
    actionLibraryName: action.libraryName,
    environmentSpecId: action.environmentSpecId,
    inputs,
    outputs,
    actionProxyConfig: setProxyTimeout(identity, proxyTimeoutMs(prev.actionProxyConfig?.timeout_ms)),
  }
}
