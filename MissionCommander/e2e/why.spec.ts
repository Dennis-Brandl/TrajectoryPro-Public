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

// The Why? button (spec 2026-12-15) against the real engine: a step nobody may do, then the same
// step once a member with the role is signed in; and a step held up by a resource of another run.
import { test, expect, type Page } from '@playwright/test';
import { bootstrapFirstAdmin, signIn } from './helpers/auth';
import { ADMIN, STEWARD } from './helpers/db';
import { sharedResourceWorkflowPackage, uiWorkflowPackage } from './helpers/packages';
import { assignStewardToWorkCenter, createWorkCenter, load, signInPilot } from './helpers/pilot';

const ROLE = 'E2E Why Baker';

async function json<T>(page: Page, path: string): Promise<T> {
  const res = await page.request.get(path);
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as T;
}

/** Creates the role and makes it the only one allowed on every level of the workflow. */
async function restrictToNewRole(page: Page, wfName: string): Promise<string> {
  const created = await page.request.post('/api/roles', { data: { name: ROLE } });
  expect(created.status()).toBe(201);
  const roleId = ((await created.json()) as { role: { id: string } }).role.id;
  const { workflows } = await json<{ workflows: Array<{ id: string; name: string }> }>(page, '/api/workflows');
  const wf = workflows.find((w) => w.name === wfName)!;
  const view = await json<{ nodes: Array<{ nodeId: string }> }>(page, `/api/workflows/${wf.id}/allowed-roles`);
  const saved = await page.request.put(`/api/workflows/${wf.id}/allowed-roles`, {
    data: { nodes: view.nodes.map((n) => ({ nodeId: n.nodeId, roleIds: [roleId] })) },
  });
  expect(saved.ok()).toBeTruthy();
  return roleId;
}

async function createAndStart(page: Page, wfName: string) {
  await page.getByRole('button', { name: `Create runtime workflow from ${wfName}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create and Start', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function openRun(page: Page, rw: string) {
  await page.getByRole('tab', { name: 'Runtime' }).click();
  await page.getByRole('button', { name: 'All' }).click();
  await page.getByRole('button', { name: `${rw} details` }).click();
  return page.getByRole('dialog');
}

test('a step nobody may do says so, and Check again follows what changed', async ({ page, browser, request }) => {
  const wcName = 'E2E Why People WC';
  const wfName = 'E2E Why People';
  await bootstrapFirstAdmin(request);
  await signIn(page, ADMIN.email, ADMIN.password);
  await createWorkCenter(page, wcName);
  await load(page, uiWorkflowPackage({ localId: wfName, oid: 'e2e-why-people' }));
  await assignStewardToWorkCenter(page, wcName);
  const roleId = await restrictToNewRole(page, wfName);
  await createAndStart(page, wfName);

  const dialog = await openRun(page, 'RW-1');
  await dialog.getByRole('button', { name: 'Why? Fill Details' }).click({ timeout: 30_000 });
  await expect(dialog.getByText(`No member of this work center has the role ${ROLE}.`)).toBeVisible();

  // Give the steward the role: now somebody may do it, but they are not signed in to the Pilot.
  const { nodes } = await json<{ nodes: Array<{ id: string; name: string }> }>(page, '/api/work-centers');
  const { users } = await json<{ users: Array<{ id: string; email: string }> }>(page, '/api/users');
  const wcId = nodes.find((n) => n.name === wcName)!.id;
  const stewardId = users.find((u) => u.email === STEWARD.email)!.id;
  const granted = await page.request.put(`/api/work-centers/${wcId}/users/${stewardId}/roles`, { data: { roleIds: [roleId] } });
  expect(granted.ok()).toBeTruthy();
  await dialog.getByRole('button', { name: 'Check again' }).click();
  await expect(dialog.getByText('Nobody who may do Fill Details is online.')).toBeVisible();

  const operator = await browser.newContext();
  const pilot = await operator.newPage();
  await signInPilot(pilot, STEWARD.email, STEWARD.password);
  await pilot.getByRole('button', { name: wcName, exact: true }).click();
  await expect(pilot.getByText('Fill Details').first()).toBeVisible({ timeout: 30_000 });
  // The work center may hand the step to its only candidate; either way somebody has it in view.
  await expect(async () => {
    await dialog.getByRole('button', { name: 'Check again' }).click();
    await expect(dialog.getByText(/Fill Details is waiting for someone to claim it\.|is working on Fill Details\./)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await operator.close();
});

test('a step waiting for a resource names the run that holds it and opens it', async ({ page, request }) => {
  const wfName = 'E2E Why Resource';
  await bootstrapFirstAdmin(request);
  await signIn(page, ADMIN.email, ADMIN.password);
  await createWorkCenter(page, 'E2E Why Resource WC');
  await load(page, sharedResourceWorkflowPackage({ localId: wfName, oid: 'e2e-why-res', envOid: 'e2e-why-res-env' }));
  // Started in this order, so RW-1 takes the printer and RW-2 waits.
  await createAndStart(page, wfName);
  await createAndStart(page, wfName);

  const dialog = await openRun(page, 'RW-2');
  await dialog.getByRole('button', { name: 'Why? Use Printer' }).click({ timeout: 30_000 });
  await expect(async () => {
    await dialog.getByRole('button', { name: 'Check again' }).click();
    await expect(dialog.getByText('Use Printer is waiting for Printer.')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(dialog.getByText('RW-1 holds it, at step Use Printer.')).toBeVisible();

  // The run's own Why? lists the same cause, and the link opens the holder.
  await dialog.getByRole('button', { name: 'Why? RW-2' }).click();
  await expect(dialog.getByText('Use Printer is waiting for Printer.')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Open RW-1' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: /^RW-1/ })).toBeVisible({ timeout: 15_000 });
});
