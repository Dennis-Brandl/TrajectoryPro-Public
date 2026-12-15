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

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { BuzzStartDialog } from '@/components/buzz/BuzzStartDialog'
import { buzzApi } from '@/lib/buzz/buzzApi'
import { ApiError } from '@/stores/specificationStore/apiClient'

const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('@/lib/buzz/buzzApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/buzz/buzzApi')>()
  return { ...actual, buzzApi: { startJob: vi.fn() } }
})

const library = { id: 'lib1', name: 'Kitchen Workflows' }
const onClose = vi.fn()
const pdf = (name = 'Simple Syrup SOP.pdf', bytes = 10): File => {
  const file = new File(['%PDF-1.7'], name, { type: 'application/pdf' })
  Object.defineProperty(file, 'size', { value: bytes })
  return file
}
const pick = (file: File): void => {
  fireEvent.change(screen.getByLabelText('PDF document'), { target: { files: [file] } })
}
const nameBox = (): HTMLInputElement => screen.getByLabelText('Draft name') as HTMLInputElement
const start = (): HTMLButtonElement => screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement

beforeEach(() => {
  vi.clearAllMocks()
})

describe('BuzzStartDialog', () => {
  it('shows what Buzz does, the library the draft goes into, and the Buzz figure', () => {
    render(<BuzzStartDialog open library={library} onClose={onClose} />)
    expect(screen.getByText('Draft with Buzz')).not.toBeNull()
    expect(screen.getByText('Kitchen Workflows')).not.toBeNull()
    expect(screen.getByText('Buzz reads the text of the PDF. Drawings and scanned pages are not read.')).not.toBeNull()
    expect(screen.getByAltText('Buzz').getAttribute('src')).toBe('/buzz-icon.png')
    expect((screen.getByLabelText('PDF document') as HTMLInputElement).accept).toContain('.pdf')
  })

  it('renders nothing when closed', () => {
    render(<BuzzStartDialog open={false} library={library} onClose={onClose} />)
    expect(screen.queryByText('Draft with Buzz')).toBeNull()
  })

  it('cannot start without a file and a name, and names the draft after the file', () => {
    render(<BuzzStartDialog open library={library} onClose={onClose} />)
    expect(start().disabled).toBe(true)
    pick(pdf())
    expect(nameBox().value).toBe('Simple Syrup SOP')
    expect(start().disabled).toBe(false)
    fireEvent.change(nameBox(), { target: { value: '   ' } })
    expect(start().disabled).toBe(true)
  })

  it('keeps a name the author typed when a file is picked afterwards', () => {
    render(<BuzzStartDialog open library={library} onClose={onClose} />)
    fireEvent.change(nameBox(), { target: { value: 'My draft' } })
    pick(pdf())
    expect(nameBox().value).toBe('My draft')
    expect(nameBox().maxLength).toBe(100)
  })

  it('refuses a file over 25 MB without sending it', () => {
    render(<BuzzStartDialog open library={library} onClose={onClose} />)
    pick(pdf('Big.pdf', 25 * 1024 * 1024 + 1))
    expect(screen.getByRole('alert').textContent).toBe('This file is larger than 25 MB.')
    expect(start().disabled).toBe(true)
    expect(buzzApi.startJob).not.toHaveBeenCalled()
    // Picking a file that fits clears the message.
    pick(pdf())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('refuses a file that is not a PDF by its name', () => {
    render(<BuzzStartDialog open library={library} onClose={onClose} />)
    pick(pdf('Notes.docx'))
    expect(screen.getByRole('alert').textContent).toBe('Choose a PDF file.')
    expect(start().disabled).toBe(true)
  })

  it('starts the job and goes to its page', async () => {
    vi.mocked(buzzApi.startJob).mockResolvedValue('0123456789abcdef01234567')
    render(<BuzzStartDialog open library={library} onClose={onClose} />)
    const file = pdf()
    pick(file)
    fireEvent.change(nameBox(), { target: { value: '  Syrup  ' } })
    fireEvent.click(start())
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(buzzApi.startJob).toHaveBeenCalledWith(file, 'lib1', 'Syrup')
    expect(navigate).toHaveBeenCalledWith({ to: '/buzz/$jobId', params: { jobId: '0123456789abcdef01234567' } })
    expect(onClose).toHaveBeenCalled()
  })

  it('shows one sentence when the start is refused, and lets the author try again', async () => {
    vi.mocked(buzzApi.startJob).mockRejectedValueOnce(new ApiError(403, 'buzz_needs_library_rights', {}))
    render(<BuzzStartDialog open library={library} onClose={onClose} />)
    pick(pdf())
    fireEvent.click(start())
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'You need the right to create environment and action libraries in this team. Ask an administrator.',
      ),
    )
    expect(navigate).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(start().disabled).toBe(false)

    vi.mocked(buzzApi.startJob).mockRejectedValueOnce(new ApiError(502, 'buzz_unavailable', {}))
    fireEvent.click(start())
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Buzz is not answering. Check that the Buzz service is running, then try again.',
      ),
    )
  })

  it('does not start twice while the first start is on its way', async () => {
    let finish: (id: string) => void = () => {}
    vi.mocked(buzzApi.startJob).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    render(<BuzzStartDialog open library={library} onClose={onClose} />)
    pick(pdf())
    fireEvent.click(start())
    const busy = screen.getByRole('button', { name: 'Starting…' }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    fireEvent.click(busy)
    expect(buzzApi.startJob).toHaveBeenCalledTimes(1)
    finish('0123456789abcdef01234567')
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
  })
})
