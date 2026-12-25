# Workspace Pins for DeepSeek Harness

English | [简体中文](README.zh-CN.md)

Pin the projects you actually use to the top of the DSH sidebar. Pins live in the
**Host profile** (not in one browser), the pinned workspaces are framed as a real
section **inside the workspace list** — no duplicate rows, no second list to keep
in sync.

![MIT](https://img.shields.io/badge/license-MIT-2f6fed.svg)
![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-1f6feb.svg)
![tests](https://img.shields.io/badge/tests-13%20passing-2ea44f.svg)

![A pinned section at the top of the DSH workspace list](docs/preview.svg)

## Features

- **Host-persisted state** — `pinnedWorkspaceIds`, `groupExpanded`, and
  `unpinnedSort` are `.volatile()` fields of the `workspace-pin` profile entry,
  saved through DSH's Settings / ConfigEditor pipeline. Restart DSH, switch
  ports, or open another browser: pins, group state, and sort mode stay identical.
- **Recent-activity sorting for unpinned workspaces** — unpinned workspaces
  automatically sort by their most recently active non-blank, unarchived session
  (default `recent`), while pinned workspaces keep their exact manual order at
  the top. Toggle **Recent / Manual** in one click from the sidebar bar; dragging
  an unpinned workspace in `recent` mode automatically switches to `manual` order
  with an **Undo** notice.
- **Live running & waiting indicators** — workspaces with running sessions or
  subagents display a 12px spinning ring (plus a count badge when 2+ sessions
  run together); workspaces waiting for user approval, plan review, or answers
  show an amber pulsing dot with higher priority. Status also bubbles to the
  collapsed **Pinned workspaces** bar and to collapsed parent workspaces in
  Workspace Tree mode.
- **In-place pinned section** — a compact collapsible **Pinned workspaces** bar
  with a live count sits above the pinned workspaces, a divider separates the last
  pinned workspace (including its expanded sessions) from regular workspaces, and
  every pinned row carries a subtle pushpin badge.
- **Click to expand in place** — clicking a pinned workspace expands or collapses
  its sessions exactly like any other workspace row. Nested workspace-tree
  children expand their collapsed ancestors first.
- **Quick actions on hover** — hovering or focusing a pinned row reveals a
  trailing **Unpin** button next to the native `...` / `+` actions. Unpinning is
  undoable from the notice.
- **Durable ordering** — pinning calls `workspaces.insertBefore`, so the order is
  written to the Host workspace registry. Only membership is enforced: pinned
  rows stay above unpinned ones, while you can still drag pinned rows freely
  within the pinned block.
- **Agent tool** — `workspace_pin` (`list` / `pin` / `unpin` / `set_sort`) shares
  the same persistence and ordering code, so automation and the UI never disagree.
- **Graceful fallbacks** — a deployment without `configForms` falls back to
  browser `localStorage` with cross-tab `storage` sync; `0.1.x` browser-local
  pins are migrated into Host config once, on first ready load.

## Requirements

- DeepSeek Harness **0.2.2-rc.5** (Desktop, or a Web/CLI profile composed from the
  same packages). The Host half needs `settings` + `configEditor` for durable
  storage; the client half needs `contextMenus`, `workspaces`, `slots`, `locale`.
- Node.js **22.15+** (the bundled test suite uses `module.registerHooks`).

## Install

### Plugin manager (Desktop)

1. Open **Settings → Plugins → Add plugin**.
2. Enter the repository spec `github:Snoooopy-git/dsh-workspace-pin`, or select a
   local checkout of this repository.
3. Enable the `workspace-pin` row and **restart DSH once** — the Host half adds a
   plugin `Config`, which is loaded at entry start.

### CLI profiles

```sh
dsh plugin --profile <name> add github:Snoooopy-git/dsh-workspace-pin
```

Then make sure the `workspace-pin` bundle is enabled in that profile
(`dsh --profile <name> --dump-config` prints the composed tree).

> The `desktop` profile is managed by the Electron app; use the plugin manager
> there instead of the CLI.

## Usage

1. Right-click a workspace header (or use its `...` menu) and choose
   **Pin workspace**. The row moves into the pinned section at the top and the
   confirmation notice offers **Undo**.
2. Click the **Pinned workspaces** bar to collapse or expand the whole section.
   The choice is stored on the Host, so it follows you to other browsers.
3. Click any pinned workspace to expand its sessions in place.
4. Hover a pinned row and press the trailing **Unpin** button (or use the
   context menu) to release the pin. Remaining pinned workspaces stay above the
   unpinned block; the notice offers **Undo**.

## How it works

| Layer | Mechanism |
|---|---|
| Durable pins | `.volatile()` `Config` fields on the `workspace-pin` entry, written through `settings` / `configEditor` |
| Durable order | `workspaces.insertBefore(workspaceId, anchorId)` on the client workspace controller |
| Persistence fallback | `localStorage` + `storage` events when `configForms` is absent, with one-time migration into Host config |
| Sidebar framing | attributes on the native list: `[data-sidebar-list-area]`, `[data-row-key="workspace:<id>"]`, `--dsh-workspace-indent` |
| Decoration | one injected stylesheet; React-owned nodes are never re-parented or replaced |
| Agent access | `workspace_pin` tool registered on the Host `tools` service |

Only CSS handles the visual work: section markers, the pin badge (a mask over the
theme's caption color), the divider, and the hover-revealed unpin button. The
plugin never re-creates workspace rows, so native expand/collapse, drag-and-drop,
hover cards, and the context menu all keep working.

## Configuration

```yaml
- id: workspace-pin
  name: dsh-workspace-pin
  config:
    pinnedWorkspaceIds: []   # ordered Workspace ids, newest pin first
    groupExpanded: true      # pinned section expansion
    unpinnedSort: recent     # unpinned order: "recent" | "manual"
```

| Field | Type | Default | Meaning |
|---|---|---|---|
| `pinnedWorkspaceIds` | `string[]` | `[]` | Ordered Workspace ids in the pinned block |
| `groupExpanded` | `boolean` | `true` | Whether the pinned section starts expanded |
| `unpinnedSort` | `'recent' \| 'manual'` | `'recent'` | Sort order for unpinned workspaces |

Both fields are hidden from the auto-generated Settings form on purpose (a raw
UUID array is not a useful form); the plugin page and sidebar manage them.

## Agent tool

`workspace_pin` accepts `action` (`list` / `pin` / `unpin` / `set_sort`), either
`workspaceId` or `path` for pin/unpin, and `unpinnedSort` (`recent` / `manual`)
for `set_sort`:

```json
{
  "tool": "workspace_pin",
  "args": { "action": "pin", "path": "D:/Projects/my-app" }
}
```

The result reports the changed flag and the current pinned set. Path matching is
case-insensitive on Windows and exact on POSIX.

## Compatibility and limitations

- **Verified against DeepSeek Harness 0.2.2-rc.5.** The sidebar framing relies on
  the host's documented integration markers (`data-sidebar-list-area`,
  `data-row-key`, `--dsh-workspace-indent`). If a future release changes them, the
  framing disappears silently; pinning, ordering, and the context menu keep
  working.
- **Workspace Tree grouping** keeps nested workspaces under their parent. They
  still show the pin badge and the hover unpin button.
- **Permissions**: connections without `workspace/insertBefore` do not see the
  menu item; Host authorization always wins.
- **Block-internal order** is free-form on purpose — dragging a pinned row inside
  the pinned block is preserved.

## Development

```sh
node --test "tests/*.test.mjs"
```

The suite covers Host config validation, ordering and rollback, concurrent pin
writes, undo, migration, the in-place DOM framing, view-mode guards
(Rail / Search / Flat list), hover actions, and locale switching. Host tests skip
automatically when no DSH installation is resolvable.

Repository layout:

| Path | Purpose |
|---|---|
| `index.js` | Host half: `Config`, durable writes, `workspace_pin` tool |
| `client.js` | Client half: context menu, ordering, in-place framing |
| `cordis.patch.yml` | Bundle patch (row id `workspace-pin`) |
| `locale/` | Plugin manager metadata (English / Chinese) |
| `docs/` | Plugin detail image (`DETAIL.md`, `DETAIL.zh.md`) |
| `tests/` | Node test suite |

## License

[MIT](LICENSE) © 2026 Snoooopy-git

---

### DSH plugin series

- [dsh-anchored-standard](https://github.com/Snoooopy-git/dsh-anchored-standard) — two-phase agent preset
- **dsh-workspace-pin** (this repository) — pinned workspaces for the sidebar
