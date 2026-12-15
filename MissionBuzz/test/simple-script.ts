import type { ModelRequest } from '../src/model/client.ts';
import type { FakeScript } from '../src/model/fake.ts';

const mstep = (quote: string, verb: string, summary: string, extra: Record<string, unknown> = {}) => ({
  source_quote: quote, verb, summary, equipment: '', materials: [], parameters: [], ends_when: '', only_if: '', ...extra,
});

/** Answers a careful model would give for test/fixtures/simple.pdf, however often it is asked. */
export const simpleScript = (): FakeScript => ({
  classify: (req: ModelRequest) => ({ class: /Simple Syrup/.test(req.user) ? 'procedure' : 'background' }),
  steps: (req: ModelRequest) => (/Put 20 kg/.test(req.user)
    ? { steps: [
      mstep('Put 20 kg of water in the kettle and heat it to 85°C', 'heat', 'Heat water to 85°C', { equipment: 'kettle', materials: [{ name: 'water', amount: '20 kg' }], parameters: [{ name: 'temperature', value: '85°C' }] }),
      mstep('Add 30 kg of sugar and agitate for at least 10 minutes', 'add', 'Add sugar', { materials: [{ name: 'sugar', amount: '30 kg' }], parameters: [{ name: 'time', value: '10 minutes' }] }),
    ] }
    : { steps: [
      mstep('Cool the syrup until the temperature drops below 40°C', 'cool', 'Cool the syrup', { ends_when: 'the temperature drops below 40°C' }),
      mstep('Transfer the syrup to the holding tank if the lab approves the sample', 'transfer', 'Transfer to holding tank', { only_if: 'the lab approves the sample' }),
    ] }),
  structure: () => ({ parallel: [], decisions: [{ before_step: 4 }] }),
  actions: () => ({
    actions: [{ name: 'Heat', description: 'Heat the contents.' }, { name: 'Add Material', description: 'Add a material.' }, { name: 'Cool', description: 'Cool the contents.' }, { name: 'Transfer', description: 'Move the contents.' }],
    assignments: [{ step: 1, action: 'Heat' }, { step: 2, action: 'Add Material' }, { step: 3, action: 'Cool' }, { step: 4, action: 'Transfer' }],
  }),
  resource: () => ({ restricts: false, name: '', rule: 'binary exclusive use', limit: null }),
});
