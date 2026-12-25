/**
 * Host half of the workspace pin bundle.
 *
 * Owns durable plugin configuration (`pinnedWorkspaceIds`, `groupExpanded`, and
 * `unpinnedSort`) persisted in the active profile via DSH's volatile Config &
 * Settings pipeline, so pin membership, sidebar group state, and unpinned sort
 * mode survive desktop restarts, port changes, and synchronize across every
 * connected browser.
 *
 * Also exposes a matching `workspace_pin` agent tool backed by the same Host
 * persistence and `workspaceRegistry` ordering logic.
 */
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';

/** Profile entry id declared in `cordis.patch.yml`. */
const ENTRY_ID = 'workspace-pin';

/**
 * Live plugin configuration persisted in the active profile.
 * All fields are `.volatile()` so edits apply in place without restarting the
 * plugin and propagate immediately to connected browsers via `configForms`.
 */
export const Config = z.object({
  pinnedWorkspaceIds: z.array(z.string()).default([]).volatile()
    .description('Workspace IDs pinned to the top of the sidebar list.'),
  groupExpanded: z.boolean().default(true).volatile()
    .description('Whether the pinned workspaces group in the sidebar starts expanded.'),
  unpinnedSort: z.union(['recent', 'manual']).default('recent').volatile()
    .description('Sort mode for unpinned workspaces: "recent" (most recently used first) or "manual".'),
});

/**
 * Normalize an unpinned sort mode to `'recent'` or `'manual'`.
 * @param {unknown} raw
 * @returns {'recent' | 'manual'}
 */
function normalizeSort(raw) {
  return raw === 'manual' ? 'manual' : 'recent';
}

/**
 * Deduplicate and sanitize an array of Workspace ids.
 * @param {unknown} raw
 * @returns {string[]}
 */
function normalizePins(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string' || item === '' || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

/**
 * Normalize a path for case-insensitive Windows / exact POSIX comparison.
 * @param {string} value
 * @returns {string}
 */
function comparablePath(value) {
  const isWindows = /^[A-Za-z]:[/\\]/.test(value) || value.startsWith('\\\\');
  const normalized = (isWindows ? value.replaceAll('\\', '/') : value).replace(/\/+$/, '');
  return isWindows ? normalized.toLowerCase() : normalized;
}

/**
 * Derive wanted registry order: pinned Workspaces keep their relative order
 * ahead of unpinned ones.
 * @param {readonly string[]} ids
 * @param {readonly string[]} pins
 * @returns {string[]}
 */
function orderedIds(ids, pins) {
  const pinSet = new Set(pins);
  const pinned = ids.filter((id) => pinSet.has(id));
  const rest = ids.filter((id) => !pinSet.has(id));
  return pinned.concat(rest);
}

/**
 * Check whether two string arrays have identical elements in the same order.
 * @param {readonly string[]} left
 * @param {readonly string[]} right
 * @returns {boolean}
 */
function sameOrder(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ pinnedWorkspaceIds?: { get?: () => unknown } | string[]; groupExpanded?: { get?: () => unknown } | boolean; unpinnedSort?: { get?: () => unknown } | 'recent' | 'manual' }} config
 */
export function apply(ctx, config) {
  const readPins = () => {
    const field = config?.pinnedWorkspaceIds;
    const raw = field !== undefined && typeof field.get === 'function' ? field.get() : field;
    return normalizePins(raw);
  };

  const readExpanded = () => {
    const field = config?.groupExpanded;
    const raw = field !== undefined && typeof field.get === 'function' ? field.get() : field;
    return raw !== false;
  };

  const readUnpinnedSort = () => {
    const field = config?.unpinnedSort;
    const raw = field !== undefined && typeof field.get === 'function' ? field.get() : field;
    return normalizeSort(raw);
  };

  /**
   * Persist partial plugin config updates into the active profile through the
   * official ConfigEditor (falling back to SettingsForms if present).
   * @param {Record<string, unknown>} patch
   */
  async function persistPatch(patch) {
    const entry = ctx.fiber?.entry;
    const editor = ctx.get('configEditor');
    if (entry !== undefined && editor !== undefined && typeof editor.edit === 'function') {
      await editor.edit(entry, (current) => ({
        ...(isPlainObject(current) ? current : {}),
        ...patch,
      }));
      return;
    }
    const settings = ctx.get('settings');
    if (settings !== undefined && typeof settings.update === 'function') {
      await settings.update(ENTRY_ID, patch);
      return;
    }
    throw new Error('Workspace pin configuration cannot be persisted in this profile');
  }

  /**
   * Persist updated pin ids into the active profile.
   * @param {string[]} nextPins
   */
  async function persistPins(nextPins) {
    await persistPatch({ pinnedWorkspaceIds: normalizePins(nextPins) });
  }

  /**
   * Persist updated unpinned sort mode into the active profile.
   * @param {'recent' | 'manual'} nextSort
   */
  async function persistUnpinnedSort(nextSort) {
    await persistPatch({ unpinnedSort: normalizeSort(nextSort) });
  }

  /**
   * Align Host `workspaceRegistry` order so pinned Workspaces lead unpinned ones.
   * @param {string[]} pins
   * @param {string} [headWorkspaceId]
   */
  async function syncRegistryOrder(pins, headWorkspaceId) {
    const registry = ctx.get('workspaceRegistry');
    if (registry === undefined || typeof registry.list !== 'function' || typeof registry.insertBefore !== 'function') {
      return;
    }

    const currentIds = () => registry.list().map((ws) => ws.id);
    if (headWorkspaceId !== undefined) {
      const ids = currentIds();
      if (ids.includes(headWorkspaceId) && ids.length > 1) {
        const pinSet = new Set(pins);
        const others = ids.filter((id) => id !== headWorkspaceId && pinSet.has(id));
        const anchor = others.length > 0
          ? others[0]
          : ids.find((id) => id !== headWorkspaceId && !pinSet.has(id));
        if (anchor !== undefined && ids[0] !== headWorkspaceId) {
          await registry.insertBefore(headWorkspaceId, anchor);
        }
      }
    }

    const initial = currentIds();
    for (let step = 0; step <= initial.length + 1; step += 1) {
      const ids = currentIds();
      const want = orderedIds(ids, pins);
      const at = want.findIndex((id, index) => ids[index] !== id);
      if (at === -1) return;
      const anchor = ids[at];
      if (anchor === undefined) return;
      await registry.insertBefore(want[at], anchor);
      if (sameOrder(currentIds(), ids)) return;
    }
  }

  /**
   * Resolve a target Workspace from id or directory path.
   * @param {{ workspaceId?: string; path?: string }} args
   */
  function resolveWorkspace(args) {
    const registry = ctx.get('workspaceRegistry');
    if (registry === undefined || typeof registry.list !== 'function') {
      return undefined;
    }
    const items = registry.list();
    if (typeof args.workspaceId === 'string' && args.workspaceId !== '') {
      return items.find((ws) => ws.id === args.workspaceId);
    }
    if (typeof args.path === 'string' && args.path !== '') {
      const target = comparablePath(args.path);
      return items.find((ws) => comparablePath(ws.path) === target);
    }
    return undefined;
  }

  // Keep Settings UI clean (do not auto-generate a raw UUID array form) while
  // keeping `configForms.get('workspace-pin')` fully readable and writable.
  ctx.inject(['settings'], (innerCtx) => {
    if (typeof innerCtx.settings?.configure !== 'function') return;
    innerCtx.effect(
      () => innerCtx.settings.configure({ auto: false }, ctx.fiber),
      'workspace-pin: hide auto-generated settings form',
    );
  });

  // Expose matching Agent tool for listing, pinning, and unpinning workspaces.
  ctx.inject(['tools'], (innerCtx) => {
    if (typeof innerCtx.tools?.register !== 'function') return;
    innerCtx.effect(() => innerCtx.tools.register(defineTool({
      name: 'workspace_pin',
      description: 'List, pin, or unpin workspaces in the sidebar pinned group, or configure unpinned workspace sort mode (recent or manual).',
      parameters: {
        action: {
          type: 'string',
          required: true,
          enum: ['list', 'pin', 'unpin', 'set_sort'],
          description: 'Operation to perform: list pinned workspaces, pin one, unpin one, or set unpinned workspace sort mode.',
        },
        workspaceId: {
          type: 'string',
          description: 'Target workspace ID (required for pin/unpin unless path is provided).',
        },
        path: {
          type: 'string',
          description: 'Target workspace directory path (alternative to workspaceId for pin/unpin).',
        },
        unpinnedSort: {
          type: 'string',
          enum: ['recent', 'manual'],
          description: 'Sort order for unpinned workspaces (required when action is "set_sort").',
        },
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            action: { type: 'string' },
            changed: { type: 'boolean' },
            groupExpanded: { type: 'boolean' },
            unpinnedSort: { type: 'string', enum: ['recent', 'manual'] },
            pinned: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  workspaceId: { type: 'string' },
                  title: { type: 'string' },
                  path: { type: 'string' },
                },
              },
            },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: JSON.stringify(value, null, 2),
        }],
      },
      async execute(args) {
        const registry = ctx.get('workspaceRegistry');
        const listPinnedViews = (pinIds) => {
          const items = registry !== undefined && typeof registry.list === 'function' ? registry.list() : [];
          const pinSet = new Set(pinIds);
          return items
            .filter((ws) => pinSet.has(ws.id))
            .map((ws) => ({ workspaceId: ws.id, title: ws.title, path: ws.path }));
        };

        if (args.action === 'list') {
          const pins = readPins();
          return {
            action: 'list',
            changed: false,
            groupExpanded: readExpanded(),
            unpinnedSort: readUnpinnedSort(),
            pinned: listPinnedViews(pins),
          };
        }

        if (args.action === 'set_sort') {
          if (args.unpinnedSort !== 'recent' && args.unpinnedSort !== 'manual') {
            throw new Error('unpinnedSort must be "recent" or "manual"');
          }
          const currentSort = readUnpinnedSort();
          const changed = currentSort !== args.unpinnedSort;
          if (changed) {
            await persistUnpinnedSort(args.unpinnedSort);
          }
          return {
            action: 'set_sort',
            changed,
            groupExpanded: readExpanded(),
            unpinnedSort: args.unpinnedSort,
            pinned: listPinnedViews(readPins()),
          };
        }

        const target = resolveWorkspace(args);
        if (target === undefined) {
          const requested = args.workspaceId || args.path || '(empty)';
          throw new Error(`Workspace not found: ${requested}`);
        }

        const previous = readPins();
        if (args.action === 'pin') {
          const alreadyPinned = previous.includes(target.id);
          const nextPins = [target.id, ...previous.filter((id) => id !== target.id)];
          await persistPins(nextPins);
          try {
            await syncRegistryOrder(nextPins, target.id);
          } catch (error) {
            await persistPins(previous).catch(() => undefined);
            throw error;
          }
          return {
            action: 'pin',
            changed: !alreadyPinned,
            groupExpanded: readExpanded(),
            unpinnedSort: readUnpinnedSort(),
            pinned: listPinnedViews(nextPins),
          };
        }

        const wasPinned = previous.includes(target.id);
        const nextPins = previous.filter((id) => id !== target.id);
        if (wasPinned) {
          await persistPins(nextPins);
          await syncRegistryOrder(nextPins);
        }
        return {
          action: 'unpin',
          changed: wasPinned,
          groupExpanded: readExpanded(),
          unpinnedSort: readUnpinnedSort(),
          pinned: listPinnedViews(nextPins),
        };
      },
    })), 'workspace-pin: agent tool');
  });
}
