# Build your first Discord flow

[Русский](academy.ru.md) · [First-time setup](quickstart.en.md)

Open your server in the panel, then **Learn** (or **Start learning** in Overview). Two exercises run in the actual graph editor without contacting Discord. The third explains how to install a live template. Completion is a personal checklist saved in this browser for this user and server.

## 1. Say hello by name

**Goal:** someone enters `/hello` and gets a personal greeting.

```text
/hello → Trigger → Message → Good to see you, Sample!
```

1. Choose **First command → Open practice editor**. The first block listens for a slash command. Under **Flow and trigger settings**, the command's name is `hello` (without a slash).
2. Select the **Message** block. Use the reply delivery option. Enter `Good to see you, {{user.username}}!` in **Message text**. The double braces mean “insert this member's username”.
3. Click **Test run**. Find **Good to see you, Sample!** in the trace below the canvas. Sample is a test user; this action does not post in Discord.
4. To insert a delay, choose **Delay** in the palette. Drag the trigger's right handle onto the delay's left handle (this replaces the old link), then connect the delay to the message. Test again: the trace should show TRIGGER → DELAY → SEND_MESSAGE. An unconnected block or cycle will fail validation.
5. Choose **Save as draft** only when you want to keep your graph. This creates one **disabled** flow. Leaving or reloading a practice page without saving starts the exercise over. To build from scratch, open **Flows → Create flow**.

## 2. Choose a response based on an argument

**Goal:** `/checkin` accepts a required text argument named `value`. The branch compares it to `yes`; matching is case sensitive.

```mermaid
flowchart LR
  T["/checkin value:..."] --> C{"value equals yes?"}
  C -->|true| Y["See you there, Sample!"]
  C -->|false| N["Another time, Sample."]
```

Open **Conditions and branches → Open practice editor**. Pick **Use yes**, then **Test run**. Repeat with **Use no**. Only one message should be present in each trace.

To build it yourself, add a required STRING command option named `value` with a description, insert a **Condition**, and connect the trigger to it. Select EQUALS, put `{{args.value}}` on the left and `yes` on the right. Connect the upper (true) and lower (false) outputs to separate message blocks. Test with `{"args":{"value":"no"}}`. This exercise chooses a reply; it does not persist an attendance list.

**Arguments and stored variables are different.** An argument belongs to this command invocation. To retain information across real runs, use the set-variable block, choose guild scope, key `welcome` and value `Hello!`. Refer to it in a later block with `{{var.guild.welcome}}`. User scope retains separate values per member. The dry run computes temporary values without writing to the database.

## 05. From a starter pack to a real ticket

Selecting **Ticket system** in the setup wizard only bookmarks a pack. From the correct test server in the panel, open **Templates → Ticket system → Configure template**. Choose a category for private ticket channels and the role of the moderators who handle them. Do not select a role shared by all members. **Install flows** creates **enabled** flows, unlike saving a practice draft. Do not reinstall the pack just to test it.

In your test Discord server, run `/ticket` and click the create-ticket button. Check that the requester and moderator can see the new private channel. For Welcome and autorole, the trigger is a new member joining, not a slash command. Choose a welcome channel and an ordinary role below the bot's role. **Editor roles** in the panel grant dashboard access; they are not the role assigned to a new member.

## When does anything actually run?

| Action | Where to check | Effect |
| --- | --- | --- |
| Test run | Trace in editor | No Discord messages, persistent variables, live log or execution count. |
| Save as draft | Flows | One disabled flow. No Discord command registration. |
| Enable your saved flow | Flows, Discord, Run log | Synchronizes server slash commands where relevant. Real triggers now execute actions. |

Before enabling a practice command, check its name. If `/hello` already exists, use a unique test name, e.g. `hello-training`. Click the disabled switch in **Flows**, invoke the command belonging to this bot, then open **Run log**. Expand the execution to inspect its blocks (`success`, `skipped`, or `error`). Disable it again after your test.

In **Overview**, check bot connectivity, the selected server, channel permissions and role order. `gateway.ready` indicates a gateway connection; `flow.run` with `success` indicates a completed live invocation. Neither proves which message or permission any particular member saw. Older global commands are unrelated to the workshop and are not deleted by it. Never paste your token or Client Secret into chat.


## Pictures in Embed (1.1.1)

Open **Templates → Server media library** and upload an image. In a saved flow's Message or Edit message block, choose **Configure Embed → Uploaded images**, select a thumbnail (or upload a new file), and save the flow. The catalog displays file count, storage use and the saved flow/template names referring to each image. Deleting a used image after confirmation breaks its links. Bulk cleanup excludes literal references in saved flows and templates on this server, but cannot detect unsaved edits, dynamically generated links or use outside this server; review before deleting. Legacy image URLs remain available but are not listed. Public image links are required for Discord's fetcher, so do not upload private material. The practice editor never requests the library.


## 03. Interactive menus and branches

Open **Menus and button branches → Open practice editor**. The `/menu` command sends two buttons and three Select options. Use their labeled outputs on the Message block. Connect a particular option to its own reply; Otherwise is used by a valid current option without its own link. Continue immediately runs when sending, not after a click. Try the command first, then each button or option separately. Add another option in the inspector and drag its new port to a reply. Generated IDs require no manual matching. On a live guild, edit the flow, then open a fresh menu; old signed choices may be invalid after graph changes. Managed visual branches require a guild message, not a DM. Each click checks the latest enabled state and role requirements and starts a new event, with `{{selection.value}}` and `{{selection.label}}` available. Earlier invocation arguments and step outputs aren't retained.

## 04. Several entrypoints and a shared flow

Open **Triggers and flow calls** to try two independent command entrypoints (`/reuse` and `/reuse-again`). Select an additional trigger to edit its command; the primary remains in the main settings. Add triggers via the palette, up to six per graph. Both branches call the same practice counter and return to distinct replies; the test does not write variables. Save creates two disabled drafts together.

In your own server create a flow with a **Callable entry** trigger, name the entry and connect the desired actions. In another flow add **Run another flow**, choose the target and entry from the picker and connect the ordinary next output to continue after return. Both flows must be enabled for live use and belong to the same server; the initiating user must meet both role and cooldown requirements. The nested flow has its own step results, sees the event context/shared variables, and appears by name in the trace. The same 25-step execution budget and max-five-flow nesting apply; cycles are rejected. An inline callable path cannot open a visual interactive choice or modal before returning. Remove incoming call blocks before deleting a referenced target/entry.

Old one-trigger flows, JSON exports and manual component handlers without visual branches keep working; updating from 1.1.1 requires no schema migration.
