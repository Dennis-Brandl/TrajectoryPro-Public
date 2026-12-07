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
import { ResourcesSection } from '../ResourcesSection'
import type { ResourceSpec } from '@/types/nodes'

const oven: ResourceSpec = { id: 'r1', name: 'Oven', resourceType: 'Single Use', count: 1 }
const props = { onAdd: vi.fn(), onRemove: vi.fn(), onUpdate: vi.fn() }

describe('ResourcesSection Category (spec 2026-12-06)', () => {
  it('typing a category updates the resource', () => {
    const onUpdate = vi.fn()
    render(<ResourcesSection {...props} resources={[oven]} onUpdate={onUpdate} />)
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Machine' } })
    expect(onUpdate).toHaveBeenCalledWith('r1', { category: 'Machine' })
  })

  it('clearing the category sets it undefined', () => {
    const onUpdate = vi.fn()
    render(<ResourcesSection {...props} resources={[{ ...oven, category: 'Device' }]} onUpdate={onUpdate} />)
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '' } })
    expect(onUpdate).toHaveBeenCalledWith('r1', { category: undefined })
  })

  it('the category input offers the default list and caps at 50 characters', () => {
    render(<ResourcesSection {...props} resources={[oven]} />)
    const input = screen.getByLabelText('Category') as HTMLInputElement
    expect(input.maxLength).toBe(50)
    expect(input.list?.querySelectorAll('option')).toHaveLength(11)
  })

  it('the Add Resource dialog passes the trimmed category', () => {
    const onAdd = vi.fn()
    render(<ResourcesSection {...props} resources={[]} onAdd={onAdd} />)
    fireEvent.click(screen.getByRole('button', { name: /Add Resource/i }))
    fireEvent.change(screen.getByPlaceholderText('Resource name'), { target: { value: 'Scanner' } })
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: ' Device ' } })
    const addButtons = screen.getAllByRole('button', { name: /Add Resource/i })
    fireEvent.click(addButtons[addButtons.length - 1])
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ name: 'Scanner', category: 'Device' }))
  })
})
