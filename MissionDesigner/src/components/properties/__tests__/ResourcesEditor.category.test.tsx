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

// @vitest-environment jsdom

import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { ResourcesEditor } from '../ResourcesEditor'
import type { ResourceSpec } from '@/types/nodes'

const oven: ResourceSpec = { id: 'r1', name: 'Oven', resourceType: 'Single Use', count: 1 }

describe('ResourcesEditor Category (spec 2026-12-06)', () => {
  it('typing a category updates the resource', () => {
    const onChange = vi.fn()
    render(<ResourcesEditor resources={[oven]} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Machine' } })
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ id: 'r1', category: 'Machine' })])
  })

  it('clearing the category sets it undefined', () => {
    const onChange = vi.fn()
    render(<ResourcesEditor resources={[{ ...oven, category: 'Device' }]} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '' } })
    expect(onChange.mock.calls[0][0][0].category).toBeUndefined()
  })

  it('the category input offers the default list and caps at 50 characters', () => {
    render(<ResourcesEditor resources={[oven]} onChange={vi.fn()} />)
    const input = screen.getByLabelText('Category') as HTMLInputElement
    expect(input.maxLength).toBe(50)
    const options = Array.from(input.list?.querySelectorAll('option') ?? []).map((o) => o.getAttribute('value'))
    expect(options).toHaveLength(11)
    expect(options[0]).toBe('Equipment (Role)')
    expect(options[10]).toBe('Line')
  })
})
