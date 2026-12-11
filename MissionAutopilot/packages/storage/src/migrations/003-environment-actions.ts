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
import type { Migration } from './runner.js'

/**
 * Environments share actions. An action (one oid, one set of code versions)
 * can be included by any number of environments; `environment_actions` is
 * the many-to-many link, and saving code for the action changes it for every
 * environment that includes it.
 *
 * `actions.environment_oid` stays as the action's home environment (the one
 * that first brought it in; console links and .WFaction exports read it).
 * Its foreign key is dropped: deleting the home environment must not cascade
 * away an action another environment still includes — the delete route
 * re-homes it instead.
 */
export const migration: Migration = {
  name: '003-environment-actions',

  async up(q) {
    await q.query(`
      CREATE TABLE environment_actions (
        environment_oid text NOT NULL REFERENCES environments(oid) ON DELETE CASCADE,
        action_oid text NOT NULL REFERENCES actions(oid) ON DELETE CASCADE,
        PRIMARY KEY (environment_oid, action_oid)
      )
    `)
    await q.query(`CREATE INDEX idx_environment_actions_action ON environment_actions(action_oid)`)
    await q.query(`
      INSERT INTO environment_actions (environment_oid, action_oid)
        SELECT environment_oid, oid FROM actions
    `)
    await q.query(`ALTER TABLE actions DROP CONSTRAINT IF EXISTS actions_environment_oid_fkey`)
  },
}
