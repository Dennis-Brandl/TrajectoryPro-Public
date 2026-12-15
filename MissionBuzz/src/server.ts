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

import { serve } from '@hono/node-server';
import { clearIncoming, createApp } from './api/app.ts';
import { auditJob } from './api/audit.ts';
import { loadConfig } from './config.ts';
import { JobQueue } from './job/queue.ts';
import { JobStore } from './job/store.ts';
import { askModel } from './model/client.ts';
import { purgeOldJobs, SettingsStore } from './settings.ts';

/** Starts the Buzz HTTP service. Only Mission Designer talks to it. */
function main(): void {
  const cfg = loadConfig();
  const settings = new SettingsStore(cfg);
  if (settings.damaged) console.error('The saved settings could not be read. Buzz uses the ones it was started with, and deletes no old jobs. Save the settings again in Mission Designer.');
  const store = new JobStore(cfg.dataDir);
  const queue = new JobQueue({ store, cfg: () => settings.current(), model: askModel, onFinished: (id) => auditJob(store, settings.current(), 'finished', id) });
  // Throws when there is no shared secret: the service never runs open.
  const app = createApp({ store, queue, cfg, settings });

  clearIncoming(cfg.dataDir);
  purgeOldJobs(store, settings);
  store.recordModel(cfg.model);
  setInterval(() => purgeOldJobs(store, settings), 60 * 60 * 1000).unref();
  queue.recover();

  serve({ fetch: app.fetch, port: cfg.port, hostname: cfg.host }, () => {
    const { model, modelUrl } = settings.current();
    console.log(`Buzz is listening on ${cfg.host}:${cfg.port}, using the model ${model} at ${modelUrl}.`);
  });
}

try {
  main();
} catch (e) {
  console.error(e instanceof Error ? e.message : 'Buzz could not start.');
  process.exit(1);
}
