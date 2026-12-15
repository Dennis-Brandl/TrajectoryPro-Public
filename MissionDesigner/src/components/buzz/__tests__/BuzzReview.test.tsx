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
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { BuzzReview } from '@/components/buzz/BuzzReview'
import { buzzApi } from '@/lib/buzz/buzzApi'
import { openBuzzDraft } from '@/lib/buzz/openDraft'
import { ApiError } from '@/stores/specificationStore/apiClient'
import { EMPTY_EDITS, type Edits, type JobSummary, type Review } from '@/lib/buzz/types'

const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/buzz/openDraft', () => ({ openBuzzDraft: vi.fn(() => Promise.resolve()) }))
vi.mock('@/lib/buzz/buzzApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/buzz/buzzApi')>()
  return {
    ...actual,
    buzzApi: { getReview: vi.fn(), saveEdits: vi.fn(), rerunCheck: vi.fn(), rerun: vi.fn(), createDraft: vi.fn() },
  }
})

const job: JobSummary = {
  id: 'job1',
  owner: { userId: 'u1', userName: 'Lynn', teamId: 'team-a', libraryId: 'lib1' },
  draftName: 'Simple Syrup',
  fileName: 'Simple Syrup SOP.pdf',
  fileBytes: 1000,
  status: 'done',
  createdAt: '2026-12-14T10:00:00.000Z',
  model: 'qwen3.5:9b',
  draftsCreated: [],
}
const step = (n: number, paragraphId: string, sourceQuote: string, label: string, extra = {}) => ({
  id: `proc1-${n}`,
  procedureId: 'proc1',
  paragraphId,
  order: n,
  sourceQuote,
  verb: label.split(' ')[0],
  label,
  equipment: '',
  materials: [],
  values: [],
  endCondition: '',
  precondition: '',
  marks: [],
  ...extra,
})
const review = (patch: Partial<Review> = {}, edits: Partial<Edits> = {}): Review => ({
  job,
  edits: { ...EMPTY_EDITS, ...edits },
  packages: [
    { procedureId: 'proc1', fileName: 'a.WFmasterX' },
    { procedureId: 'proc2', fileName: 'b.WFmasterX' },
  ],
  problems: [],
  result: {
    document: {
      fileName: 'Simple Syrup SOP.pdf',
      pageCount: 3,
      sections: [
        {
          id: 's1',
          heading: 'Purpose',
          class: 'background',
          paragraphs: [{ id: 'p1', page: 1, text: 'This procedure makes simple syrup.', fromTable: false }],
        },
        {
          id: 's2',
          heading: 'Making the syrup',
          class: 'procedure',
          paragraphs: [
            { id: 'p2', page: 2, text: 'Charge 100 kg of water to the kettle.', fromTable: false },
            { id: 'p3', page: 2, text: 'Heat to 80 C and hold for the lab.', fromTable: false },
            { id: 'p4', page: 3, text: 'Add sugar while stirring.', fromTable: false },
          ],
        },
      ],
      setAside: [
        { kind: 'figure', page: 2, note: 'Figure 1' },
        { kind: 'table', page: 3, note: 'Table 2' },
      ],
    },
    procedures: [
      {
        id: 'proc1',
        name: 'Simple Syrup',
        sectionIds: ['s2'],
        structureNotResolved: false,
        steps: [
          step(1, 'p2', 'Charge 100 kg of water', 'Charge water', {
            values: [{ kind: 'number', name: 'Amount', value: '100 kg' }],
          }),
          step(2, 'p3', 'Heat to 80 C', 'Heat the kettle', { marks: ['check_wording', 'not_placed'] }),
          step(3, 'p4', 'Add sugar', 'Add sugar', { marks: ['new_action'] }),
        ],
        relations: [
          { kind: 'decision', beforeStepId: 'proc1-3', question: "The lab OK's the product?", optional: false },
          { kind: 'parallel', stepId: 'proc1-3', withStepId: 'proc1-2' },
        ],
      },
      {
        id: 'proc2',
        name: 'Cleaning',
        sectionIds: ['s1'],
        structureNotResolved: true,
        steps: [{ ...step(1, 'p1', '', 'Rinse', { marks: ['extract_failed'] }), id: 'proc2-1', procedureId: 'proc2' }],
        relations: [{ kind: 'decision', beforeStepId: 'proc2-1', question: 'Rinse?', optional: true }],
      },
    ],
    actions: [
      {
        name: 'Charge',
        description: '',
        isNew: false,
        library: 'Kitchen Actions',
        inputs: [{ name: 'Amount', kind: 'number', description: '' }],
        outputs: [],
        marks: [],
      },
      {
        name: 'Heat',
        description: '',
        isNew: true,
        library: 'Buzz - Simple Syrup (job1)',
        inputs: [{ name: 'Temperature', kind: 'number', description: '' }],
        outputs: [{ name: 'Reached', kind: 'boolean', description: '' }],
        marks: ['review_params'],
      },
      {
        name: 'Add',
        description: '',
        isNew: true,
        library: 'Buzz - Simple Syrup (job1)',
        inputs: [],
        outputs: [],
        marks: [],
      },
    ],
    assignments: [
      { stepId: 'proc1-1', actionName: 'Charge' },
      { stepId: 'proc1-2', actionName: 'Heat' },
      { stepId: 'proc1-3', actionName: 'Add' },
      { stepId: 'proc2-1', actionName: 'Heat' },
    ],
    resources: [
      {
        name: 'Kettle',
        rule: 'one at a time',
        limit: 1,
        sourceQuote: 'Only one batch may use the kettle at a time.',
        page: 2,
      },
    ],
    failures: [{ stage: 'steps', pieceId: 'p4', reason: 'the answer was cut off at the length limit' }],
    timings: {},
  },
  ...patch,
})

const onRerun = vi.fn()
const show = async (r: Review = review()) => {
  vi.mocked(buzzApi.getReview).mockResolvedValue(r)
  render(<BuzzReview job={job} onRerun={onRerun} />)
  await screen.findByRole('heading', { name: 'Simple Syrup' })
}
const openTab = (name: string) => {
  const tab = screen.getByRole('tab', { name })
  fireEvent.mouseDown(tab)
  fireEvent.click(tab)
}
const stepRow = (label: string) => screen.getByRole('button', { name: label }).closest('li') as HTMLElement
const saved = () => vi.mocked(buzzApi.saveEdits).mock.calls.slice(-1)[0] as [string, Edits]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(buzzApi.saveEdits).mockImplementation((_id, edits) => Promise.resolve(review({}, edits)))
})

describe('BuzzReview: document and steps', () => {
  it('shows the document by section, each with the class Buzz gave it', async () => {
    await show()
    expect((screen.getByLabelText('Class of Purpose') as HTMLSelectElement).value).toBe('background')
    const select = screen.getByLabelText('Class of Making the syrup') as HTMLSelectElement
    expect(select.value).toBe('procedure')
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      'Procedure',
      'Equipment',
      'Rules',
      'Background',
    ])
    expect(screen.getByText('Charge 100 kg of water to the kettle.')).not.toBeNull()
  })

  it('lists the steps of the procedure in order with action, values and marks', async () => {
    await show()
    const labels = screen
      .getAllByRole('listitem')
      .filter((li) => li.hasAttribute('data-step'))
      .map((li) => li.getAttribute('data-step'))
    expect(labels).toEqual(['proc1-1', 'proc1-2', 'proc1-3'])
    const first = stepRow('Charge water')
    expect((within(first).getByLabelText('Action of Charge water') as HTMLSelectElement).value).toBe('Charge')
    expect(within(first).getByText('Amount: 100 kg')).not.toBeNull()
    const second = stepRow('Heat the kettle')
    expect(within(second).getByText('Check wording')).not.toBeNull()
    expect(within(second).getByText('Value not placed')).not.toBeNull()
    expect(within(stepRow('Add sugar')).getByText('Action guessed from the verb')).not.toBeNull()
  })

  it('shows a decision and parallel work as plain lines at the step', async () => {
    await show()
    const row = stepRow('Add sugar')
    expect(within(row).getByText("Asks: The lab OK's the product? No asks again.")).not.toBeNull()
    expect(within(row).getByText('At the same time as: Heat the kettle')).not.toBeNull()
  })

  it('highlights the quoted words of the selected step in the document', async () => {
    await show()
    expect(document.querySelector('mark')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Charge water' }))
    expect(Array.from(document.querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['Charge 100 kg of water'])
    expect(stepRow('Charge water').getAttribute('aria-current')).toBe('true')
  })

  it('highlights the whole paragraph when the quote is marked "check wording"', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Heat the kettle' }))
    expect(Array.from(document.querySelectorAll('mark')).map((m) => m.textContent)).toEqual([
      'Heat to 80 C and hold for the lab.',
    ])
  })

  it('offers a procedure picker when the job has more than one, with the banner and marks of the other', async () => {
    await show()
    expect(screen.queryByText(/could not work out the order/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Procedure'), { target: { value: 'proc2' } })
    expect(
      screen.getByText('Buzz could not work out the order of these steps. They are in the order written.'),
    ).not.toBeNull()
    const row = stepRow('Rinse')
    expect(within(row).getByText('Could not read: write by hand')).not.toBeNull()
    expect(within(row).getByText('Asks: Rinse? No skips this step.')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Charge water' })).toBeNull()
  })

  it('has no picker for a single procedure', async () => {
    const one = review()
    one.result.procedures = [one.result.procedures[0]]
    await show(one)
    expect(screen.queryByLabelText('Procedure')).toBeNull()
  })

  it("changes a step's action with exactly that edit added to the ones already made", async () => {
    await show(review({}, { resourcesDropped: ['Scale'], stepAction: { 'proc1-1': 'Charge' } }))
    const after = review({}, { stepAction: { 'proc1-2': 'Charge' } })
    after.result.assignments[1].actionName = 'Charge'
    vi.mocked(buzzApi.saveEdits).mockResolvedValue(after)
    const select = within(stepRow('Heat the kettle')).getByLabelText('Action of Heat the kettle') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['Charge', 'Heat', 'Add'])
    fireEvent.change(select, { target: { value: 'Charge' } })
    expect(saved()).toEqual([
      'job1',
      { ...EMPTY_EDITS, resourcesDropped: ['Scale'], stepAction: { 'proc1-1': 'Charge', 'proc1-2': 'Charge' } },
    ])
    await waitFor(() =>
      expect(
        (within(stepRow('Heat the kettle')).getByLabelText('Action of Heat the kettle') as HTMLSelectElement).value,
      ).toBe('Charge'),
    )
  })

  it("shows Buzz's sentence when a change is refused, and keeps what was there", async () => {
    await show()
    vi.mocked(buzzApi.saveEdits).mockRejectedValue(
      new ApiError(422, 'buzz_bad_edits', { message: 'Only a new action can be renamed.' }),
    )
    const select = within(stepRow('Heat the kettle')).getByLabelText('Action of Heat the kettle') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'Charge' } })
    expect((await screen.findByRole('alert')).textContent).toBe('Only a new action can be renamed.')
    expect(select.value).toBe('Heat')
  })
})

describe('BuzzReview: actions', () => {
  it('lists the actions used from libraries and the new ones with their parameters and step count', async () => {
    await show()
    openTab('Actions')
    const used = screen.getByRole('region', { name: 'Used from your libraries' })
    expect(within(used).getByText('Charge')).not.toBeNull()
    expect(within(used).getByText('Kitchen Actions')).not.toBeNull()
    expect(within(used).queryByRole('button')).toBeNull()
    const fresh = screen.getByRole('region', { name: 'New' })
    const heat = within(fresh).getByText('Heat').closest('li') as HTMLElement
    expect(within(heat).getByText('Inputs: Temperature')).not.toBeNull()
    expect(within(heat).getByText('Outputs: Reached')).not.toBeNull()
    expect(within(heat).getByText('2 steps')).not.toBeNull()
    expect(within(heat).getByText('Check the inputs and outputs')).not.toBeNull()
    const add = within(fresh).getByText('Add').closest('li') as HTMLElement
    expect(within(add).getByText('1 step')).not.toBeNull()
    expect(within(add).getByText('Inputs: none')).not.toBeNull()
  })

  const openRename = (name: string) => {
    openTab('Actions')
    const row = within(screen.getByRole('region', { name: 'New' }))
      .getByText(name)
      .closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Rename' }))
    return screen.getByRole('dialog')
  }

  it('refuses an empty name and a name already used, in the dialog, without a request', async () => {
    await show()
    const dialog = openRename('Heat')
    const box = within(dialog).getByLabelText('New name') as HTMLInputElement
    expect(box.value).toBe('Heat')
    fireEvent.change(box, { target: { value: '   ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))
    expect(within(dialog).getByRole('alert').textContent).toBe('An action needs a name.')
    fireEvent.change(box, { target: { value: ' charge ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))
    expect(within(dialog).getByRole('alert').textContent).toBe('"Charge" is already an action.')
    expect(buzzApi.saveEdits).not.toHaveBeenCalled()
  })

  it('renames a new action', async () => {
    await show()
    const dialog = openRename('Heat')
    fireEvent.change(within(dialog).getByLabelText('New name'), { target: { value: ' Heat Kettle ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))
    expect(saved()).toEqual(['job1', { ...EMPTY_EDITS, actionRename: { Heat: 'Heat Kettle' } }])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('renames an action a second time by the name on the screen', async () => {
    const renamed = review({}, { actionRename: { Heat: 'Heat Kettle' } })
    renamed.result.actions[1].name = 'Heat Kettle'
    renamed.result.assignments[1].actionName = 'Heat Kettle'
    renamed.result.assignments[3].actionName = 'Heat Kettle'
    await show(renamed)
    const dialog = openRename('Heat Kettle')
    fireEvent.change(within(dialog).getByLabelText('New name'), { target: { value: 'Warm' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))
    // Sent under the name on the screen; Buzz stores it under the name it first gave the action.
    expect(saved()[1].actionRename).toEqual({ Heat: 'Heat Kettle', 'Heat Kettle': 'Warm' })
  })

  it('merges a new action into another', async () => {
    await show()
    openTab('Actions')
    const row = within(screen.getByRole('region', { name: 'New' }))
      .getByText('Add')
      .closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Merge into…' }))
    const dialog = screen.getByRole('dialog')
    const select = within(dialog).getByLabelText('Merge into') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['Charge', 'Heat'])
    fireEvent.change(select, { target: { value: 'Heat' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Merge' }))
    expect(saved()).toEqual(['job1', { ...EMPTY_EDITS, actionMerge: { Add: 'Heat' } }])
  })
})

describe('BuzzReview: resources and what was not read', () => {
  it('shows each rule with its sentence and page, kept', async () => {
    await show()
    openTab('Resources')
    const keep = screen.getByLabelText('Keep Kettle') as HTMLInputElement
    expect(keep.checked).toBe(true)
    const row = keep.closest('li') as HTMLElement
    expect(within(row).getByText('Only one batch may use the kettle at a time.')).not.toBeNull()
    expect(within(row).getByText('Page 2')).not.toBeNull()
  })

  it('drops a rule when Keep is unticked, and keeps it again when ticked', async () => {
    await show()
    openTab('Resources')
    const dropped = review({}, { resourcesDropped: ['Kettle'] })
    dropped.result.resources = []
    vi.mocked(buzzApi.saveEdits).mockResolvedValueOnce(dropped)
    fireEvent.click(screen.getByLabelText('Keep Kettle'))
    expect(saved()).toEqual(['job1', { ...EMPTY_EDITS, resourcesDropped: ['Kettle'] }])
    await waitFor(() => expect((screen.getByLabelText('Keep Kettle') as HTMLInputElement).checked).toBe(false))
    fireEvent.click(screen.getByLabelText('Keep Kettle'))
    expect(saved()).toEqual(['job1', { ...EMPTY_EDITS, resourcesDropped: [] }])
  })

  it('says so when no rules were found', async () => {
    const none = review()
    none.result.resources = []
    await show(none)
    openTab('Resources')
    expect(screen.getByText('Buzz found no rules about who may use what.')).not.toBeNull()
  })

  it('lists figures and set-aside tables by page, and the pieces Buzz could not read', async () => {
    await show()
    openTab('Not read')
    const items = within(screen.getByRole('tabpanel'))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    expect(items).toEqual([
      'Page 2: Figure 1 (figure)',
      'Page 3: Table 2 (table)',
      'Page 3: Reading steps could not read a paragraph (the answer was cut off at the length limit).',
    ])
  })
})

describe('BuzzReview: reading again after a class change', () => {
  const change = (heading: string, value: string) =>
    fireEvent.change(screen.getByLabelText(`Class of ${heading}`), { target: { value } })

  it('saves nothing at once; a bar counts the sections changed', async () => {
    await show()
    expect(screen.queryByRole('button', { name: 'Read again' })).toBeNull()
    change('Purpose', 'procedure')
    expect(
      screen.getByText('You changed the class of 1 section. Read the document again from these sections?'),
    ).not.toBeNull()
    change('Making the syrup', 'rules')
    expect(
      screen.getByText('You changed the class of 2 sections. Read the document again from these sections?'),
    ).not.toBeNull()
    change('Purpose', 'background')
    expect(
      screen.getByText('You changed the class of 1 section. Read the document again from these sections?'),
    ).not.toBeNull()
    change('Making the syrup', 'procedure')
    expect(screen.queryByRole('button', { name: 'Read again' })).toBeNull()
    expect(buzzApi.saveEdits).not.toHaveBeenCalled()
  })

  it('reads again without a question when no changes would be lost', async () => {
    vi.mocked(buzzApi.rerunCheck).mockResolvedValue(0)
    const queued = { ...job, status: 'queued' as const }
    vi.mocked(buzzApi.rerun).mockResolvedValue(queued)
    await show(review({}, { sectionClass: { s2: 'procedure' } }))
    change('Purpose', 'procedure')
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
    await waitFor(() => expect(onRerun).toHaveBeenCalledWith(queued))
    expect(buzzApi.rerunCheck).toHaveBeenCalledWith('job1', 'classify')
    expect(saved()).toEqual(['job1', { ...EMPTY_EDITS, sectionClass: { s2: 'procedure', s1: 'procedure' } }])
    expect(buzzApi.rerun).toHaveBeenCalledWith('job1', 'classify')
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('asks first when changes would be lost, and does nothing when the author says no', async () => {
    vi.mocked(buzzApi.rerunCheck).mockResolvedValue(3)
    vi.mocked(buzzApi.rerun).mockResolvedValue({ ...job, status: 'queued' })
    await show()
    change('Purpose', 'procedure')
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('This discards 3 of your changes. Continue?')).not.toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(buzzApi.rerun).not.toHaveBeenCalled()
    expect(buzzApi.saveEdits).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(onRerun).toHaveBeenCalled())
    expect(buzzApi.rerun).toHaveBeenCalledTimes(1)
  })

  it('says "1 of your changes" for one', async () => {
    vi.mocked(buzzApi.rerunCheck).mockResolvedValue(1)
    await show()
    change('Purpose', 'procedure')
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
    expect(await screen.findByText('This discards 1 of your changes. Continue?')).not.toBeNull()
  })
})

describe('BuzzReview: Create draft', () => {
  const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create draft' }))

  it('creates the draft of the chosen procedure, says so and opens it in the editor', async () => {
    // The library already held a "Simple Syrup - Cleaning": the import gave this one another name.
    vi.mocked(buzzApi.createDraft).mockResolvedValue({
      rootSpecId: 'spec9',
      libraryId: 'lib1',
      name: 'Simple Syrup - Cleaning (2)',
    })
    await show()
    fireEvent.change(screen.getByLabelText('Procedure'), { target: { value: 'proc2' } })
    create()
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/' }))
    expect(buzzApi.createDraft).toHaveBeenCalledWith('job1', 'proc2')
    expect(openBuzzDraft).toHaveBeenCalledWith('spec9', 'lib1')
    // The name is the one the draft has in the library, not one worked out here.
    expect(toast.success).toHaveBeenCalledWith('Draft "Simple Syrup - Cleaning (2)" created')
  })

  it('says so when the draft was created but cannot be opened, and offers to open it again', async () => {
    vi.mocked(buzzApi.createDraft).mockResolvedValue({ rootSpecId: 'spec9', libraryId: 'lib1', name: 'Simple Syrup' })
    vi.mocked(openBuzzDraft).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await show()
    create()
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Designer could not open the draft. Reload the page, then look for it in its library.',
    )
    expect(toast.success).toHaveBeenCalledWith('Draft "Simple Syrup" created')
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Open it' }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says so when "Open it" cannot open the draft', async () => {
    vi.mocked(buzzApi.createDraft).mockRejectedValue(
      new ApiError(409, 'buzz_draft_exists', { rootSpecId: 'spec3', libraryId: 'lib1' }),
    )
    vi.mocked(openBuzzDraft).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await show()
    create()
    fireEvent.click(await screen.findByRole('button', { name: 'Open it' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Designer could not open the draft. Reload the page, then look for it in its library.',
    )
    expect(navigate).not.toHaveBeenCalled()
  })

  it('does not create twice while the first is on its way', async () => {
    vi.mocked(buzzApi.createDraft).mockReturnValue(new Promise(() => {}))
    await show()
    create()
    const busy = screen.getByRole('button', { name: 'Creating…' }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    fireEvent.click(busy)
    expect(buzzApi.createDraft).toHaveBeenCalledTimes(1)
  })

  it('says the draft was already created and offers to open it', async () => {
    vi.mocked(buzzApi.createDraft).mockRejectedValue(
      new ApiError(409, 'buzz_draft_exists', { rootSpecId: 'spec3', libraryId: 'lib1' }),
    )
    await show()
    create()
    expect(await screen.findByText('This draft was already created.')).not.toBeNull()
    expect(openBuzzDraft).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Open it' }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/' }))
    expect(openBuzzDraft).toHaveBeenCalledWith('spec3', 'lib1')
  })

  it("lists the import's warnings in a dialog and imports nothing", async () => {
    vi.mocked(buzzApi.createDraft).mockRejectedValue(
      new ApiError(422, 'buzz_import_warnings', { warnings: ['Action "Heat" was not found.', 'Second warning'] }),
    )
    await show()
    create()
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Designer did not accept the draft. Nothing was imported.')).not.toBeNull()
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Action "Heat" was not found.', 'Second warning'])
    expect(navigate).not.toHaveBeenCalled()
  })

  it("lists Buzz's problems in the same dialog when it could not build the draft", async () => {
    vi.mocked(buzzApi.createDraft).mockRejectedValue(
      new ApiError(422, 'buzz_package_invalid', { problems: ['Step "Heat" has no action.'] }),
    )
    await show()
    create()
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Buzz could not build a valid draft.')).not.toBeNull()
    expect(within(dialog).getByRole('listitem').textContent).toBe('Step "Heat" has no action.')
  })

  it('says why in one sentence for any other refusal', async () => {
    vi.mocked(buzzApi.createDraft).mockRejectedValue(new ApiError(403, 'buzz_needs_library_rights', {}))
    await show()
    create()
    expect((await screen.findByRole('alert')).textContent).toBe(
      'You need the right to create environment and action libraries in this team. Ask an administrator.',
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers no draft for a procedure Buzz could not build, and says what is wrong', async () => {
    await show(review({ packages: [{ procedureId: 'proc2', fileName: 'b' }], problems: ['Simple Syrup: no steps.'] }))
    expect((screen.getByRole('button', { name: 'Create draft' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Buzz could not build a draft of this procedure.')).not.toBeNull()
    expect(screen.getByText('Simple Syrup: no steps.')).not.toBeNull()
  })
})

describe('BuzzReview: loading', () => {
  it('says why when the review cannot be read', async () => {
    vi.mocked(buzzApi.getReview).mockRejectedValue(new ApiError(502, 'buzz_unavailable', {}))
    render(<BuzzReview job={job} onRerun={onRerun} />)
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Buzz is not answering. Check that the Buzz service is running, then try again.',
    )
  })

  it('says so when Buzz found no procedure in the document', async () => {
    const empty = review({ packages: [] })
    empty.result.procedures = []
    vi.mocked(buzzApi.getReview).mockResolvedValue(empty)
    render(<BuzzReview job={job} onRerun={onRerun} />)
    expect(
      await screen.findByText(
        'Buzz found no procedure in this document. If a section holds one, set its class to Procedure and read again.',
      ),
    ).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Create draft' })).toBeNull()
    expect(screen.getByLabelText('Class of Purpose')).not.toBeNull()
  })
})
