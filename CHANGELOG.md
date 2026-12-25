# Changelog

All notable changes to this project are documented here. This project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 1.1.0 — 2026-12-24

### Added

- **Recent-activity sorting for unpinned workspaces**: new Host-persisted volatile
  config field `unpinnedSort` (`'recent' | 'manual'`, defaults to `'recent'`).
  Pinned workspaces keep their user-defined order at the top while unpinned
  workspaces automatically sort by their latest non-blank, unarchived session
  activity (falling back to workspace timestamps).
- **One-click sort toggle & drag-to-manual fallback**: compact sort toggle button
  in the sidebar bar (`Recent` / `Manual`). Dragging an unpinned workspace while
  in `recent` mode automatically switches to `manual` order and raises an
  **Undo** notification.
- **Live running & waiting-for-input workspace indicators**:
  - Active workspaces with running sessions or running subagents display a compact
    12px spinning ring (`--dsw-alias-state-business-primary`) with a count badge
    when 2+ sessions run simultaneously.
  - Workspaces with a session waiting for user input (approval, plan review, or
    question) display an amber pulsing dot (`--dsw-alias-state-warn-primary`) with
    higher priority than running.
  - Activity bubbles up to the collapsed **Pinned workspaces** header bar and to
    collapsed parent workspaces in **Workspace Tree** mode.
  - Respects `prefers-reduced-motion: reduce`.
- Extended `workspace_pin` agent tool with `action: "set_sort"` and `unpinnedSort`
  reporting.

### Fixed

- Removed an undeclared `uiSession.sessionStatus` read that threw in DSH 0.3.0's
  Cordis runtime (`cannot get property "uiSession.sessionStatus" without
  inject`), which prevented the client plugin from activating and hid the
  pinned header. Running state is now derived directly from the live
  `sessions.list.byId[id].running` flag maintained by the Session controller.

## 1.0.0 — 2026-12-02

First public release.

### Added

- Workspace context-menu action: **Pin workspace** / **Unpin workspace**, with an
  **Undo** action on both confirmation notices.
- Host-persisted pin state: `pinnedWorkspaceIds` and `groupExpanded` are declared
  as `.volatile()` Config fields of the `workspace-pin` profile entry, so they
  live in the active profile instead of browser storage and stay identical across
  restarts, ports, and every connected browser.
- In-place pinned section: a compact collapsible **Pinned workspaces** bar above
  the pinned workspaces, a divider below the last pinned workspace (including its
  expanded sessions), a resting pushpin badge on each pinned row, and a
  hover/focus quick **Unpin** button next to the native row actions.
- Clicking a pinned workspace expands or collapses its sessions directly in
  place; nested workspace-tree children expand their collapsed ancestors first.
- `workspace_pin` agent tool (`list` / `pin` / `unpin`) sharing the same Host
  persistence and ordering logic.
- One-time migration of `0.1.x` browser-local pins into Host config.
- Automatic `localStorage` fallback when a deployment has no `configForms`.
- Test suite: 10 Node tests covering Host config, ordering, concurrency, undo,
  migration, DOM framing, view-mode guards, hover actions, and locale switching.

### Fixed

- Pinned workspaces are no longer duplicated into a second list: the sidebar now
  keeps a single workspace list, so clicking a pinned row behaves like clicking
  any workspace row.
- The pinned section header and divider now resolve their enclosing section
  through `--dsh-workspace-indent`, so host wrappers such as `HoverCard` and
  `AnimatedRows` no longer hide them.
- Pinning before the workspace list is ready reports a clear failure instead of
  silently doing nothing; single-workspace pins skip no-op reorder RPCs.
- Undo of a pin falls back to the first unpinned slot when the captured
  successor was removed; undo of an unpin awaits Host persistence and reports
  failures instead of resolving silently.
