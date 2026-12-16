# Mission Commander Help Guide

Mission Commander is where Trajectory Pro Mission Control workflows are put to work. It holds the workflow and environment packages exported from Mission Designer, organizes them into work centers, decides who may act on each step, and starts runtime workflows. It then lets you monitor, control and review those runs while Mission Pilot operators do the work and Mission Engine executes it.

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Screen Layout](#2-screen-layout)
3. [Access Levels and Permissions](#3-access-levels-and-permissions)
4. [Work Centers](#4-work-centers)
5. [Loading Packages](#5-loading-packages)
6. [Work-Center Packages (.WFcenterX)](#6-work-center-packages-wfcenterx)
7. [Users](#7-users)
8. [Roles](#8-roles)
9. [Workflows](#9-workflows)
10. [Environments](#10-environments)
11. [Dispatch and Auto-claim](#11-dispatch-and-auto-claim)
12. [Creating Runtime Workflows](#12-creating-runtime-workflows)
13. [Monitoring and Controlling Runtime Workflows](#13-monitoring-and-controlling-runtime-workflows)
14. [Resources and Value Properties](#14-resources-and-value-properties)
15. [E-signatures](#15-e-signatures)
16. [History](#16-history)
17. [Mission XO](#17-mission-xo)
18. [Workflow Schedules](#18-workflow-schedules)
19. [Settings](#19-settings)
20. [File Format Reference](#20-file-format-reference)

---

## 1. Getting Started

### First Run

When Mission Commander starts with no administrator account, it opens on **Create the first administrator**. Enter a name, an email address and a password (at least 8 characters), then click **Create administrator**. Once that account exists, public sign-up closes: every further account is created by an administrator from the **Users** area.

Two more screens follow:

- **Starting work centers**: type one work center name, or several separated by commas (for example `Line 1, Line 2, Warehouse`), and click **Add**. Each one is created as a top-level work center. This screen is optional; click **Skip** to add work centers later.
- **Starting roles**: type one role name, or several separated by commas (for example `Time Sheet Approver, Entry Clerk, Line 2 Operator, Warehouse Supervisor`), and click **Add**, or click an example to add it. At least one role is required; **Finish** opens Mission Commander once one exists.

If setup is left part way through, signing in again as the administrator returns to these screens.

### Signing In

1. Open Mission Commander in your browser.
2. Enter your email and password and click **Sign In**.
3. Click **Sign out** in the top-right corner to end your session.

### From Package to Running Workflow

The usual path through the application:

1. **Create a work center** (**Work Centers** area, **New Work Center**) for the place where the work is done.
2. **Create user accounts** (**Users** area, **New User**), then add the users as members on the work center's **Users** tab.
3. **Load packages** exported from Mission Designer into the work center with **Load packages…**. These are `.WFmasterX` workflow packages and any `.WFenvirX` environment packages.
4. **Connect action servers.** On the work center's **Env Specs** tab, an administrator enters the Mission Autopilot server address for each environment.
5. **Decide who may act.** Create roles and give them to members in the work center. Then use **Roles…** on the **Workflows** tab to limit interactive steps to those roles. This is optional: steps without roles are open to every member.
6. **Grant Mission System Commander** to the members who start and control runs.
7. **Create a runtime workflow** with **Create Runtime Workflow…** and start it.
8. Operators sign in to **Mission Pilot**, choose the work center, and claim and complete their steps.
9. **Monitor and control** the run from the **Runtime** area, and review it afterwards in **History**.

---

## 2. Screen Layout

```
+-----------------------------------------------------------------------------+
| [icon] Mission Commander  version    Help | Theme | Settings | Name | Sign out |
+------+-------------------+--------------------------------------------------+
| Rail | Hierarchy Pane    | Detail Panel                                     |
|      |                   |                                                  |
| WC   | tree or list for  | details, tabs and actions for the item           |
| RT   | the selected area | selected in the Hierarchy Pane                   |
| US   |                   |                                                  |
| WF   |                   |                                                  |
| EN   |                   |                                                  |
| RO   |                   |                                                  |
| HI   |                   |                                                  |
+------+-------------------+--------------------------------------------------+
```

![Mission Commander with a work center selected: icon rail, work-center tree and detail panel](/help-images/2-screen-layout.png)

- **Top bar** -- the app icon (click it to open About), the name **Mission Commander**, its version, and **Open Mission XO** (opens [Mission XO](#17-mission-xo) in a new tab). On the right, in this order: **Help** (opens this guide in a new tab), the light/dark theme toggle, **Settings** (the gear icon), your display name, and **Sign out**.
- **Icon rail** (far left) -- switches between the areas of the application. Click the active rail item again to hide or show its tree.
- **Hierarchy Pane** (left) -- the tree or list for the selected area
- **Detail Panel** (right) -- details, tabs and actions for whatever you select. **History** and **Settings** use the full width instead of a tree and detail panel.

Settings and Help used to sit on the rail. Settings moved to the gear in the top bar, and Help moved from the foot of the rail to the top bar.

When nothing is selected, the Detail Panel shows this diagram of how Mission Commander's parts relate.

![Diagram: master workflows are loaded into work centers, runtime workflows execute in work centers and use environments, users are assigned to work centers and given roles, and UI steps are assigned to roles](/help-images/work-center-relationships-diagram.png)

### Icon Rail

| Button           | Hierarchy Pane shows                                                    |
| ---------------- | ----------------------------------------------------------------------- |
| **Work Centers** | The work-center tree                                                    |
| **Runtime**      | The work-center tree with each work center's active runtime workflows   |
| **Schedules**    | The work-center tree with each work center's schedules that are on      |
| **Users**        | Every user account                                                      |
| **Workflows**    | Every loaded workflow, grouped by work center                           |
| **Environments** | Every loaded environment spec, grouped by work center                   |
| **Roles**        | Every role                                                              |
| **History**      | Finished runs across all work centers (full width, no selection needed) |

**Settings** (the gear in the top bar) opens the system-wide settings, also full width. **Help** (top bar) opens this guide in a new browser tab.

### Disabled Controls

A control you are not allowed to use is shown disabled. Hover over it to see what it requires, for example _Requires work_center:edit_ or _Requires Mission System Commander_. See [Access Levels and Permissions](#3-access-levels-and-permissions).

### Live Views

Runtime and shared-state views refresh themselves every few seconds. If the server cannot be reached, they keep showing the last data received with the notice _Live view unavailable — showing last known state_.

---

## 3. Access Levels and Permissions

Two independent kinds of permission govern what you can do: a system-wide **access level**, and the per-work-center **Mission System Commander** flag.

### Access Levels

Every user has exactly one access level:

| Access level      | What it allows                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Administrator** | Everything. Only administrators can create users, change access levels, set passwords, enable or disable accounts, manage sessions, impersonate, set action-server addresses and trust, and purge history. |
| **Steward**       | Everything except managing user accounts. Stewards can create, edit and delete work centers, load and delete workflows and environments, assign members and roles, manage roles, and edit user names. |
| **Viewer**        | Read-only access to everything                                                                                                                                                                                            |

Tooltips name the specific right a control needs:

| Right                                        | Needed for                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `work_center:create`                         | New work center, new child work center, importing a work-center package as a new work center |
| `work_center:edit`                           | Editing a work center; merging a work-center package into an existing one                     |
| `work_center:delete`                         | Deleting a work center                                                                        |
| `work_center:link`                           | Adding and removing members, members' roles, the Mission System Commander flag, allowed roles |
| `workflow:create`                            | Loading packages                                                                             |
| `workflow:edit`                              | A workflow's dispatch policy and auto-claim overrides                                        |
| `workflow:delete`                            | Deleting a workflow                                                                          |
| `environment:delete`                         | Deleting an environment spec                                                                 |
| `user:edit`                                  | Changing a user's display name and login name                                                |
| `access:create`                              | Creating a user                                                                              |
| `access:edit`                                | Access level, **Set password**, **Enable**/**Disable**, **Sessions**, **Impersonate**        |
| `role:create`, `role:edit`, `role:delete`    | Creating, editing and deleting roles                                                         |
| `settings:edit`                              | Saving settings                                                                              |

Administrators hold every right. Stewards hold every right except the `access:` rights. Viewers hold only read rights.

### Mission System Commander

**Mission System Commander** is a flag on a work-center member, set with the checkbox on the work center's **Users** tab. It lets that member operate the work center's runs:

- Create runtime workflows
- Start, pause, resume, stop, abort and delete runtime workflows
- Assign an offered step to an operator, force-release a claimed step, and force a waiting gate to complete
- Release, reset and clear resources, cancel waits, and edit live value properties
- Delete that work center's history entries

Administrators count as Mission System Commanders in every work center. For everyone else the flag is independent of access level: it applies only in the work center where it is set.

### Impersonation

An administrator can click **Impersonate** on another user's detail page to use Mission Commander exactly as that user would. An amber banner reading _Impersonating \<name\>_ stays visible the whole time; click **Stop impersonating** to return to your own account. Other administrators, disabled users and your own account cannot be impersonated.

---

## 4. Work Centers

A **work center** is a place where work is done, such as a line, a cell, a lab or a desk. It owns:
- the workflows and environments loaded into it;
- its members and the roles they hold there;
- the runtime workflows it executes;
- its shared resources and value properties.

Work centers are arranged in a tree.

### The Work-Center Tree

- **New Work Center**, under the _Work Centers_ heading, creates a top-level work center.
- **＋** on a row creates a child of that work center.
- **Import Work Center Package** imports a `.WFcenterX` work-center package. See [Work-Center Packages](#6-work-center-packages-wfcenterx).
- The arrow on a row expands it to show its child work centers, followed by its loaded workflows in italics.
- Click a name to open the work center in the Detail Panel.

### Creating and Editing a Work Center

| Field                          | Description                                                                                                          |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| **Name**                       | Required                                                                                                             |
| **Type**                       | Optional ISA 88 type. Pick a suggestion or type your own (up to 50 characters)                                       |
| **Description**                | Optional                                                                                                             |
| **Dispatch policy**            | The default way operators are suggested for steps. See [Dispatch and Auto-claim](#11-dispatch-and-auto-claim)          |
| **Auto-claim follow-on steps** | When on, steps that follow a claimed step are claimed for the same operator automatically                             |
| **Parent**                     | Edit only: move the work center under a different work center, or to the top level                                    |
| **Time zone**                  | The zone its schedules run in, such as America/Chicago. A new work center starts with your browser's zone. Blank uses the deployment's zone |
| **Sort order**                 | Orders sibling work centers                                                                                          |

The **Type** suggestions are Enterprise, Site, Area, Plant Area, Work Unit, Device, Process Cell, Unit, Production Line, Production Unit, Storage Zone, Storage Unit and Equipment. Custom names are allowed, and the type is optional. It is shown after the work center's name in the hierarchy (for example, _Line 1 · Production Line_) and in the detail panel.

### The Work-Center Detail Panel

The header shows the work center's name, its dispatch policy and its auto-claim setting, with these buttons:

![Work-center detail panel: header, settings summary and the Workflows tab](/help-images/4-work-center-detail.png)

| Button              | Action                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------- |
| **Load packages…**  | Load Mission Designer packages into this work center. See [Loading Packages](#5-loading-packages) |
| **Save package…**   | Download this work center and everything beneath it as a `.WFcenterX` package                  |
| **Edit**            | Open the work-center dialog                                                                   |
| **Delete**          | Delete the work center                                                                        |

Below the header are ten tabs:

| Tab              | Contents                                                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Workflows**    | Workflows loaded here: name, version, lifecycle state, and how many roles are allowed. Row actions are **Roles…** (see [Allowed Roles](#allowed-roles)), **Create Runtime Workflow…** and delete (trash icon) |
| **Env Specs**    | Environment specs loaded here: name, version, state, and the **Action Server** address used for each environment                                                                                                           |
| **Runtime**      | Cards for this work center's runtime workflows. See [The Work Center's Runtime Tab](#the-work-centers-runtime-tab)                                                                                                         |
| **History**      | This work center's finished runs. See [History](#16-history)                                                                                                                                                              |
| **Schedules**    | Workflow Schedules that start runs by themselves. See [Workflow Schedules](#18-workflow-schedules) |
| **Env Resources** | This work center's shared resources and value properties. See [Resources and Value Properties](#14-resources-and-value-properties)                                                                                        |
| **Users**        | Members: name and email, login name, roles held here (**Roles…**), access level, the **Mission System Commander** checkbox, and **✕** to remove the member. **＋ Add User** adds a member |
| **Roles**        | The roles used by this work center's workflows, as allowed roles or e-signature roles                                                                                                                                      |
| **Branding** | This work center's colours and logo overrides |
| **Controls** | Which other work centers' runtimes this one may control, and which may control it. See [Control grants](#control-grants) |

### Adding Members

On the work center's **Users** tab, click **＋ Add User**, search for the user and click **Link**. To remove a member, click **✕** on their row. A user can belong to any number of work centers.

![Users tab: members with their roles, access level and the Mission System Commander checkbox](/help-images/4-users-tab.png)

### Connecting Action Servers

An environment's actions and Action Properties are provided by an action server such as Mission Autopilot. To connect one, an administrator opens the work center's **Env Specs** tab, types the server address in each environment's **Action Server** field, and clicks **Save**. Other users see the address read-only.

The address applies to this work center only, so the same environment can use different servers in different work centers. When **Action server trust** is Strict and the address is not in the allowed list, it is flagged _Not in the allowed action servers list_. The engine will not contact that server until an administrator adds it (see [Settings](#19-settings)).

**Distributed Workflow Management.** The Distributed Workflow actions run on the service at
`http://mission-broker:3007`. To use them in a work center: add that address to the
action-server allowlist in **Settings**, then bind the work center's *Distributed Workflow
Management* environment to it on the **Env Specs** tab. Reaching another work center also needs a
grant on the **Controls** tab.

### Control grants

The **Distributed Workflow** actions let a running workflow create, start, stop, abort, suspend and
unsuspend other runtime workflows, read their state and outputs, and wait for them to finish. A
workflow may always do this inside its own work center. To reach another work center, an
administrator grants it on the **Controls** tab of the work center whose runtimes will do the
controlling:

- **Only runtimes it created** — it may create runtimes in the other work center and command the
  ones it (or a runtime it created) started.
- **Any runtime** — it may also command runtimes it did not create.

Reading a runtime's state or outputs, and waiting for it, needs either kind of grant. The tab also
lists the work centers that may control runtimes here.

### Deleting a Work Center

A work center with child work centers cannot be deleted; delete the children first. If the work center still holds workflows, environment specs, runtime workflows or schedules, the dialog lists how many of each. **Delete anyway** then destroys all of them, including their execution history.

---

## 5. Loading Packages

Mission Designer exports a workflow as a **Workflow Package** (`.WFmasterX`) and an environment as a **Single Environment Package** (`.WFenvirX`). To make them usable in a work center, load them into it:

1. Select the work center and click **Load packages…**.
2. Choose one or more `.WFmasterX` and `.WFenvirX` files.
3. Optionally, tick other work centers under **Also load into** to load the same files there too.
4. Click **Load**.

### Load Results

The **Load results** dialog has one row for each file in each target work center:

![Load results dialog after loading three packages](/help-images/5-load-results.png)

| Status              | Meaning                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| **loaded**          | Added to the work center                                                                              |
| **replaced**        | A Draft, In Test or In Review package was re-loaded and the loaded copy was updated in place          |
| **already present** | The same specification at the same version and state is already in that work center; nothing changed |
| **failed**          | Not loaded; the reason is shown. The other files still load                                           |

For a workflow the row also reports its number of nodes, UI steps and environments, plus:

- **roles carried over** -- allowed roles copied from an earlier version (see [New Versions Keep Their Settings](#new-versions-keep-their-settings))
- **Roles created for e-signatures** -- roles named by the workflow's e-signature elements that did not exist yet (see [E-signatures](#15-e-signatures))
- **Roles not carried over (no matching node)** -- allowed roles from the earlier version that could not be placed in the new one
- warnings, shown in amber

For a replaced workflow the row also says how many steps were **removed** (and how many role grants were dropped with them) and how many were **kept until running runtimes finish**. A replaced environment lists the **Updated workflows** that picked it up.

For an environment package, every environment spec inside it is listed with its own status.

### Re-loading a Package

- Re-loading a Draft, In Test or In Review package at the same version replaces the loaded copy. Runtime workflows already created keep the copy they started with.
- Re-loading an environment updates the linked Draft, In Test and In Review workflows.
- A re-load replaces only when the OID, version **and** state all match; a different state is a separate entry. Re-loading an identical package stays _already present_ with _No changes since the last load._
- Re-loading a workflow updates only that workflow's own copy of its environments (and the work center's environment row), never other workflows. Load the environment package itself to update every linked workflow.
- Re-loading an older Draft workflow package also puts its embedded environment copy back into the work center's environment row.
- Loading a **new** workflow does the same for its embedded environments: a Draft, In Test or In Review environment already in the work center at the same version is updated to the workflow's copy. Released environments are never changed. Other workflows that use that environment see the updated copy in the Environments area, but their own embedded copies change only when they are re-loaded.
- Released versions (Approved, Effective, Superseded, Obsolete) cannot be replaced; a duplicate shows _Version … is already loaded; raise the version to load changes._ Give the package a new version number in Mission Designer to load changes.

### Load Warnings

Load checks never block a load. They add warnings, in amber, when:

- an environment's action server address is filled in but is not a valid URI;
- an environment the workflow uses has no action server bound in the target work center;
- an environment is bound to an action server that is not on the allowlist (not checked in Loose trust mode).

If the checks themselves cannot run, the row says _Load checks could not be run._ The load itself is unaffected.

### Versions and States

Each load creates an independent entry, identified by the specification's OID, version and lifecycle state (Draft, In Test, In Review, Approved, Effective, Superseded, Obsolete). A work center can therefore hold several versions of one workflow side by side. Each is listed separately and each can start runtime workflows.

### New Versions Keep Their Settings

When you load a new version of a workflow that is already in the work center (the same OID), Mission Commander copies the operator settings from the most recently loaded earlier entry:

- the workflow's **dispatch policy** and **auto-claim** overrides, when they were set;
- its **allowed roles**, matched by each workflow level's path of names.

A level that was renamed, moved or removed, or whose path is ambiguous, cannot be matched. It is listed under _Roles not carried over_ and needs its roles set again.

---

## 6. Work-Center Packages (.WFcenterX)

A **work-center package** copies a work center and everything beneath it to another Mission Commander installation. It contains:
- the work-center tree and each work center's settings, including its ISA 88 **Type**;
- the workflows and environments loaded into each work center, and the links between them;
- each work center's own shares, counts and names for its resources (see [The Work Center's Own Count and Names](#the-work-centers-own-count-and-names));
- the roles and the allowed-role grants.

It contains **no user accounts**, and no runtime workflows, history or operator presence.

### Saving a Package

1. Select the work center and click **Save package…**.
2. Under **Include**, choose **Every entry** or **Effective entries only**.
3. Check the preview: counts of work centers, workflows, environments, roles and role grants, plus any warnings.
4. Click **Download**.

### Importing a Package

1. In the **Work Centers** area, click **Import Work Center Package** and choose the `.WFcenterX` file.
2. Choose how to import it:
   - **Create new work center** -- pick a **Parent work center**, or _(as a new root)_, and click **Import**. The import is refused if a work center of the same name already exists there.
   - **Merge into existing work center** -- pick the **Target work center** and click **Preview merge**. Mission Commander shows what the merge would change without writing anything. Click **Merge** to apply it.
3. The report lists:
   - work centers created or matched;
   - workflows, environments, links, roles and role grants created, and how many were already present;
   - any role grants that could not be applied;
   - warnings recorded when the package was saved.

![Import package dialog in merge mode, showing what the merge would change](/help-images/6-import-package.png)

**How a merge behaves:**
- **It only adds.** It never deletes a work center, workflow, environment, link, role or grant.
- **The package's settings win.** Where a work center or workflow entry already exists, the package's settings, such as its dispatch policy, replace the target's. The preview lists each such change under **Config changes**.
- **The target's extra grants stay.** Grants that exist only on the target are listed as kept.
- **Work center types follow the package.** A typed work center in the package sets the target's type, and an untyped one clears it. A package saved before types existed leaves the target's types unchanged.
- **Resource counts and names follow the package.** Each change is listed under **Config changes**, for example `Resource "Scales" count 2 → 4`. A name that a running workflow holds stays held until it is released. A raised count or a new name reaches workflows already waiting for that resource the next time it is released; if nothing holds it, use **Change count…** or **Change names…** on the Resources tab after the merge, which hands it out at once. A package saved before this was added leaves the target's values unchanged.

When a package is imported, either way, a resource it names that the work center does not have (or has as a different type) is skipped and listed in the warnings. A value that differs from what loading the environments gave shows **Set in Commander by** the person importing.

---

## 7. Users

Select **Users** on the icon rail to list every account alphabetically. Disabled accounts are marked _disabled_.

### Creating a User

An administrator clicks **New User** and enters:

| Field                | Description                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Email**            | What the user signs in with                                                                                                                         |
| **Display name**     | The name shown throughout the suite                                                                                                                 |
| **Login name**       | A short name the user types when signing an e-signature. Lowercase letters, digits, dot, underscore and hyphen; 2–64 characters; starts with a letter or digit |
| **Initial password** | At least 8 characters                                                                                                                               |
| **Access level**     | administrator, steward or viewer                                                                                                                    |

### The User Detail Panel

The header shows the user's name, email and login name, with these controls:

| Control              | Who can use it | Action                                                           |
| -------------------- | -------------- | ---------------------------------------------------------------- |
| **Edit**             | `user:edit`    | Change the display name and login name                           |
| **Access level**     | Administrators | Change the access level (not your own)                           |
| **Set password**     | Administrators | Set a new password; the user is signed out of every session      |
| **Disable / Enable** | Administrators | Disable or re-enable the account (not your own)                  |
| **Impersonate**      | Administrators | See [Impersonation](#impersonation)                              |

Tabs:

- **Work Centers** -- every work center the user belongs to, whether they are Mission System Commander there, and the roles they hold there. **Add Work Center** adds the user to another work center. The **Mission System Commander** box grants or takes away that right in a work center. **Add Role** opens the roles dialog for that work center. **✕** removes the user from the work center, along with the roles they held there, after you confirm. These are the same changes as on the work center's **Users** tab, and need the same right.
- **Sessions** (administrators) -- the user's active sign-ins, with created and expiry times. **Revoke** ends one and **Revoke all** ends every one. Your own current session is marked _Current_.

---

## 8. Roles

A **role** names a responsibility, such as _Mixer Operator_ or _Quality Approver_. Roles do two jobs:

- **Restricting steps.** A workflow's interactive steps can be limited to certain roles. See [Allowed Roles](#allowed-roles).
- **E-signatures.** An e-signature element can require the signer to hold a role. See [E-signatures](#15-e-signatures).

Roles are defined once for the whole system, but they are **held per work center**. A user who is a _Quality Approver_ in one work center holds nothing in another until given the role there.

### Managing Roles

- **New Role** in the **Roles** area creates a role with a name and an optional description.
- **Edit** renames a role or changes its description.
- **Delete** removes a role and takes it away from every member who holds it. A role that a loaded workflow still uses, as an allowed role or as an e-signature role, cannot be deleted.

### Giving a Role to a Member

Use either of these:

- On the work center's **Users** tab, click **Roles…** on the member's row.
- On the user's **Work Centers** tab, click **Add Role** on the work center's row.

Tick the roles the member holds in that work center and click **Save**.

### The Role Detail Panel

- **Users** -- for each work center, the members who hold the role, with their login names
- **Workflows** -- the workflows that restrict steps to this role (read-only)

### Allowed Roles

On a work center's **Workflows** tab, **Roles…** opens **Allowed roles — \<workflow\>**. It lists each level of the workflow that contains interactive steps (User Interaction and Yes/No steps): the workflow itself and each child workflow, indented as they are nested. Tick the roles that may act on the interactive steps at each level, then click **Save**.

![Allowed roles dialog for a workflow](/help-images/8-allowed-roles.png)

- A level with no roles ticked uses the roles of the nearest enclosing level that has some.
- Parent levels that contain no interactive steps of their own are listed too, marked _applies to nested steps_. Roles ticked there apply to the child workflows beneath them.
- When no enclosing level has roles, every member of the work center may act on the step.
- The **Roles** column on the **Workflows** tab counts the distinct roles allowed anywhere in the workflow.

---

## 9. Workflows

Select **Workflows** on the icon rail to list every loaded workflow, grouped by work center, with its version and state. Each workflow entry belongs to exactly one work center.

### The Workflow Detail Panel

The header has **Create Runtime Workflow…** (Mission System Commander) and **Delete**. Below it are three tabs:

- **Overview** -- version, state (hover to see the effective date), owning work center (click to open it) and OID, plus two sections:
  - **Operator dispatch** -- the workflow's **Dispatch policy** and **Auto-claim follow-on steps**. Each can be _Inherit work-center default_ or an override (requires `workflow:edit`).
  - **Mission Designer provenance** -- the Mission Designer library the workflow was exported from.
- **Environments** -- the environment specs the workflow embeds; click one to open it.
- **Diagram** -- a read-only diagram of the workflow, drawn in the notation it was designed in (Flowchart, BPMN or ISA 88).

A workflow's ISA 88 type (Procedure, Operation, Phase and so on) is set in Mission Designer and shown here after the workflow's name in the list and as **Type** under the title in the detail panel. It cannot be changed in Mission Commander. Only a top-level workflow's type is shown; the types of its child workflows stay inside the workflow. A workflow loaded before it had a type shows none until it is re-exported from Mission Designer and loaded again.

### Deleting a Workflow

**Delete** removes the entry from its work center permanently. It is blocked while the workflow has runtime workflows or schedules; delete those first.

---

## 10. Environments

Select **Environments** on the icon rail to list every loaded environment spec, grouped by work center.

The environment detail panel has a **Delete** button, which is blocked while runtime workflows or schedules depend on the spec. It also has six tabs:

- **Overview** -- version, state, owning work center, OID, and Mission Designer provenance
- **Actions** -- the actions this environment provides, with library, version, inputs and outputs
- **Workflows** -- the workflows that use this environment spec
- **Resources** -- live state of the shared resources this environment declares. Commanders can change a resource's shares, count or names here (see [The Work Center's Own Count and Names](#the-work-centers-own-count-and-names))
- **Value Properties** -- live values of the shared value properties this environment declares, plus any it registered in the work center. Commanders can edit a value here
- **Action Properties** -- the action properties this environment hands its actions: one row per entry, with its value. These come from the loaded spec and are read-only; change them in Mission Designer and load the environment again

The Overview also has an **Action server** section. It shows the server the environment declares in Mission Designer next to this work center's binding, which is the server calls actually use. It warns when no server is bound, or when the bound address is not on the action-server allowlist.

Loading an environment registers its resources and value properties in the work center as **shared state**. Every runtime workflow in that work center then works with the same resource pools and values (see [Resources and Value Properties](#14-resources-and-value-properties)). Some declared resources or value properties may not be registered yet; a notice then names them: _Declared but not registered … Re-load this environment spec to register them._

---

## 11. Dispatch and Auto-claim

When a runtime workflow reaches an interactive step, the step is **offered** to the operators who may act on it. Those are the work center's members who hold one of the step's allowed roles, or every member when the step has none. Offered steps appear under **Available** in Mission Pilot, and any eligible operator can **claim** one. A claimed step moves to that operator's **My tasks**. They can complete it, or **release** it for someone else.

### Dispatch Policy

For a step restricted to roles, the dispatch policy **suggests** one operator. The suggestion never stops another eligible operator from claiming the step. Only operators who are online in Mission Pilot at that work center are considered, and steps open to every member get no suggestion.

| Policy                              | Suggested operator                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **least_queued_steps** (default)    | The online candidate who currently holds the fewest claimed steps                                      |
| **highest_priority**                | The online candidate with the highest member priority. Mission Commander does not yet let you set priority, so all members tie |
| **round_robin**                     | Currently behaves like least_queued_steps                                                               |
| **fewest_active_instances**         | Currently behaves like least_queued_steps                                                               |
| **manual**                          | No suggestion; operators pull work themselves                                                          |

The work center sets the default. A workflow can override it on its **Overview** tab.

### Auto-claim Follow-on Steps

**Auto-claim follow-on steps** can be turned on for the whole work center, or overridden per workflow. When it is on:

- **Chains.** Once an operator claims a step, the later interactive steps at the same workflow level are claimed for that same operator automatically. This includes steps in parallel branches, and continues past actions, scripts and waits in between. The operator must still be online in the work center, still be a member, and hold a role the step allows; otherwise the step is offered normally.
- **Child workflows.** A child workflow's first interactive step is offered normally, because its roles may differ. The parent's chain resumes at the parent's next step.
- **Sole candidate.** When exactly one eligible operator is online in the work center, every interactive step is claimed for them. That includes the first step of a run and the first step of a child workflow. Steps already waiting are claimed as soon as that operator comes online.
- **Released steps.** A step an operator releases, or that a Mission System Commander force-releases, is never automatically claimed back to the same operator. That operator can still claim it again by hand.

---

## 12. Creating Runtime Workflows

A **runtime workflow** is one run of a loaded workflow, identified by a **runtime ID**. By default these are numbered **RW-1**, **RW-2**, … within the work center; a work center can define its own format instead. Creating one requires Mission System Commander in the workflow's work center.

![Create Runtime Workflow dialog](/help-images/12-create-runtime-workflow.png)

1. Click **Create Runtime Workflow…**, either on the workflow's row on the work center's **Workflows** tab or on the workflow's detail page.
2. The dialog lists the workflow's **starting parameters**, with any literal defaults already filled in; edit them as needed. A parameter that reads a property shows _Resolved at start: \<property\>_: leave it blank to use that value, or type a value to use instead.
3. Click **Create and Start** to start the run at once, or **Create and Wait** to create it now and start it later.

### Runtime ID Format

A work center's **Edit** dialog has a **Runtime ID format** field. Leave it blank for the default (**RW-1**, **RW-2**, …), or build your own from literal text and these tokens:

| Token                    | Inserts                                                             |
| ------------------------ | -------------------------------------------------------------------- |
| `{YYYY}` / `{YY}`        | 4- or 2-digit year                                                    |
| `{MM}` / `{DD}`          | 2-digit month / day                                                   |
| `{HH}` / `{mm}` / `{ss}` | 2-digit hour (24-hour) / minute / second                              |
| `{WC}`                   | The work center's name, shortened to letters, digits and `-`          |
| `{SEQ}` or `{SEQ:n}`     | A sequence number, zero-padded to `n` digits when a width is given    |

`{SEQ}` is required — it is what keeps IDs unique — and can appear only once. `{WC}` and `{SEQ}` cannot sit directly next to each other with nothing between them (a work-center rename could otherwise blur the boundary between the two and reproduce an earlier ID). The Edit dialog previews the next few IDs live as you type.

The sequence restarts at 1 whenever the rendered date/time portion of the format changes. For example, `{YYYY}{MM}{DD}-{SEQ:3}` restarts every day; a format with no date/time token never restarts.

> **A run's ID is fixed the moment it is created and never changes afterwards.** Editing a work center's format only affects runs created after the edit — every run created before it keeps the ID it was given.

### Runtime Workflow Statuses

| Status        | Meaning                                                  |
| ------------- | -------------------------------------------------------- |
| **Waiting**   | Created with **Create and Wait**; not started yet        |
| **Starting**  | Start requested                                          |
| **Started**   | Running                                                  |
| **Pausing…**  | Pause requested; running actions are being paused. If an action server can't be reached, the run waits up to 2 minutes, then shows Paused with a warning on that step: its action may still be running. A run may briefly go from Paused back to Pausing… while the engine retries. |
| **Paused**    | Paused. Operators can still complete their steps in Pilot; the results are kept, and the workflow continues from them when you resume. |
| **Resuming…** | Resume requested                                         |
| **Stopping…** | Stop requested; the run is ending cleanly. If an action server can't be reached, the STOP is sent as soon as it answers. |
| **Stopping (running cleanup)** | A stop was requested and the workflow's **Operator Stop** cleanup is running. The run ends as Stopped when the cleanup finishes. |
| **Stopped**   | Ended by a stop                                          |
| **Aborting…** | Abort requested                                          |
| **Aborting (running cleanup)** | An abort was requested and the workflow's **Operator Abort** cleanup is running. The run ends as Aborted when the cleanup finishes. |
| **Aborted**   | Ended by an abort                                        |
| **Completed** | Finished normally                                        |
| **Errored**   | Ended by an error that no TRY rule caught                |

---

## 13. Monitoring and Controlling Runtime Workflows

Two places show live runs. The **Runtime** area shows one run in full detail. A work center's **Runtime** tab gives an overview of all of that work center's runs.

### The Runtime Area

Select **Runtime** on the icon rail. The Hierarchy Pane shows the work-center tree. Each work center row carries a count, and beneath it are its active runtime workflows (**runtime ID · workflow name**, with a status badge). Click a run to open it. The Detail Panel then shows the following sections.

![Runtime area: runtime workflows by work center, with the live diagram of the selected one](/help-images/13-runtime-area.png)

- **Header** -- the run's runtime ID, workflow name and version, and status
- **Controls** -- **Pause**, **Resume**, **Request stop** and **Abort** (Mission System Commander). Each is enabled only when it applies to the current status; **Request stop** and **Abort** ask for confirmation.
- **Summary** -- master workflow, when the run was created and by whom, when it was queued, started and finished, and **Open work center**
- **Live diagram** -- see below
- **Resources** -- the resources this run uses
- **Active steps** -- each step with its type and state, the operator holding it with a presence dot (green online, amber away, grey offline), and any error. **Assign…** appears on an offered step and **Force release** on a claimed step. **Why?** explains what a step is waiting on: see [Why?](#why----what-a-run-or-step-is-waiting-on).
- **Signatures** -- **Show signatures (n)** lists every e-signature attempt on the run (hidden when there are none)
- **Value properties** -- the run's own values under **Workflow** (and **Child · \<name\>** for each child workflow), plus the work center's **Shared (environment)** values

| Control          | Enabled when the run is                                   | Effect                        |
| ---------------- | --------------------------------------------------------- | ----------------------------- |
| **Pause**        | Started                                                   | Pauses the run                |
| **Resume**       | Paused                                                    | Resumes a paused run          |
| **Request stop** | Started, Pausing or Paused                                | Ends the run cleanly          |
| **Abort**        | Starting, Started, Pausing, Paused, Resuming, Stopping or Stopping (running cleanup) | Ends the run immediately (runs the Operator Abort cleanup first, if the workflow has one) |
| **Stop now (skip cleanup)** | Stopping (running cleanup), or Stopping when the workflow defines an Operator Stop | Halts the cleanup steps and finishes the stop now |
| **Abort now (skip cleanup)** | Aborting (running cleanup), or Aborting when the workflow defines an Operator Abort | Halts the cleanup steps and finishes the abort now |

#### Cleanup on Stop and Abort

A workflow runs cleanup only when its author gave it an **Operator Stop** or **Operator Abort** handler in the Designer. Without one, **Request stop** and **Abort** behave as they always have. With one, the run shows **Stopping (running cleanup)** or **Aborting (running cleanup)** while the handler's steps run, then ends as Stopped or Aborted, never Errored. During a stop cleanup, **Request stop** is not offered; **Abort** is, and it escalates to the Operator Abort cleanup. **Stop now (skip cleanup)** and **Abort now (skip cleanup)** appear only while a cleanup can be running; both ask for confirmation, and the cleanup steps are halted.

#### The Live Diagram

The diagram colors each step by its state and refreshes every two seconds:

| Color      | State     |
| ---------- | --------- |
| Grey       | Idle      |
| Light blue | Waiting   |
| Blue       | Executing |
| Yellow     | Paused    |
| Green      | Completed |
| Red        | Errored   |

- Click a step to see its type, state, who holds it and any error. From there a Mission System Commander can **Assign** an offered step or **Force release** a claimed one.
- Click a **Child Workflow** step to open the child workflow's diagram. The breadcrumb above the diagram leads back to the parent.
- A Gate step with **Control Previous Action** turned on shows _Controls \<step\>_. Its tooltip also shows whether the gate is still evaluating, is open and waiting for that step to finish, or is open with a STOP requested.

#### Assigning and Force-Releasing Steps

- **Assign…** on an offered step lists the eligible members with their presence. Click one to claim the step on that member's behalf.
- **Force release**, after confirmation, takes a claimed step back from its operator and offers it again. The step is not automatically claimed back to the same operator.

### Forcing a Gate or Repeating Script to Complete

A gate that is waiting, and a Script step set to **Repeat until done** that is still running, show
**Force complete** in the runtime workflow's step list and in its diagram tooltip. Enter a reason and
choose **Confirm**:

- A gate opens at once, exactly as if its condition had become true or its timer had run out, and the
  workflow continues.
- A repeating script completes with the outputs from its latest run; outputs it has not written stay
  as they were.

The workflow's trace records "Forced complete: <reason>" and who did it. A paused workflow must be
resumed first. Timed gates also show when they will open, for example "Opens in 1 h 52 min (at 14:32)";
a repeating script shows "Running script · checks every 5 s" and, if it has a time limit, how long is
left. Operators in the Pilot can continue a timed gate or a repeating script early with
**Continue now**; only a commander can force a gate that waits on a condition.

### Why? -- What a Run or Step Is Waiting On

**Why?** explains, in plain words, what a run or a step is waiting on, or why it failed. It only reads: it changes nothing, and everyone who can see the run can use it.

You find it beside a run's controls and on each step that is not finished or that failed, both in the Runtime area and in **Monitor and Control**. On a step it explains that step. On the run it lists everything that holds the run up. The panel shows:

- **The cause**, for example _Weigh Flour is waiting for Scale 2._, and since when
- **The facts behind it**, such as which run holds the resource, who may do the step and whether they are online, or the values a gate used at its last check
- **What you can do**, with the name of the button to use
- **Original message**, the recorded error, when there is one
- **Open RW-…**, which opens another run that is named

When the run is paused or being stopped, the panel says that first. Once a run has ended, **Why?** stays on the run and on the steps that failed.

For a step that waits on an action, Commander asks the action server at that moment whether it still knows the action and what state it is in. If the Mission Engine cannot be reached, the panel says so and shows what is recorded.

The answer is for the moment you asked; the time is shown at the bottom. Click **Check again** to ask again. When no cause is recorded the panel says _No known cause was found._ instead of guessing. For a gate it says only that the condition is not true yet. It cannot know whether the condition itself was written correctly.

### The Work Center's Runtime Tab

- **Filter chips** with counts: **Active**, **Waiting to start**, **Finished** and **All**, plus **Refresh**
- **Operators** -- the members currently attending this work center in Mission Pilot, with presence dots
- **A card for each run** -- its runtime ID and status, workflow and version, created and started times, creator, up to two current steps (_Offered_, _Claimed by …_ or the step's state), and any error

![A work center's Runtime tab: status filters, operators and runtime cards](/help-images/13-runtime-tab.png)

**Monitor and Control** on a card opens a dialog with these controls:
- **Start** (for a waiting run), **Pause**, **Resume**, **Request stop**, **Abort** and **Delete** (for a waiting or finished run);
- the step list with **Force release**;
- **Why?**, for the run and for each step;
- **Show trace** (every state change so far);
- **Show signatures**.

### Finished Runs

A finished run stays in the Runtime views for about an hour and is then removed from them. A finished run that still holds a shared resource stays until that hold is released (see [When a Run Ends Holding a Shared Resource](#when-a-run-ends-holding-a-shared-resource)). It remains available in [History](#16-history). The history entry is written the moment the run finishes, so deleting a finished run from the Runtime tab does not delete its history.

---

## 14. Resources and Value Properties

Environments can declare **resources** and **value properties**:
- **Resources** are things steps must take turns with, such as a machine, a pool of carts, a set of named bays, or a synchronization point between parallel branches.
- **Value properties** are named values that steps read and write.

Once loaded, these are the work center's **shared state**: every runtime workflow in the work center works with the same pools and values. A workflow can also declare its own resources and value properties; each run gets a private copy.

| View                                                 | Shows                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------ |
| Work center → **Env Resources** tab                  | All of the work center's shared resources and value properties     |
| Environment → **Resources** / **Value Properties**   | The shared resources and value properties that environment declares |
| Environment → **Action Properties**                  | The action properties that environment hands its actions (read-only) |
| **Runtime** area → a run                             | The run's own resources and values, plus the shared ones           |

### The Resource Table

| Column         | Contents                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**       | The resource. In a run's view a badge shows its scope: _workflow_ (this run only) or _environment_ (shared)                                                                                                             |
| **Type**       | See the type table below. Under it, **Category:** shows the resource's category from Mission Designer when one is set (for example _Equipment (Role)_) |
| **State**      | The current state. **over-committed** means more is in use than the capacity allows; **ledger mismatch** means the holder records claim more than the counters show                                                        |
| **Held by**    | A chip for each holding run (runtime ID, amount, held name, step); click one to open that run. **unaccounted n** means units in use with no run recorded as the holder                                                        |
| **Waiting**    | The runs queued for the resource, in order                                                                                                                                                                              |
| **Defined by** | The environment spec that declares the resource (click to open it). **orphaned** means that spec has been deleted but the resource remains                                                                                |
| **Actions**    | See below                                                                                                                                                                                                               |

![Env Resources tab: the resource table and value properties](/help-images/14-shared-state.png)

**Category.** A resource's category is set in Mission Designer, for example _Equipment (Role)_, _Personnel_ or _Physical Asset_. It describes what kind of thing the resource is and will later fill in the equipment, personnel and physical asset specifications of ISA-95 work masters. Loading an environment sets it, and loading a newer version updates it the same way it updates the resource's description. If two environments give the same resource different categories, the load shows the same conflict warning as for a different description. Commander does not change the category.

| Type                                   | Mission Designer name |
| -------------------------------------- | --------------------- |
| **binary exclusive use**               | Single Use            |
| **binary shared use with pool limits** | Shared Use            |
| **countable use with pool limits**     | Count Limited         |
| **named pool**                         | Named                 |
| **sync**                               | Sync                  |

### Resource Actions

Every resource action requires Mission System Commander. An action on a shared resource affects every runtime workflow in the work center.

| Action                   | Effect                                                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Release…**             | Free a hold. Pick a tracked holder, or release a number of untracked units (for a named pool, an untracked name). The next waiter is granted at once |
| **Reset**                | Return the resource to its initial state: every holder is dropped and queued waiters are granted again                                                    |
| **Clear** (sync only)    | Clear every pending Send, Receive and Synchronize. Each waiting step fails, and a TRY rule can catch the failure                                        |
| **Cancel** (on a waiter) | Cancel that run's wait. The step fails (a TRY rule can catch it), and any capacity already reserved for it is returned                                  |

**Reset**, **Clear** and **Cancel** ask for confirmation first.

A **Synchronize** can wait for more than two partners: its workflow says how many (set in Mission Designer). The waiting steps continue together once that many have arrived. If a partner is stopped or aborted, the rest keep waiting; **Clear** ends their wait.

### The Work Center's Own Count and Names

A resource's shares, count and names describe the work center's real equipment: how many weigh scales it has, or which loading docks. The values in Mission Designer are only defaults.

- The **first** load of an environment creates its resources with Mission Designer's values.
- After that, loading the environment again (on its own, inside a workflow package, or in a work-center package) **never** changes a resource's shares, count or names, even when a newer version has different ones. Its description still follows the newest version.
- If a newer version changes a resource's **type** (for example from Count Limited to Named), the old count or names mean nothing for the new type, so the resource takes Mission Designer's whole definition. The load warning says so.

To change them, open the environment, choose the **Resources** tab and use the button on the resource's row. It needs Mission System Commander, like the other resource actions:

| Button              | Resource type                          | What you enter                                                           |
| ------------------- | -------------------------------------- | ------------------------------------------------------------------------ |
| **Change shares…**  | **binary shared use with pool limits** | How many runs may share it at once (1 or more)                           |
| **Change count…**   | **countable use with pool limits**     | How many units it has (1 or more)                                        |
| **Change names…**   | **named pool**                         | One name per line. Add, remove or edit lines; at least one, no duplicates |

Single Use and Sync resources have nothing to change. The dialog shows what is in use now and Mission Designer's value for reference.

- **Raising** a count or **adding** a name hands the new room to the runs waiting for it straight away, in order.
- **Lowering** a count below what is in use lets the current holders finish; nothing new is handed out until there is room. The row shows **over-committed** until then.
- **Removing** a name that is in use lets that run finish with it; the name is then not handed out again. Editing a name works the same way: the old name is removed and the new one is added.

After a change, the resource's name shows **Set in Commander by** the person and the date.

For example, Mission Designer may define a named resource **Loading Docks** with the names Dock 1, Dock 2 and Dock 3. In a work center with four docks called North, South, East and West, use **Change names…** to enter those four. A later version of the environment from Mission Designer keeps them.

A work-center package carries these values, so a work center made from the package gets them too (see [Work-Center Packages](#6-work-center-packages-wfcenterx)).

### When a Run Ends Holding a Shared Resource

A run's own (_workflow_) resources end with the run. A shared (_environment_) resource does not: if a run ends -- completed, errored, stopped or aborted -- while holding one, it keeps the hold, and **Held by** still shows that run. Another runtime workflow's Release frees it (one workflow may acquire a resource and a different one release it), or a Mission System Commander can use **Release…**. What the ending run was only waiting for is dropped, so the next run in line is served.

When a run releases a shared resource it does not hold, the hold passes from whoever held it: the holding run's chip disappears, and if that run is still going, its own later Release of that hold does nothing.

### Value Properties

Value properties are grouped by property, with one row per entry showing the value and when and by whom it was last updated. A Mission System Commander can click **Edit**, type a new value, and click **Save** or press Enter. Editing a shared value changes it for every runtime workflow that reads it.

Two badges can appear on an entry:

- **annotation** -- a note for people, left out when a step reads the whole property
- **orphaned** -- the environment spec that declared it has been deleted, but the value remains

---

## 15. E-signatures

A Mission Designer form can contain an **e-signature** element. A step with one cannot be completed until someone enters a **login name** and **password** and the engine verifies them. On a Yes/No step, only **Yes** needs a signature; **No** completes without one and takes the No path.

### Setting Up

1. **The role exists.** When an element names a role, a Mission Commander role with exactly that name must exist; the match is case-sensitive. Loading the workflow package creates any missing roles and reports them as _Roles created for e-signatures_.
2. **The signer is a member.** The signer must be a member of the work center the run executes in.
3. **The signer holds the role here.** Give the role to the people allowed to sign, on the work center's **Users** tab with **Roles…**. The same role held in another work center does not count.
4. **Signers know their login name.** Signers type their login name, not their email. It is shown on the user's detail page and on the work center's **Users** tab.

> Roles are matched by name. Renaming a role that an e-signature element names makes every signature on that step fail with an unknown-role error. Mission Commander does refuse to delete a role that a loaded workflow uses.

### What Is Checked

When the operator presses the signing button in Mission Pilot, the engine checks. The button reads **Sign & Continue**, or **Sign & \<label\>** when the button was renamed in Mission Designer:

| Check                                                                          | Message shown to the operator if it fails        |
| ------------------------------------------------------------------------------ | ------------------------------------------------ |
| The login name and password are correct, and the account is enabled            | _Login name or password is incorrect_            |
| The signer is not the operator, when the element requires a different user     | _A different user than the operator must sign_   |
| The signer is a member of this work center                                     | _That user is not a member of this work center_  |
| A role with the element's role name exists                                     | A message naming the missing role                |
| The signer holds that role in this work center                                 | A message naming the role the signer lacks       |

A failure message appears on the form. Everything the operator entered is kept so they can try again.

When the signature is accepted, the step completes. The signer's display name is written to the element's output parameter, and a _SIGNED_ entry is added to the run's trace.

### Signature Records

Every attempt, successful or failed, is recorded with the step, signer, role, decision (on Yes/No steps) and time. To see them, click **Show signatures (n)**. It appears in the **Runtime** area, in the **Monitor and Control** dialog, and in a history entry. Failed attempts are dimmed and show their failure code:

| Failure code                    | Meaning                                                                  |
| ------------------------------- | ------------------------------------------------------------------------ |
| `SIGNATURE_INVALID_CREDENTIALS` | Unknown login name, disabled account, or wrong password                  |
| `SIGNATURE_SAME_USER`           | The operator signed where a different user was required                  |
| `SIGNATURE_NOT_MEMBER`          | The signer is not a member of the work center                            |
| `SIGNATURE_ROLE_UNKNOWN`        | No role with the element's role name exists                              |
| `SIGNATURE_ROLE_MISSING`        | The signer does not hold the role in this work center                    |

Signature records stay after the run leaves the Runtime views. They are deleted only together with the run's history entry.

---

## 16. History

Every run that finishes is recorded in History, whether it completed, stopped, aborted or errored. So is every completed pass of a schedule: see [Schedule Passes](#schedule-passes).

- **History** on the icon rail shows runs from every work center. A selector narrows it to one work center, or to _(deleted work centers)_.
- A work center's **History** tab shows only that work center's runs.

### Finding a Run

- State chips: **All**, **Completed**, **Stopped**, **Aborted**, **Errored**
- **Search workflow name…** (press Enter)
- **From** and **To** date and time
- **Refresh**

The table shows each run's runtime ID, workflow and version, work center (in the History area only), final status, start, finish and duration. Click a row to open the run.

### A History Entry

The entry shows the work center, the start and finish times and the duration, followed by:

![A History entry: the trace of a completed runtime workflow](/help-images/16-history-entry.png)

- **Trace** -- every state change of every step, with times and errors
- **Show signatures (n)** -- the run's e-signature attempts
- **Show properties** -- the run's value properties when it finished
- **Show starting params** -- the starting parameters it was created with
- **Show step params** -- each step's input and output parameters
- **Control requests** -- above the trace, who sent each Stop, Abort and skip-cleanup request and when (for example `Stop requested by Jane Doe`). The record PDF lists the same requests in its step log, with the requester under **Performed by**.

If another runtime workflow created this one through a Distributed Workflow action, the header also says **Created by** with that runtime's work center and label (for example `Line A/RW-12`). The runtime detail shows the same line while the runtime is live.

**Delete** removes the entry together with its signature records. It is available to administrators and to Mission System Commanders of the work center.

**Why?**, beside the downloads, appears on a run that errored, stopped or aborted. It names the step that failed and what its error means, or who asked for the stop or abort.

**Download JSON**, beside **Download PDF** at the top of the entry, saves the same record as data for analysis tools. The file is named after the runtime ID and the workflow, like the PDF.

### The JSON File

A History JSON file always has the same layout, whether it holds one run or a date range (see [Downloading History as JSON](#downloading-history-as-json)):

| Key              | Holds                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`         | Always `trajectory-pro-history`                                                                                                                   |
| `formatVersion`  | `1`. It goes up if the layout ever changes                                                                                                        |
| `exportedAt`     | When the file was made                                                                                                                            |
| `exportedBy`     | The login name of the user who made it                                                                                                            |
| `filters`        | The date range and list filters a date-range download followed. Empty (`null`) in a single-run file                                               |
| `workflowRuns`   | One record per run, newest finished first: its header, trace, step runs with their inputs and outputs, signatures, control requests and values    |
| `schedulePasses` | One record per completed schedule pass, newest finished first. Each workflow in a pass carries a `historyId` that matches the `id` of its own run |

Every time in the file is in UTC, written like `2026-12-11T15:04:05.000Z`.

### Downloading History as JSON

**Download JSON…** on the History page, and on a work center's **History** tab, saves every history in a date and time range into one file for analysis tools. Anyone who can see History can use it.

- The dialog starts with the list's **From** and **To**. Change them there without changing the list. Leave one empty for no limit on that side. The range is by finish time, like the list.
- The list's other filters apply as well and are named under **Also applied**: the state chip, the name search and the work center. On a work center's History tab the file holds that work center only. Clear the filters on the list first to get everything.
- The dialog shows how many workflow runs and schedule passes will be saved. **Download** saves the file, named for the range, for example `History 2026-12-01 0000 to 2026-12-11 2359.json`.
- Each run in the file is the full record, the same as **Download JSON** in the entry. Schedule passes are in their own list, and are left out when a state chip is on, as they are on the list.

The layout is described in [The JSON File](#the-json-file).

### Schedule Passes

Each time a Runtime Schedule starts its workflows, and every one of them has ended, chained workflows included, History gets one more row for that pass. It is shaded, and reads, for example, **RS-3 pass 2** with **Schedule: Nightly** and a result such as **3 completed** or **2 completed, 1 with problems**. A Run Once pass reads **RS-7 Run Once**.

Click the row to see the pass: when it was scheduled and when it ran, then each workflow it started in start order, with chained workflows set in under the one that started them. Each shows its version, its runtime ID, when it started and finished, how it ended (or why it did not start, such as **Not triggered**), and the starting values it was given. Click a runtime ID to open that workflow's own History entry. Times in the pass are in the schedule's time zone.

A pass stays in History after its Runtime Schedule is removed from the Schedules list or its Master Schedule is deleted. A state chip shows workflow runs only, as a pass has no single result. **Search workflow name…** finds a pass by the schedule's name or the name of any workflow in it. **Delete** in the pass removes only the pass; each workflow keeps its own entry.

### Purging History

Administrators can click **Purge…** on the History page to delete every entry older than a chosen date, either for all work centers or for one. Schedule passes are purged with the workflow entries, and the count includes them. The dialog shows how many entries match before anything is deleted.

---

## 17. Mission XO

**Mission XO** is the everyday screen for running one work center. It holds only the runtime part of Mission Commander: starting workflows, watching and controlling the runs, and reading their records. Everything else (users, roles, libraries, packages, work-center setup and settings) stays in Mission Commander.

### Opening Mission XO

Click **Open Mission XO** in Mission Commander's top bar, or go to the same server address followed by `/xo/` (for example `http://localhost:3005/xo/`). Mission XO uses the same accounts and passwords as Mission Commander, but you sign in to it separately. The two sign-ins are independent: you can be signed in to Commander as one person and to Mission XO as another in the same browser, and signing in or out of one never changes the other.

Mission XO lays itself out for the screen it is on: a rail on the left on a desktop, tabs across the top on a tablet, and a bottom bar on a phone. On a phone or tablet you can add it to the home screen and it opens like an app.

### Who Can Use It

Only **Stewards** and **Administrators** can use Mission XO. A Viewer who signs in sees _Mission XO is for Stewards and Administrators_.

Every work center is listed. In a work center where you are not a [Mission System Commander](#mission-system-commander), Mission XO shows **View only**: you can see everything, but the buttons that change things are turned off.

### The Four Views

After you choose a work center, Mission XO opens on **Running**. Four buttons switch between the views:

| View          | What it is for |
| ------------- | -------------- |
| **Available** | The workflows you can start in this work center. Pick one, fill in the starting parameters and click **Start**. A draft workflow carries a **Draft** badge. |
| **Running**   | The work center's runs, with paused and failed runs listed first. Select a run to see its steps and diagram, and to pause, resume, stop, abort, assign a step or force a gate to complete. **Why?** explains what a run or step is waiting on, also in a view-only work center. |
| **History**   | Finished runs. Select one to read its record, laid out like the PDF, and click **Download PDF** to save it. |
| **Schedules** | The work center's [Workflow Schedules](#18-workflow-schedules): see what is scheduled, and enable, pause, resume or cancel a schedule. Schedules are written in Mission Commander. |

Mission XO always starts a run right away. To create a run that waits to be started, use **Create Runtime Workflow…** in Mission Commander.

Mission XO has its own help guide: click **Help** in Mission XO's top bar.

---

## 18. Workflow Schedules

A **Workflow Schedule** starts runtime workflows by itself, at times you choose, so nobody has to press **Start** every morning, every shift or every hour. A schedule can also chain workflows: "when Blend Batch ends, start Move Material and Lab Test."

Schedules belong to a work center and use that work center's time zone. You work with them on the work center's **Schedules** tab, which sits after **History**. Mission XO has a Schedules view too, for controlling schedules but not for writing them. Outside systems such as an ERP can also send and control schedules (see [Outside Systems](#outside-systems)).

![The Schedules tab of a work center](/help-images/18-schedules-tab.png)

### Master and Runtime Schedules

There are two kinds of schedule, and the difference matters.

- A **Master Schedule** is the definition. It says when to start and which workflows to start. You write it and edit it as often as you like, and nothing starts from a Master Schedule on its own.
- A **Runtime Schedule** is a working copy of a Master Schedule, made when you click **Enable Schedule** or **Run Once**. It is the one that starts workflows. It keeps its own frozen copy, so editing the Master afterwards does not change a Runtime Schedule that is already going. Each Runtime Schedule has a label such as `RS-12`.

A Master Schedule can have only one recurring Runtime Schedule that is **Active** or **Paused** at a time. To enable it again, cancel or finish the current one first. **Run Once** is not limited this way.

A Runtime Schedule's detail shows its workflows as a tree, the occurrences that have fired with the outcome of each run (linked to Runtime and History), and a log of who did what. Runs started by a schedule show the schedule in Running and History, for example `RS-12 / occurrence 7`.

### Versions, Change Reasons and the Exported PDF

Every Master Schedule has a **version** number, shown in the list and in the editor. A new Master Schedule is version 1. Each save that changes it makes the next version; a save that changes nothing does not.

When you click **Save**, Commander asks for the **reason for the change** before saving, and shows the version the save will make. The reason, the date and time, and who saved it go into the Master Schedule's change history. A new Master Schedule's reason starts as **Initial version**, which you can change. A schedule sent by another system through the REST interface records **Sent through the REST interface**, with that system's name. One brought in from a work-center package records **Imported from a work-center package**. Saves made before version reasons existed show **(no reason recorded)**.

**Export PDF**, next to **Edit**, saves the Master Schedule as a PDF to keep for validation: its name, description, work center, version, when it was last saved, where it came from, its time zone and recurrence, then each workflow with its version, how it starts and where each starting value comes from. Last comes the change history, every version with its date and time, who saved it and why. Times are in the work center's time zone. The file is named after the schedule and its version, for example `Day Production v3.pdf`. Anyone who can see the Schedules tab can export.

### The Start List and Chains

A Master Schedule holds a **start list**, and each workflow in it can have a **chain**.

- **Start list.** At each scheduled time, the workflows in the list start in list order, each right after the one before it has started. None waits for another to finish. Change the order with the up and down buttons or by dragging.
- **Chain.** A chained workflow starts only when the workflow above it ends. Sequence, "this, then that", is written only as a chain. Chains are a tree: when a run ends, every chained workflow whose ending matches starts together, and each of those can have a chain of its own.

Click **Add chained workflow** on any item to chain a workflow under it.

#### Offset and Delay

Every workflow in a Master Schedule can wait before it starts. Type a whole number and choose **seconds**, **minutes** or **hours**. Leave the box empty for no wait. One wait can be up to 24 hours.

- **Offset**, on the start list: how long after the workflow above it starts. For the first workflow, it is how long after the scheduled time. With Offsets of 0, 2 minutes and 2 minutes, a schedule at 10:00 starts the three workflows at 10:00, 10:02 and 10:04. Offsets follow the plan: a workflow that is disabled or fails to start still keeps its place in the timing. Whether a waiting workflow is disabled is checked at its start time, so you can disable or re-enable it while it waits.
- **Delay**, on a chained workflow: how long after the workflow above it ends. A Delay of 25 seconds starts the chained workflow 25 seconds after its parent ends.

While a workflow waits, the schedule's occurrence list shows it as **Waiting** with the time it starts. The scheduler checks every few seconds, so a start can be up to about 5 seconds after that time. A schedule that runs once stays on until every waiting workflow has started.

![The editor, with a chain](/help-images/18-schedule-editor.png)

### Endings and Triggers

Every chained workflow has its own checkboxes for the endings that start it: **Completed**, **Stopped**, **Aborted** and **Errored**. A new chained workflow starts with **Completed** only, so nothing follows a failure unless you ask for it. At least one ending must stay ticked.

Take a Blend Batch with Move Material, Lab Test (followed by Release Batch) and Clean Equipment chained to it, where Clean Equipment starts on every ending and the others on Completed only:

| Blend Batch ends | Move Material | Lab Test | Release Batch | Clean Equipment |
| ---------------- | ------------- | -------- | ------------- | --------------- |
| Completed | Starts | Starts | Starts when Lab Test completes | Starts |
| Stopped | Not triggered | Not triggered | Never considered | Starts |
| Aborted | Not triggered | Not triggered | Never considered | Starts |
| Errored | Not triggered | Not triggered | Never considered | Starts |

### Starting Values

Each of a workflow's starting parameters has a source:

- **Fixed value**: the same value every time.
- **From triggering run**: for a chained workflow, a starting value or an output of the run that triggered it. A Lab Test can start with the batch number that Blend Batch finished with. Each chained workflow reads from its own parent, so values from different occurrences never cross over.
- **Scheduled date**, **Scheduled date and time** and **Slot number**: taken from the scheduled time.
- **Template**: text built from those, such as `B-{occurrence.date}-{occurrence.number}`, to make a batch id. A **Fallback** can be given for a value that might come out empty. If a value is empty and has no fallback, that workflow does not start and the schedule shows **Needs attention**.

### Repeat Patterns

The editor's **Pattern** options follow Outlook's recurrence dialog: **Once**, **Fixed delay**, **Daily**, **Weekly**, **Monthly** and **Yearly**. Daily, weekly, monthly and yearly patterns take a list of times, so one schedule can cover a whole set of shifts, and a range: a start date, then no end, an end after a number of times, or an end by a date. A live preview shows the next five start times as you edit.

All times are in the work center's zone. Examples (2026-11-09 is a Monday):

| What you want | How to set it | First start times |
| ------------- | ------------- | ----------------- |
| Every 4 hours | Fixed delay, every 4 hours, starting 06:00 | Nov 9 06:00, 10:00, 14:00 |
| Every weekday at the three shift starts | Daily, every weekday, times 06:00, 14:00 and 22:00 | Nov 9 06:00, 14:00, 22:00, Nov 10 06:00 |
| Every other week, Monday and Thursday at 06:00 | Weekly, every 2 weeks, Monday and Thursday | Nov 9, Nov 12, Nov 23, Nov 26, Dec 7 |
| Last Friday of every month at 18:00, six times | Monthly, the last Friday of every 1 month, end after 6 | Nov 27, Dec 25, Jan 29 |
| The 31st of every month at 08:00 | Monthly, day 31 | Jan 31, Feb 28, Mar 31 |
| The first Monday in November at 07:00 | Yearly, the first Monday of November | 2027 Nov 1, 2028 Nov 6 |
| Once, Tuesday at 09:30 | Once | Nov 10 09:30 |

Good to know:

- A day that a month does not have (the 31st in February) falls on the month's last day.
- **Fixed delay** counts elapsed time from its start, so the spacing stays exact across a clock change.
- Past start times are never run: a schedule enabled today starts with its next time from now. A **Once** schedule whose time has passed cannot be enabled.
- "End after 6" counts the pattern's start times from the start date, whether or not they ran. Enabled in December, the last-Friday example has five left.
- The shortest delay is one minute.

### Manual Schedules and Run Once

Some schedules have no timetable, such as the incident response for a fire alarm. Choose the **Manual** pattern for those. A Manual schedule has no start times, and it starts only when someone clicks **Run Once**.

**Run Once** is on every Master Schedule, whatever its pattern. A dialog names the workflows that will start, and you choose **Start now** or **At a date and time**, in the work center's time zone. **Start now** begins within about five seconds.

Each Run Once makes its own Runtime Schedule, marked **Run Once**, with its own frozen copy and its own label. It starts the start list one time, runs its chains, and then finishes by itself. You can use **Pause** and **Cancel** on it, and its start is in the event log with who asked for it. It can overlap anything: a second alarm during the first starts a second response, and a recurring Runtime Schedule from the same Master carries on untouched.

The starting values are the ones in the Master Schedule, because Run Once does not ask for any. A workflow that needs a value it was not given is reported in the dialog, and nothing starts.

### Enabling a Master Schedule

Click **Enable Schedule** on a Master Schedule. A Manual schedule has no recurrence, so its button is turned off. A dialog lists the first three start times and any warning, such as a workflow that is still a draft, before you confirm. If something would stop it working (a workflow that no longer exists, a value that cannot be filled), **Enable Schedule** is not offered and the dialog lists each problem. Saving a Master Schedule only warns about these. Enable is where they are enforced.

**Save and Enable**, next to **Save** in the editor, saves and enables in one click, so a schedule is not left saved but off. It asks for the reason for the change like **Save** does (with no edits there is nothing to save, so it goes straight to Enable). If the schedule cannot be enabled, for example because its start time has passed, it is still saved and the Enable dialog opens to list the problem.

If a Master Schedule is edited after it was enabled, its Runtime Schedule says **Master changed since Enable**. It carries on with the old copy. To use the change, click **Save and Enable**, or **Enable Schedule** on the Master. When a copy of it is already on, the dialog says so (for example "RS-12 is on. Enabling cancels it and turns on version 3.") and its button reads **Cancel RS-12 and Enable**. That cancels the old Runtime Schedule and makes a new one in one step; if the new version is refused, the old one stays on. The cancel is in the old one's event log as **Replaced by version 3**, followed by the reason for the change when there is one. Workflows the old copy already started keep running.

### The Schedules Pane

The **Schedules** button on the icon rail shows every work center with the Runtime Schedules that are on (running or paused) under it, for example `RS-4 · Test Single Step schedule`. Each one shows its next start time, in the schedule's time zone, or **Paused**. A work center with none shows a dash. The list refreshes every five seconds. Click a schedule to open it with the same **Pause**, **Resume** and **Cancel** controls as the work center's **Schedules** tab.

### Pause, Resume and Cancel

These act on the schedule. They never touch runs that are already going.

- **Pause** stops anything new from starting: the next scheduled times, workflows waiting out an Offset or Delay, and also chained workflows from runs that are still going. Start times that pass while paused count as missed. Chained workflows from runs that end while paused wait, and so do workflows that were waiting out an Offset or Delay.
- **Resume** opens the Resume dialog (below) if anything was missed or is waiting.
- **Cancel** asks for confirmation and a reason. It prevents the next start, every chain that has not started, and every workflow still waiting out an Offset or Delay. Runs already going continue. Cancel cannot be undone: enable the Master again to start a new Runtime Schedule.

- **Remove** appears once a Runtime Schedule is **Finished** or **Cancelled**, and takes it off the list after you confirm. It is refused while a run it started is still going. The History records of its runs stay, and so does the audit log. The list does not show it again, and its label is not used again.

A run that is still going does not hold the schedule back. If an hourly run takes 90 minutes, the next hour still starts on time, and each run starts its own chain when it ends.

#### Reading the Resume Dialog

![The Resume dialog](/help-images/18-resume-dialog.png)

The dialog title names the schedule and says who paused it and how long ago. It then asks up to two questions.

**Missed scheduled starts** gives how many start times passed while the schedule was paused, with the first and last time. Nothing is chosen by default when more than one was missed.

- **Start all** starts every missed one, oldest first. Each keeps its own scheduled date and time for values that use them. This is limited to 500: above that, the choice is unavailable and the dialog says why.
- **Start only the latest** starts just the most recent one.
- **Skip them all** starts none. The log records how many were skipped, and for which period.

With exactly one missed start, the choices are **Start it** and **Skip it**. With none, Resume happens at once.

**Workflows held while paused** lists each chained workflow that was held back, with the run that triggered it and how it ended, and each workflow that was waiting out an Offset or Delay when you paused. They are ticked by default. Untick one to skip it. A ticked one that was waiting out an Offset or Delay keeps its planned start time, or starts at once if that time has passed.

When you click **Resume**, held chains start first, oldest first, then the missed starts, oldest first, and then new start times as they come due. The schedule is Active straight away, but the runs start over the next few seconds, a batch at a time.

Example. An hourly Blend Batch, chained to Move Material and Clean Equipment, starts RW-50 at 01:00. Someone pauses at 02:00, and RW-50 keeps running. The 02:00 and 03:00 starts are missed. RW-50 completes at 03:00, so Move Material and Clean Equipment wait. At 04:00 the schedule is resumed with **Start all 2** and the chains ticked: the two chains start, then the 02:00 run, then the 03:00 run.

If you pause again while a Resume is still starting runs, the ones not yet started go back to the missed list, and the next Resume asks again.

While an earlier catch-up is still starting runs, the dialog offers only **Start all**.

If you cancel instead of pausing, nothing more happens: RW-50 runs on and finishes at 03:00, its two chained workflows are recorded as cancelled, and the record shows why.

### Disabling a Workflow

On a Runtime Schedule, any workflow in the tree has a **Disable** button, for example when a lab is closed for the week. A disabled workflow does not start, so its own chain cannot start either. Runs already going are untouched. **Re-enable** puts it back, but it is not caught up: a Lab Test skipped on Tuesday does not start late on Friday. A disabled workflow stays disabled across occurrences until you re-enable it, whether or not the schedule is paused.

### Needs Attention

A Runtime Schedule shows **Needs attention** when:

- a workflow **failed to start**, for example because a value came out empty or the workflow was no longer available;
- a started run was **lost**, because its record cannot be found, so its chain cannot start; or
- start times were **missed because of an outage** and nobody has decided what to do yet.

Open the schedule to see which. The reason is written beside each failed or lost workflow. **Dismiss** clears one, and **Dismiss all** clears them all. The dismissal is logged. There is no retry: start the workflow by hand from **Available**, with the reason in front of you. For missed starts, the same dialog as Resume opens, with the same three choices.

### Time Zones

A schedule uses its work center's time zone, and shows times in it. The editor says which zone that is and what time it is there now, as a time you enter is read on that clock.

A new work center starts with your browser's time zone, which you can change or clear when you create it. A work center with no time zone of its own uses the deployment's zone. If that differs from yours, the editor warns you and offers to set the work center to your zone, because 09:50 there may be hours away from 09:50 where you are. A time that has passed on that clock gives **This schedule has no future start**, even if it is still ahead on your own clock.

A Runtime Schedule keeps the zone it had at Enable: changing the work center's zone later does not move it. When clocks go forward, a time that does not exist that day starts at the first moment after the gap. When clocks go back, a time that happens twice starts only the first time.

### If Mission Engine Was Down

The scheduler runs inside Mission Engine. After a short restart, a start time up to 15 minutes late still starts normally. If more was missed, nothing starts for that period. The schedule shows **Needs attention**, carries on with future start times, and asks you to choose among **Start all**, **Start only the latest** and **Skip them all**, exactly as Resume does. Chained workflows whose parent ended while the engine was down start as soon as it is back.

### Outside Systems

A planning system such as an ERP can send schedules to Trajectory Pro and control them through a REST interface. Administrators set this up in **Settings**, under **API clients**: create a client, choose what it may do and which work centers it may use, and copy its token. The token is shown once.

A schedule sent this way appears as a Master Schedule with the source **API**, and can be enabled, edited and controlled in Commander like any other. When the outside system sends the schedule again, it replaces the Master, and its **Edit** screen says **Managed by** the sender's name, with a warning that your edits will be replaced the next time it sends. Re-sending is safe to repeat:

- Sending the same plan again changes nothing. It never restarts a Runtime Schedule that someone cancelled.
- Sending a changed plan while a Runtime Schedule is live is refused, unless the sender asks to replace it. Replacing cancels the old Runtime Schedule and enables the new one. Runs already going continue, but their chains do not start.

The interface is described in `docs/external-api.md` in the MissionCommander folder, which gives the paths, the token header, the scopes and examples.

### Mission XO and Schedules

Mission XO's **Schedules** view lists the work center's Runtime Schedules first, then a compact list of its Master Schedules. It has the same **Run Once**, **Enable Schedule**, **Pause**, **Resume**, **Cancel**, **Disable**, **Dismiss** and Resume dialog, under the same rules about who may use them. It has no editor: writing and changing Master Schedules is done in Mission Commander. See [Mission XO](#17-mission-xo).

---

## 19. Settings

Settings apply to the whole system. Open them with the gear icon in the top bar. Saving them requires `settings:edit`.

![Settings panel](/help-images/17-settings.png)

### Action Matching

How the engine matches a workflow's Environment Action steps to the actions an action server offers:

- **Loose (default)** -- by action name and input parameter names. Extra actions and parameters on the server are allowed, and OIDs are ignored.
- **Strict** -- by action OID. The server must hold the exact action OIDs the workflow references.

### Action Server Trust

Only administrators can change these:

- **Strict (default)** -- the engine contacts only action servers whose origin is in **Allowed action servers**. An empty list refuses every action server.
- **Loose** -- the engine contacts any http(s) action server. Use this only for testing or on a controlled network.

A change here reaches the engine within a few seconds.

**Allowed action servers** takes one origin per line, written as scheme, host and port with no path. In the Docker fleet, the engine reaches the Mission Autopilot server at `http://mission-autopilot-server:3002`. The Mission Autopilot console shows the address to use in its top bar, as _Mission Commander address_.

### Pilot Branding

The branding preview shows a sample link and a sample note. A link in step text uses the Accent colour. An Accent that passes its own 3:1 check but is too faint for text (below 4.5:1 on the Panel background) is adjusted for links automatically: links take the Accent mixed toward the Text colour until they read, and the Accent itself is unchanged. A note, the small panel that opens when an operator selects a note link, uses the Panel background, Border and corner radius of the theme.

---

## 20. File Format Reference

| Extension      | Produced by                                                  | Loaded with                                  | Contents                                                                                    |
| -------------- | ------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **.WFmasterX** | Mission Designer (**Export Workflow Package**)               | **Load packages…**                           | One workflow with its environments, actions and images                                      |
| **.WFenvirX**  | Mission Designer (single environment export)                 | **Load packages…**                           | One environment and the actions it includes                                                 |
| **.WFcenterX** | Mission Commander (**Save package…**)                        | **Import Work Center Package** (Work Centers area)     | A work-center subtree: tree and settings, workflows, environments, roles and role grants     |

### What's Inside a Work-Center Package (.WFcenterX)

```
<Work center>.WFcenterX                 -- ZIP archive
├── <Work center>.WFcenter              -- the work-center tree and manifest
├── workflows/<work-center path>/       -- <name>-<version>-<state>.WFmaster
├── environments/<work-center path>/    -- <name>-<version>-<state>.WFenvir
└── roles/
    ├── roles.json                      -- role definitions
    └── allowed-roles.json              -- allowed-role grants per workflow level
```
