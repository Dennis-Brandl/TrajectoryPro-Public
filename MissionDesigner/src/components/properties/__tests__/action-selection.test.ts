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
import { describe, it, expect } from 'vitest'
import { actionSelectionToDraft, type SelectedAction } from '../action-selection'

const selection: SelectedAction = {
  name: 'PreheatOven',
  libraryName: 'First Action Library',
  actionOid: 'act-fresh-001',
  environmentSpecId: 'env-spec-001',
  inputs: [],
  outputs: [],
}

describe('actionSelectionToDraft', () => {
  it('writes the full oid binding alongside the design-time name fields', () => {
    const draft = actionSelectionToDraft(selection, {})
    expect(draft).toEqual({
      actionName: 'PreheatOven',
      actionLibraryName: 'First Action Library',
      environmentSpecId: 'env-spec-001',
      inputs: [],
      outputs: [],
      actionProxyConfig: {
        action_oid: 'act-fresh-001',
        environment_oid: 'env-spec-001',
      },
    })
  })

  it('preserves an existing timeout_ms', () => {
    const draft = actionSelectionToDraft(selection, {
      actionProxyConfig: { action_oid: 'act-old', environment_oid: 'env-old', timeout_ms: 45000 },
    })
    expect(draft.actionProxyConfig?.timeout_ms).toBe(45000)
    expect(draft.actionProxyConfig?.action_oid).toBe('act-fresh-001')
  })

  it('leaves timeout_ms unset for any action when none was authored', () => {
    const draft = actionSelectionToDraft(selection, {})
    expect(draft.actionProxyConfig?.action_oid).toBe('act-fresh-001')
    expect(draft.actionProxyConfig && 'timeout_ms' in draft.actionProxyConfig).toBe(false)
  })

  it('keeps an authored timeout_ms on Wait for Runtime Workflow', () => {
    const draft = actionSelectionToDraft(
      { ...selection, name: 'Wait for Runtime Workflow' },
      { actionProxyConfig: { action_oid: 'act-old', environment_oid: 'env-old', timeout_ms: 600000 } },
    )
    expect(draft.actionProxyConfig?.timeout_ms).toBe(600000)
  })
})

describe('actionSelectionToDraft — the step keeps what the author gave it', () => {
  const setProperty: SelectedAction = {
    ...selection,
    name: 'SetEquipmentProperty',
    inputs: [
      { id: 'a-in-1', name: 'Equipment', description: 'Which equipment' },
      { id: 'a-in-2', name: 'Value', description: 'New value' },
    ],
    outputs: [{ id: 'a-out-1', name: 'Result' }],
  }

  it('never touches the step label: the first pick on a step with no action leaves it alone', () => {
    const draft = actionSelectionToDraft(setProperty, { label: 'Set Oven In Use' })
    expect('label' in draft).toBe(false)
    expect(draft.actionName).toBe('SetEquipmentProperty')
  })

  it('never touches the step label when the action is changed either', () => {
    const draft = actionSelectionToDraft(setProperty, { label: 'Set Oven In Use', actionName: 'SetMaterialProperty' })
    expect('label' in draft).toBe(false)
  })

  it('a first pick takes the action rows as they are', () => {
    const draft = actionSelectionToDraft(setProperty, {})
    expect(draft.inputs).toEqual(setProperty.inputs)
    expect(draft.outputs).toEqual(setProperty.outputs)
  })

  it('same number of parameters, different names: each keeps its text or source by position', () => {
    const draft = actionSelectionToDraft(setProperty, {
      actionName: 'SetMaterialProperty',
      inputs: [
        { id: 'n1', name: 'Material', value: 'Oven 3', valueType: 'literal' },
        { id: 'n2', name: 'Amount', value: 'OvenState', valueType: 'property' },
      ],
      outputs: [{ id: 'n3', name: 'Done', target: 'LastResult' }],
    })
    expect(draft.inputs).toEqual([
      { id: 'a-in-1', name: 'Equipment', description: 'Which equipment', value: 'Oven 3', valueType: 'literal' },
      { id: 'a-in-2', name: 'Value', description: 'New value', value: 'OvenState', valueType: 'property' },
    ])
    expect(draft.outputs).toEqual([{ id: 'a-out-1', name: 'Result', target: 'LastResult' }])
  })

  it('same names in a different order: each keeps its own by name, not by position', () => {
    const draft = actionSelectionToDraft(setProperty, {
      inputs: [
        { id: 'n1', name: 'Value', value: 'In Use' },
        { id: 'n2', name: 'Equipment', value: 'Oven 3' },
      ],
    })
    expect(draft.inputs?.map((r) => [r.name, r.value])).toEqual([
      ['Equipment', 'Oven 3'],
      ['Value', 'In Use'],
    ])
  })

  it('a different number of parameters: same-named ones keep theirs, the rest start as the action defines them', () => {
    const draft = actionSelectionToDraft(setProperty, {
      inputs: [
        { id: 'n1', name: 'Other', value: 'dropped' },
        { id: 'n2', name: 'Value', value: 'In Use' },
        { id: 'n3', name: 'Extra', value: 'dropped too' },
      ],
      outputs: [],
    })
    expect(draft.inputs?.map((r) => [r.name, r.value])).toEqual([
      ['Equipment', undefined],
      ['Value', 'In Use'],
    ])
    expect(draft.outputs).toEqual(setProperty.outputs)
  })

  it('inputs and outputs are judged separately', () => {
    const draft = actionSelectionToDraft(setProperty, {
      inputs: [{ id: 'n1', name: 'Only', value: 'x' }],
      outputs: [{ id: 'n3', name: 'Done', target: 'LastResult' }],
    })
    expect(draft.inputs?.map((r) => r.value)).toEqual([undefined, undefined])
    expect(draft.outputs?.[0]?.target).toBe('LastResult')
  })

  it('does not share row objects with the action spec', () => {
    const draft = actionSelectionToDraft(setProperty, {})
    expect(draft.inputs?.[0]).not.toBe(setProperty.inputs[0])
  })
})
