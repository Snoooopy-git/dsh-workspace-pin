/**
 * Client half of the workspace pin bundle.
 *
 * Provides:
 * 1. A "Pin / Unpin workspace" action in the shared `workspace` context menu
 *    (right-click or "..." trigger), backed by Host-persisted plugin config
 *    (`configForms.get('workspace-pin')`, with `localStorage` fallback when a
 *    minimal profile omits the settings service).
 * 2. Durable Host workspace ordering via `workspaces.insertBefore`: pinned
 *    workspaces lead unpinned ones while preserving free drag-reordering inside
 *    the pinned block; unpinned workspaces can be sorted automatically by
 *    most recent session activity (`recent`, default) or kept in manual order
 *    (`manual`), with automatic fallback to `manual` (+ Undo toast) if the user
 *    drags an unpinned workspace.
 * 3. In-place pinned section framing & live activity indicators inside the
 *    single native workspace tree (zero duplicate rows): a compact top bar with
 *    collapsible "Pinned workspaces" toggle and unpinned sort toggle, a divider
 *    separating pinned and unpinned workspaces, a resting pin badge, hover
 *    quick-unpin button, and live running spinner / waiting-for-input amber dot
 *    on active workspace rows (and on the collapsed pinned bar).
 */
window.__ModuleLoader__.load({
  id: 'dsh-workspace-pin',
  factory(require) {
    const React = require('react');

    /** Dictionary namespace owned by this plugin. */
    const NS = 'workspacePin';
    /** Profile entry id / Settings namespace declared in `cordis.patch.yml`. */
    const SETTINGS_NS = 'workspace-pin';
    /** Fallback browser-local pin list key (also used for one-time migration). */
    const STORAGE_KEY = 'dsh.workspace-pin.v1';
    /** Fallback browser-local expansion flag key. */
    const EXPANDED_KEY = 'dsh.workspace-pin.expanded';
    /** Fallback browser-local unpinned sort mode key. */
    const SORT_KEY = 'dsh.workspace-pin.unpinned-sort';
    /** Id of the injected stylesheet for in-place pinned section styling. */
    const INLINE_STYLE_ID = 'dsh-workspace-pin-inline';
    /** Stable ARIA id for the pinned section header label. */
    const HEADER_TITLE_ID = 'dsh-wp-bar-title';
    /** Context-menu glyph keys, registered by this plugin. */
    const ICON_PIN = 'dsh-workspace-pin.pin';
    const ICON_UNPIN = 'dsh-workspace-pin.unpin';
    /** Delay that coalesces a burst of Workspace / Session updates into one ordering pass. */
    const SETTLE_MS = 180;
    /** How long a refused reorder suspends passive ordering, so a denied Peer cannot spin. */
    const FAILURE_COOLDOWN_MS = 30000;

    const en = {
      pin: 'Pin workspace',
      unpin: 'Unpin workspace',
      pinned: 'Pinned "{title}" to the top',
      pinnedNested: 'Pinned "{title}" to the top (in Workspace Tree grouping its place follows its parent "{parent}")',
      unpinned: 'Unpinned "{title}"',
      failed: 'Could not update pin state for "{title}"; it stays where it was',
      undo: 'Undo',
      undoFailed: 'Could not restore the previous order',
      panel: 'Pinned workspaces',
      unpinRow: 'Unpin "{title}"',
      sortRecentShort: 'Recent',
      sortManualShort: 'Manual',
      sortRecentLabel: 'Sort: Recent',
      sortManualLabel: 'Sort: Manual',
      sortRecentTip: 'Unpinned workspaces sorted by recent activity (click to switch to manual)',
      sortManualTip: 'Unpinned workspaces in manual order (click to sort by recent activity)',
      sortRecentTipNoPins: 'Workspaces sorted by recent activity (click to switch to manual)',
      sortManualTipNoPins: 'Workspaces in manual order (click to sort by recent activity)',
      sortSaveFailed: 'Could not update workspace sort order',
      switchedToManual: 'Switched unpinned workspaces to manual order',
      activityRunningOne: 'Running',
      activityRunningMany: '{n} sessions running',
      activitySubagent: 'Subagent running',
      activityWaitingOne: 'Waiting for your input',
      activityWaitingMany: '{n} sessions waiting for input',
      activityWaitingAndRunning: 'Waiting for input · {n} running',
      activityChildRunning: 'Nested workspace running',
      activityChildWaiting: 'Nested workspace waiting for input',
      pinnedRunning: '{n} pinned workspace running',
      pinnedRunningMany: '{n} pinned workspaces running',
      pinnedWaiting: '{n} pinned workspace waiting for input',
      pinnedWaitingMany: '{n} pinned workspaces waiting for input',
    };
    const zh = {
      pin: '置顶',
      unpin: '取消置顶',
      pinned: '已将「{title}」置顶',
      pinnedNested: '已将「{title}」置顶（按「工作区树」分组时位置由父工作区「{parent}」决定）',
      unpinned: '已取消「{title}」的置顶',
      failed: '「{title}」未能更新置顶状态，已保持原位',
      undo: '撤销',
      undoFailed: '未能恢复原来的顺序',
      panel: '置顶工作区',
      unpinRow: '取消置顶「{title}」',
      sortRecentShort: '最近',
      sortManualShort: '手动',
      sortRecentLabel: '按最近使用',
      sortManualLabel: '手动排序',
      sortRecentTip: '未置顶工作区按最近使用排序（点击切换为手动排序）',
      sortManualTip: '未置顶工作区为手动排序（点击切换为按最近使用排序）',
      sortRecentTipNoPins: '工作区按最近使用排序（点击切换为手动排序）',
      sortManualTipNoPins: '工作区为手动排序（点击切换为按最近使用排序）',
      sortSaveFailed: '未能更新工作区排序方式',
      switchedToManual: '已将未置顶工作区切换为手动排序',
      activityRunningOne: '正在运行',
      activityRunningMany: '{n} 个会话运行中',
      activitySubagent: '子代理正在运行',
      activityWaitingOne: '等待你的确认',
      activityWaitingMany: '{n} 个会话等待确认',
      activityWaitingAndRunning: '等待确认 · {n} 个会话运行中',
      activityChildRunning: '子工作区正在运行',
      activityChildWaiting: '子工作区等待确认',
      pinnedRunning: '置顶区有 {n} 个工作区正在运行',
      pinnedRunningMany: '置顶区有 {n} 个工作区正在运行',
      pinnedWaiting: '置顶区有 {n} 个工作区等待确认',
      pinnedWaitingMany: '置顶区有 {n} 个工作区等待确认',
    };

    /**
     * Deduplicate and validate a candidate list of Workspace ids.
     * @param raw - candidate array.
     * @returns clean ordered array of non-empty string ids.
     */
    function normalizePins(raw) {
      if (!Array.isArray(raw)) return [];
      const seen = new Set();
      const out = [];
      for (const id of raw) {
        if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
      }
      return out;
    }

    /**
     * Read the browser-local fallback pin list.
     * @returns Workspace ids, newest pin first; empty when storage is unavailable or malformed.
     */
    function readLocalPins() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw === null) return [];
        return normalizePins(JSON.parse(raw));
      } catch (error) {
        console.warn('[workspace-pin] local pin list unreadable:', error);
        return [];
      }
    }

    /**
     * Persist the browser-local fallback pin list.
     * @param pins - complete ordered pin list.
     */
    function writeLocalPins(pins) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pins));
      } catch (error) {
        console.warn('[workspace-pin] local pin list not persisted:', error);
      }
    }

    /**
     * Read the browser-local fallback expansion flag (defaults to true).
     * @returns whether expanded.
     */
    function readLocalExpanded() {
      try {
        return window.localStorage.getItem(EXPANDED_KEY) !== '0';
      } catch (_error) {
        return true;
      }
    }

    /**
     * Persist the browser-local fallback expansion flag.
     * @param value - wanted expansion.
     */
    function writeLocalExpanded(value) {
      try {
        window.localStorage.setItem(EXPANDED_KEY, value === true ? '1' : '0');
      } catch (error) {
        console.warn('[workspace-pin] local expansion not persisted:', error);
      }
    }

    /**
     * Normalize an unpinned sort mode to `'recent'` or `'manual'`.
     * @param raw - candidate mode value.
     * @returns `'manual'` only when explicitly set, otherwise `'recent'`.
     */
    function normalizeSort(raw) {
      return raw === 'manual' ? 'manual' : 'recent';
    }

    /**
     * Read the browser-local fallback unpinned sort mode (defaults to `'recent'`).
     * @returns `'recent' | 'manual'`.
     */
    function readLocalSort() {
      try {
        return normalizeSort(window.localStorage.getItem(SORT_KEY));
      } catch (_error) {
        return 'recent';
      }
    }

    /**
     * Persist the browser-local fallback unpinned sort mode.
     * @param mode - wanted sort mode.
     */
    function writeLocalSort(mode) {
      try {
        window.localStorage.setItem(SORT_KEY, normalizeSort(mode));
      } catch (error) {
        console.warn('[workspace-pin] local sort mode not persisted:', error);
      }
    }

    /**
     * @param left - one string array.
     * @param right - another string array.
     * @returns whether both hold identical elements in the same order.
     */
    function sameOrder(left, right) {
      return left.length === right.length && left.every((id, index) => id === right[index]);
    }

    /**
     * Check whether two string arrays contain the exact same unique ids (order-insensitive).
     * @param left
     * @param right
     * @returns {boolean}
     */
    function sameMembers(left, right) {
      if (left.length !== right.length) return false;
      const set = new Set(left);
      return right.every((id) => set.has(id));
    }

    /**
     * Compute the latest activity epoch ms for one Workspace:
     * 1. Maximum `updatedAt` among its unarchived, non-blank sessions.
     * 2. Fallback to the Workspace's own `updatedAt` or `createdAt` timestamp.
     * @param item - WorkspaceView row.
     * @param sessionList - current SessionListState snapshot, if available.
     * @param archivedSet - set of archived session ids.
     * @returns epoch ms (0 when no timestamps are present).
     */
    function recencyOf(item, sessionList, archivedSet) {
      let latest = 0;
      const byId = sessionList && sessionList.byId ? sessionList.byId : undefined;
      if (byId !== undefined && Array.isArray(item.sessionIds)) {
        for (const sid of item.sessionIds) {
          if (archivedSet && archivedSet.has(sid)) continue;
          const summary = byId[sid];
          if (summary === undefined || summary.blank === true) continue;
          if (typeof summary.updatedAt === 'number' && Number.isFinite(summary.updatedAt) && summary.updatedAt > latest) {
            latest = summary.updatedAt;
          }
        }
      }
      if (latest > 0) return latest;
      if (typeof item.updatedAt === 'string' && item.updatedAt !== '') {
        const parsed = Date.parse(item.updatedAt);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
      if (typeof item.createdAt === 'string' && item.createdAt !== '') {
        const parsed = Date.parse(item.createdAt);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
      return 0;
    }

    /**
     * Derive the wanted Workspace order:
     * - Pinned Workspaces keep their current relative order and always lead unpinned ones.
     * - Unpinned Workspaces either stay in their current manual order (`manual`)
     *   or are sorted by most recent activity descending (`recent`), with current
     *   index as the deterministic tie-breaker.
     * @param items - current WorkspaceView rows in Host registry order.
     * @param pins - the pin list.
     * @param sortMode - `'recent' | 'manual'`.
     * @param sessionList - current SessionListState snapshot (optional).
     * @param archivedSet - archived session id set (optional).
     * @returns the wanted Workspace id order.
     */
    function orderedIds(items, pins, sortMode, sessionList, archivedSet) {
      const pinSet = new Set(pins);
      const pinned = [];
      const rest = [];
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (pinSet.has(item.workspaceId)) {
          pinned.push(item.workspaceId);
        } else {
          rest.push({
            id: item.workspaceId,
            index,
            recency: sortMode === 'recent' ? recencyOf(item, sessionList, archivedSet) : 0,
          });
        }
      }
      if (sortMode === 'recent') {
        rest.sort((a, b) => (b.recency - a.recency) || (a.index - b.index));
      }
      return pinned.concat(rest.map((entry) => entry.id));
    }

    /**
     * Normalize separators and Windows case for path-prefix comparison without
     * treating POSIX backslashes as separators.
     * @param path - Workspace directory.
     * @returns the comparable form.
     */
    function folderPath(path) {
      const str = String(path || '');
      const isWindows = /^[A-Za-z]:[/\\]/.test(str) || str.startsWith('\\\\');
      const normalized = (isWindows ? str.replaceAll('\\', '/') : str).replace(/\/+$/, '');
      return isWindows ? normalized.toLowerCase() : normalized;
    }

    /**
     * Find the nearest registered ancestor of one Workspace.
     * @param items - every registered Workspace, in list order.
     * @param path - the target Workspace directory.
     * @returns the ancestor's display title, or undefined for a top-level Workspace.
     */
    function parentTitleOf(items, path) {
      const child = folderPath(path);
      if (child === '') return undefined;
      let best;
      let bestLength = -1;
      for (const item of items) {
        const root = folderPath(item.path);
        if (root === '' || root === child || !child.startsWith(root + '/')) continue;
        if (root.length > bestLength) {
          best = item;
          bestLength = root.length;
        }
      }
      return best === undefined ? undefined : titleOf(best);
    }

    /**
     * Last path segment, preserving filesystem roots such as `/` or `C:/`.
     * @param path - Workspace directory.
     * @returns displayable basename.
     */
    function basenameOf(path) {
      const raw = String(path || '');
      const normalized = raw.replaceAll('\\', '/');
      if (/^\/+$/.test(normalized)) return '/';
      const trimmed = normalized.replace(/\/+$/, '');
      if (/^[A-Za-z]:$/.test(trimmed)) return trimmed + '/';
      const at = trimmed.lastIndexOf('/');
      return at === -1 ? trimmed : trimmed.slice(at + 1);
    }

    /**
     * @param item - one Workspace row.
     * @returns its stored title, falling back to the directory name.
     */
    function titleOf(item) {
      return typeof item.title === 'string' && item.title !== '' ? item.title : basenameOf(item.path);
    }

    /**
     * @param props - optional square edge; the menu icon slot passes none.
     * @returns one outline pushpin glyph.
     */
    function PinGlyph(props) {
      const size = props !== undefined && typeof props.size === 'number' ? props.size : 14;
      return React.createElement(
        'svg',
        {
          viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        React.createElement('path', { d: 'M9.4 3h5.2v1.7h-1v4.4l2.4 2v1.5H7v-1.5l2.4-2V4.7h-1z' }),
        React.createElement('path', { d: 'M11.1 12.6h1.8V21h-1.8z' }),
      );
    }

    /**
     * @param props - optional square edge; the menu icon slot passes none.
     * @returns the filled twin that marks a pinned Workspace.
     */
    function UnpinGlyph(props) {
      const size = props !== undefined && typeof props.size === 'number' ? props.size : 14;
      return React.createElement(
        'svg',
        { viewBox: '0 0 24 24', width: size, height: size, fill: 'currentColor', 'aria-hidden': true },
        React.createElement('path', { d: 'M9.4 3h5.2v1.7h-1v4.4l2.4 2v1.5H7v-1.5l2.4-2V4.7h-1z' }),
        React.createElement('path', { d: 'M11.1 12.6h1.8V21h-1.8z' }),
      );
    }

    /**
     * @param doc - owning document.
     * @param expanded - whether the pinned section is expanded.
     * @returns disclosure chevron SVG element.
     */
    function domChevron(doc, expanded) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = doc.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.6');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const path = doc.createElementNS(ns, 'path');
      path.setAttribute('d', expanded === true ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4');
      svg.append(path);
      return svg;
    }

    /**
     * @param doc - owning document.
     * @returns a compact close/unpin cross SVG element.
     */
    function domClose(doc) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = doc.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.6');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const line1 = doc.createElementNS(ns, 'path');
      line1.setAttribute('d', 'M4.5 4.5l7 7');
      const line2 = doc.createElementNS(ns, 'path');
      line2.setAttribute('d', 'M11.5 4.5l-7 7');
      svg.append(line1, line2);
      return svg;
    }

    /**
     * @param doc - owning document.
     * @param mode - `'recent' | 'manual'`.
     * @returns compact SVG glyph representing the active unpinned sort mode.
     */
    function domSortGlyph(doc, mode) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = doc.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.5');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      if (mode === 'recent') {
        const circle = doc.createElementNS(ns, 'circle');
        circle.setAttribute('cx', '8');
        circle.setAttribute('cy', '8');
        circle.setAttribute('r', '5.5');
        const hands = doc.createElementNS(ns, 'path');
        hands.setAttribute('d', 'M8 5v3.2l2.1 1.4');
        svg.append(circle, hands);
      } else {
        const bars = doc.createElementNS(ns, 'path');
        bars.setAttribute('d', 'M3 4.5h10M3 8h7M3 11.5h4.5');
        svg.append(bars);
      }
      return svg;
    }

    /**
     * Styles for the single-list in-place pinned section, unpinned sort toggle,
     * and live running / waiting-for-input workspace indicators.
     */
    const INLINE_CSS = `
.dsh-wp-bar {
  display: flex; align-items: center; gap: 4px; width: 100%;
  min-height: 28px; margin: 0 0 2px;
  padding: 0 calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px) - 2px);
  box-sizing: border-box;
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; font-weight: 500;
  line-height: 20px;
}
.dsh-wp-bar[hidden] { display: none }
.dsh-wp-bar[data-has-pins="false"] {
  min-height: 24px;
  justify-content: flex-end;
  margin-bottom: 2px;
}
.dsh-wp-bar[data-has-pins="true"][data-collapsed="true"] {
  margin-bottom: 6px; padding-bottom: 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.28)));
}
.dsh-wp-bar-toggle {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--dsh-sidebar-label-gap, 6px);
  min-height: 26px; padding: 3px 4px 3px 2px; margin: 0; border: 0;
  border-radius: var(--dsw-radius-md); background: transparent;
  color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.dsh-wp-bar-toggle[hidden] { display: none }
.dsh-wp-sort-btn {
  flex: none; display: inline-flex; align-items: center; gap: 4px;
  height: 22px; padding: 0 6px; margin: 0; border: 0;
  border-radius: var(--dsw-radius-sm); background: transparent;
  color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 11px; font-weight: 500;
  line-height: 16px; cursor: pointer; white-space: nowrap;
}
.dsh-wp-sort-btn[data-dsh-wp-sort-btn="recent"] {
  color: var(--dsw-alias-label-secondary);
}
.dsh-wp-sort-glyph {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
}
@media (hover: hover) {
  .dsh-wp-bar-toggle:hover,
  .dsh-wp-sort-btn:hover {
    background-color: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}
.dsh-wp-bar-toggle:focus-visible,
.dsh-wp-sort-btn:focus-visible,
[data-dsh-wp-unpin-btn]:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.dsh-wp-bar-glyph {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 16px; color: var(--dsw-alias-label-tertiary);
}
.dsh-wp-bar-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.dsh-wp-bar-activity {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  margin-left: auto; padding: 0 2px;
}
.dsh-wp-bar-activity[hidden] { display: none }
.dsh-wp-bar-count {
  flex: none; margin-left: auto; color: var(--dsw-alias-label-tertiary);
  font-size: 12px; font-variant-numeric: tabular-nums;
}
.dsh-wp-bar-activity:not([hidden]) + .dsh-wp-bar-count {
  margin-left: 2px;
}
[data-sidebar-list-area][data-dsh-wp-collapsed="true"] [data-dsh-wp-section="pinned"] {
  display: none !important;
}
[data-dsh-wp-boundary="true"] {
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.28)));
}
[data-dsh-wp-pinned="true"]::after {
  content: '';
  flex: none;
  display: inline-block;
  width: 13px;
  height: 13px;
  margin-left: 4px;
  background-color: var(--dsw-alias-label-caption, currentColor);
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M9.4 3h5.2v1.7h-1v4.4l2.4 2v1.5H7v-1.5l2.4-2V4.7h-1zM11.1 12.6h1.8V21h-1.8z'/%3E%3C/svg%3E") no-repeat center / contain;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M9.4 3h5.2v1.7h-1v4.4l2.4 2v1.5H7v-1.5l2.4-2V4.7h-1zM11.1 12.6h1.8V21h-1.8z'/%3E%3C/svg%3E") no-repeat center / contain;
}
[data-dsh-wp-activity] {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 16px;
  height: 16px;
  margin-left: 2px;
}
.dsh-wp-spinner {
  flex: none;
  display: inline-block;
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  border-radius: 50%;
  border: 1.75px solid rgba(77, 107, 254, 0.24);
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 24%, transparent);
  border-top-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  animation: dsh-wp-spin 0.85s linear infinite;
}
.dsh-wp-bar-activity .dsh-wp-spinner {
  width: 10px;
  height: 10px;
  border-width: 1.5px;
}
.dsh-wp-wait-dot {
  flex: none;
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background-color: var(--dsw-alias-state-warn-primary, #f59e0b);
  box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.45);
  animation: dsh-wp-pulse 1.8s ease-out infinite;
}
.dsh-wp-bar-activity .dsh-wp-wait-dot {
  width: 6px;
  height: 6px;
}
.dsh-wp-activity-count {
  flex: none;
  font-size: 10px;
  font-weight: 600;
  line-height: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
[data-dsh-wp-activity="waiting"] .dsh-wp-activity-count {
  color: var(--dsw-alias-state-warn-primary, #f59e0b);
}
@keyframes dsh-wp-spin {
  to { transform: rotate(360deg); }
}
@keyframes dsh-wp-pulse {
  0% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.45); }
  70% { box-shadow: 0 0 0 5px rgba(245, 158, 11, 0); }
  100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-wp-spinner {
    animation: none;
    border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  }
  .dsh-wp-wait-dot {
    animation: none;
    box-shadow: none;
  }
}
[data-dsh-wp-unpin-btn] {
  flex: none;
  display: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  margin: 0 0 0 2px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
@media (hover: hover) {
  [data-dsh-wp-pinned="true"]:hover::after,
  [data-dsh-wp-pinned="true"]:focus-within::after {
    display: none;
  }
  [data-dsh-wp-pinned="true"]:hover [data-dsh-wp-unpin-btn],
  [data-dsh-wp-pinned="true"]:focus-within [data-dsh-wp-unpin-btn] {
    display: inline-flex;
  }
  [data-dsh-wp-unpin-btn]:hover {
    background-color: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}
@media (hover: none) {
  [data-dsh-wp-pinned="true"]::after { display: none }
  [data-dsh-wp-unpin-btn] { display: inline-flex }
}
`;

    return {
      inject: ['contextMenus', 'workspaces', 'slots', 'locale'],
      apply(ctx) {
        const contextMenus = ctx.get('contextMenus');
        const workspaces = ctx.get('workspaces');
        const locale = ctx.get('locale');
        if (contextMenus === undefined || workspaces === undefined) {
          console.warn('[workspace-pin] contextMenus or workspaces service is unavailable; the pin action is off');
          return;
        }

        if (locale !== undefined && typeof locale.register === 'function') {
          ctx.effect(() => locale.register(NS, { en, zh }), 'workspace-pin: dictionaries');
        }

        /**
         * Translate one key, falling back to the browser language when the
         * locale service is absent (a reduced composition).
         * @param key - dictionary key.
         * @param values - placeholder values.
         * @returns the localized text.
         */
        const tr = (key, values) => {
          if (locale !== undefined && typeof locale.bind === 'function') {
            try {
              const text = locale.bind(NS)(key, values);
              if (typeof text === 'string' && text !== key) return text;
            } catch (error) {
              console.warn('[workspace-pin] translation unavailable:', error);
            }
          }
          const dictionary = /^zh\b/i.test((window.navigator && window.navigator.language) || '') ? zh : en;
          const template = dictionary[key] !== undefined ? dictionary[key] : en[key];
          if (template === undefined) return key;
          return template.replace(/\{(\w+)\}/g, (whole, name) =>
            values !== undefined && values[name] !== undefined ? String(values[name]) : whole);
        };

        /** Optional Host-backed settings form for durable, cross-browser pin storage. */
        const configForms = ctx.get('configForms');
        const hostForm = configForms !== undefined && typeof configForms.get === 'function'
          ? configForms.get(SETTINGS_NS)
          : undefined;
        /** Optional Session Controller service for recency timestamps and live running state. */
        const sessions = ctx.get('sessions');
        /** Optional UI Session service for pending interactions (approval / plan-review / question). */
        const uiSession = ctx.get('uiSession');

        const state = {
          /** Ordered pin list, most recently pinned first. */
          pins: hostForm === undefined ? readLocalPins() : [],
          /** Section expansion state; defaults to expanded. */
          expanded: hostForm === undefined ? readLocalExpanded() : true,
          /** Unpinned workspace sort order (`recent` | `manual`); defaults to `recent`. */
          unpinnedSort: hostForm === undefined ? readLocalSort() : 'recent',
          /** Whether Host persistence is currently authoritative (`host` | `local` | `loading`). */
          storageMode: hostForm === undefined ? 'local' : 'loading',
          /** Guard ensuring legacy localStorage migration runs at most once. */
          migrated: false,
          /** Ids missing from the previous ready list, awaiting confirmation before pruning. */
          missing: [],
          /** True while this plugin's own `insertBefore` calls are executing. */
          reordering: false,
          /** Active user drag of an unpinned workspace in `recent` mode, for auto-switching to `manual`. */
          pendingDrag: null,
          /** Epoch ms before which passive ordering stays off after a refusal. */
          cooldownUntil: 0,
          /** Coalescing timer for passive ordering passes. */
          timer: undefined,
          /** Serializes every pin mutation and reorder so operations never interleave. */
          chain: Promise.resolve(),
        };

        /** @returns the current Workspace rows in Host registry order. */
        const currentItems = () => workspaces.list.getSnapshot().items;

        /** @returns the current Workspace ids in Host registry order. */
        const currentIds = () => currentItems().map((item) => item.workspaceId);

        /** @returns the current archived session id set from workspaces snapshot. */
        const currentArchivedSet = () => {
          const snap = workspaces.list.getSnapshot();
          return new Set(Array.isArray(snap.archivedSessionIds) ? snap.archivedSessionIds : []);
        };

        /** @returns the current SessionListState snapshot, or undefined when unavailable. */
        const currentSessionList = () => (
          sessions !== undefined && sessions.list !== undefined && typeof sessions.list.getSnapshot === 'function'
            ? sessions.list.getSnapshot()
            : undefined
        );

        const pinListeners = new Set();
        const expandedListeners = new Set();
        const sortListeners = new Set();

        function notifyListeners(set) {
          for (const listener of Array.from(set)) {
            try {
              listener();
            } catch (error) {
              console.warn('[workspace-pin] listener failed:', error);
            }
          }
        }

        /** Update in-memory pins and notify subscribers without writing back to storage. */
        function applyPinsLocal(next) {
          const clean = normalizePins(next);
          if (sameOrder(clean, state.pins)) return;
          state.pins = clean;
          notifyListeners(pinListeners);
        }

        /** Update in-memory expansion and notify subscribers without writing back to storage. */
        function applyExpandedLocal(value) {
          const next = value === true;
          if (next === state.expanded) return;
          state.expanded = next;
          notifyListeners(expandedListeners);
        }

        /** Update in-memory unpinned sort mode and notify subscribers without writing back to storage. */
        function applySortLocal(mode) {
          const next = normalizeSort(mode);
          if (next === state.unpinnedSort) return;
          state.unpinnedSort = next;
          notifyListeners(sortListeners);
        }

        /**
         * Persist the pin list to Host config (when ready & writable) or local
         * fallback storage, updating in-memory state only on acceptance.
         * @param next - complete ordered pin list.
         * @returns whether persistence succeeded.
         */
        async function savePins(next) {
          const clean = normalizePins(next);
          if (hostForm !== undefined) {
            const snap = hostForm.getSnapshot();
            if (snap.status === 'ready') {
              if (snap.writable !== true) return false;
              try {
                const accepted = await hostForm.set('pinnedWorkspaceIds', clean);
                if (accepted !== true) return false;
                applyPinsLocal(clean);
                return true;
              } catch (error) {
                console.warn('[workspace-pin] host pin write rejected:', error);
                return false;
              }
            }
            if (snap.status === 'loading') {
              return false;
            }
          }
          writeLocalPins(clean);
          applyPinsLocal(clean);
          return true;
        }

        /**
         * Persist pinned section expansion to Host config or local fallback storage.
         * @param value - wanted expansion.
         */
        function saveExpanded(value) {
          const next = value === true;
          applyExpandedLocal(next);
          if (hostForm !== undefined) {
            const snap = hostForm.getSnapshot();
            if (snap.status === 'ready' && snap.writable === true) {
              Promise.resolve(hostForm.set('groupExpanded', next)).catch((error) => {
                console.warn('[workspace-pin] host expansion write rejected:', error);
              });
              return;
            }
          }
          writeLocalExpanded(next);
        }

        /**
         * Persist unpinned sort mode to Host config (when ready & writable) or
         * local fallback storage, updating in-memory state only on acceptance.
         * @param mode - `'recent' | 'manual'`.
         * @returns whether persistence succeeded.
         */
        async function saveUnpinnedSort(mode) {
          const clean = normalizeSort(mode);
          if (hostForm !== undefined) {
            const snap = hostForm.getSnapshot();
            if (snap.status === 'ready') {
              if (snap.writable !== true) return false;
              try {
                const accepted = await hostForm.set('unpinnedSort', clean);
                if (accepted !== true) return false;
                applySortLocal(clean);
                return true;
              } catch (error) {
                console.warn('[workspace-pin] host sort write rejected:', error);
                return false;
              }
            }
            if (snap.status === 'loading') {
              return false;
            }
          }
          writeLocalSort(clean);
          applySortLocal(clean);
          return true;
        }

        const pinSource = {
          getSnapshot: () => state.pins,
          subscribe: (listener) => {
            pinListeners.add(listener);
            return () => { pinListeners.delete(listener); };
          },
        };

        /**
         * Serialize one async task behind the previous one.
         * @param task - work resolving to its own result.
         * @returns promise of the task's result.
         */
        function enqueue(task) {
          const next = state.chain.then(task, task);
          state.chain = next.then(() => undefined, () => undefined);
          return next;
        }

        /**
         * Drop pins whose Workspace registration is gone, only after two
         * consecutive ready lists agree.
         * @param liveIds - ids present in the current ready list.
         */
        async function pruneMissing(liveIds) {
          if (state.storageMode === 'loading') return;
          const liveSet = new Set(liveIds);
          const missing = state.pins.filter((id) => !liveSet.has(id));
          if (missing.length === 0) {
            state.missing = [];
            return;
          }
          const prevMissing = new Set(state.missing);
          const confirmed = missing.filter((id) => prevMissing.has(id));
          if (confirmed.length > 0) {
            const confirmedSet = new Set(confirmed);
            await savePins(state.pins.filter((id) => !confirmedSet.has(id)));
          }
          state.missing = missing;
        }

        /**
         * Lift every pinned Workspace above unpinned ones and, when
         * `unpinnedSort === 'recent'`, order unpinned Workspaces by most recent
         * activity descending. Aborts early if a step makes no progress.
         * @returns whether the list now satisfies the wanted order.
         */
        async function runPass() {
          const snapshot = workspaces.list.getSnapshot();
          if (snapshot.phase !== 'ready') return false;
          if (state.pins.length > 0) {
            await pruneMissing(currentIds());
          } else {
            state.missing = [];
          }

          const sessionList = currentSessionList();
          // While the Session controller is still loading its initial catalog,
          // keep pinned Workspaces at the top without prematurely reshuffling
          // unpinned Workspaces using incomplete timestamps.
          const effectiveSort = (
            state.unpinnedSort === 'recent'
            && (sessionList === undefined || sessionList.phase === 'ready')
          ) ? 'recent' : 'manual';

          if (state.pins.length === 0 && effectiveSort === 'manual') {
            return true;
          }

          state.reordering = true;
          try {
            const archivedSet = currentArchivedSet();
            const limit = snapshot.items.length + 1;
            for (let step = 0; step <= limit; step += 1) {
              const items = currentItems();
              const ids = items.map((item) => item.workspaceId);
              const want = orderedIds(items, state.pins, effectiveSort, currentSessionList(), archivedSet);
              const at = want.findIndex((id, index) => ids[index] !== id);
              if (at === -1) return true;
              const anchor = ids[at];
              if (anchor === undefined) return false;
              await workspaces.insertBefore(want[at], anchor);
              if (sameOrder(currentIds(), ids)) return false;
            }
            return false;
          } catch (error) {
            state.cooldownUntil = Date.now() + FAILURE_COOLDOWN_MS;
            console.warn('[workspace-pin] reorder rejected:', error);
            return false;
          } finally {
            state.reordering = false;
          }
        }

        /**
         * Move one Workspace to the head of the pinned block, skipping no-op RPCs
         * when it is already first or the only Workspace.
         * @param workspaceId - Workspace to lift.
         * @returns whether the Workspace is now at the head of the pinned block.
         */
        async function moveToHead(workspaceId) {
          const snapshot = workspaces.list.getSnapshot();
          if (snapshot.phase !== 'ready') return false;
          const ids = currentIds();
          if (!ids.includes(workspaceId)) return false;
          if (ids.length <= 1 || ids[0] === workspaceId) return true;

          const pinSet = new Set(state.pins);
          const others = ids.filter((id) => id !== workspaceId && pinSet.has(id));
          const anchor = others.length > 0
            ? others[0]
            : ids.find((id) => id !== workspaceId && !pinSet.has(id));
          if (anchor === undefined) return true;
          state.reordering = true;
          try {
            await workspaces.insertBefore(workspaceId, anchor);
            return true;
          } catch (error) {
            state.cooldownUntil = Date.now() + FAILURE_COOLDOWN_MS;
            console.warn('[workspace-pin] reorder rejected:', error);
            return false;
          } finally {
            state.reordering = false;
          }
        }

        /** Coalesce a burst of list updates into one passive ordering pass. */
        function schedule() {
          window.clearTimeout(state.timer);
          state.timer = window.setTimeout(() => {
            state.timer = undefined;
            void enqueue(async () => {
              if (state.storageMode === 'loading') return false;
              if (Date.now() < state.cooldownUntil) return false;
              return runPass();
            }).catch(() => false);
          }, SETTLE_MS);
        }

        /**
         * Switch unpinned sort mode (`recent` <-> `manual`), persist it, and
         * apply the resulting order immediately.
         * @param nextMode - `'recent' | 'manual'`.
         * @param options - optional `{ notifyManualDrag?: boolean; throwOnFailure?: boolean }`.
         */
        async function switchSortMode(nextMode, options = {}) {
          const targetMode = normalizeSort(nextMode);
          const ok = await enqueue(async () => {
            window.clearTimeout(state.timer);
            state.timer = undefined;
            const saved = await saveUnpinnedSort(targetMode);
            if (saved !== true) return false;
            if (workspaces.list.getSnapshot().phase === 'ready') {
              await runPass();
            }
            return true;
          });
          if (ok !== true) {
            if (options.throwOnFailure === true) {
              throw new Error('workspace sort mode was not applied');
            }
            if (typeof contextMenus.notify === 'function') {
              contextMenus.notify(tr('sortSaveFailed'), false);
            }
            return false;
          }
          if (options.notifyManualDrag === true && typeof contextMenus.notify === 'function') {
            contextMenus.notify(tr('switchedToManual'), true, {
              label: tr('undo'),
              failureLabel: tr('undoFailed'),
              run: () => switchSortMode('recent', { throwOnFailure: true }),
            });
          }
          return true;
        }

        /**
         * Adopt Host config snapshots and perform one-time migration of legacy
         * browser-local pins into Host storage on first upgrade.
         */
        function syncFromHostForm() {
          if (hostForm === undefined) return;
          const snap = hostForm.getSnapshot();
          if (snap.status === 'loading') return;
          if (snap.status === 'unavailable') {
            if (state.storageMode !== 'local') {
              state.storageMode = 'local';
              state.missing = [];
              applyPinsLocal(readLocalPins());
              applyExpandedLocal(readLocalExpanded());
              applySortLocal(readLocalSort());
              schedule();
            }
            return;
          }

          state.storageMode = 'host';
          const value = snap.value && typeof snap.value === 'object' ? snap.value : {};
          const hostPins = normalizePins(value.pinnedWorkspaceIds);
          const hostExpanded = value.groupExpanded !== false;
          const hostSort = normalizeSort(value.unpinnedSort);

          applyExpandedLocal(hostExpanded);
          let needSchedule = false;
          if (hostSort !== state.unpinnedSort) {
            applySortLocal(hostSort);
            if (hostSort === 'recent') needSchedule = true;
          }
          if (!sameOrder(hostPins, state.pins)) {
            state.missing = [];
            applyPinsLocal(hostPins);
            needSchedule = true;
          }
          if (needSchedule) schedule();

          if (state.migrated !== true && snap.writable === true && hostPins.length === 0) {
            const wsSnap = workspaces.list.getSnapshot();
            if (wsSnap.phase === 'ready') {
              state.migrated = true;
              const liveSet = new Set(wsSnap.items.map((item) => item.workspaceId));
              const legacyPins = readLocalPins().filter((id) => liveSet.has(id));
              const legacyCollapsed = readLocalExpanded() === false;
              if (legacyPins.length > 0 || legacyCollapsed) {
                void enqueue(async () => {
                  const ops = [];
                  if (legacyPins.length > 0) ops.push({ op: 'set', path: ['pinnedWorkspaceIds'], value: legacyPins });
                  if (legacyCollapsed) ops.push({ op: 'set', path: ['groupExpanded'], value: false });
                  const ok = typeof hostForm.mutate === 'function'
                    ? await hostForm.mutate(ops)
                    : (legacyPins.length > 0 ? await hostForm.set('pinnedWorkspaceIds', legacyPins) : true);
                  if (ok === true) {
                    if (legacyPins.length > 0) applyPinsLocal(legacyPins);
                    if (legacyCollapsed) applyExpandedLocal(false);
                    await runPass();
                  }
                }).catch((error) => {
                  console.warn('[workspace-pin] legacy migration skipped:', error);
                });
              }
            }
          } else if (hostPins.length > 0) {
            state.migrated = true;
          }
        }

        if (hostForm !== undefined) {
          ctx.effect(() => {
            const unsubForm = hostForm.subscribe(syncFromHostForm);
            const unsubWsForMigration = workspaces.list.subscribe(() => {
              if (state.migrated !== true) syncFromHostForm();
            });
            syncFromHostForm();
            return () => {
              unsubForm();
              unsubWsForMigration();
            };
          }, 'workspace-pin: host config sync');
        }

        ctx.effect(() => {
          const onWorkspaceListChange = () => {
            if (state.reordering) return;
            // If the user just dragged an unpinned workspace while in `recent`
            // mode and its position changed, honor their manual placement by
            // switching unpinned sort to `manual` with an Undo toast.
            const drag = state.pendingDrag;
            if (drag !== null) {
              if (Date.now() > drag.expiresAt || state.unpinnedSort !== 'recent') {
                state.pendingDrag = null;
              } else {
                const pinSet = new Set(state.pins);
                const unpinnedNow = currentIds().filter((id) => !pinSet.has(id));
                if (
                  sameMembers(unpinnedNow, drag.unpinnedBefore)
                  && !sameOrder(unpinnedNow, drag.unpinnedBefore)
                ) {
                  state.pendingDrag = null;
                  window.clearTimeout(state.timer);
                  state.timer = undefined;
                  void switchSortMode('manual', { notifyManualDrag: true });
                  return;
                }
              }
            }
            schedule();
          };

          const unsubscribeWorkspaces = workspaces.list.subscribe(onWorkspaceListChange);
          const unsubscribeSessions = (
            sessions !== undefined
            && sessions.list !== undefined
            && typeof sessions.list.subscribe === 'function'
          )
            ? sessions.list.subscribe(() => {
              if (state.unpinnedSort === 'recent' && !state.reordering) {
                schedule();
              }
            })
            : undefined;
          schedule();
          return () => {
            unsubscribeWorkspaces();
            if (unsubscribeSessions !== undefined) unsubscribeSessions();
            window.clearTimeout(state.timer);
            state.timer = undefined;
          };
        }, 'workspace-pin: order watcher');

        // Fallback cross-tab sync when Host configForms is unavailable.
        ctx.effect(() => {
          const onStorage = (event) => {
            if (state.storageMode !== 'local') return;
            if (event.key === null || event.key === STORAGE_KEY) {
              const next = readLocalPins();
              if (!sameOrder(next, state.pins)) {
                state.missing = [];
                applyPinsLocal(next);
                schedule();
              }
            }
            if (event.key === null || event.key === EXPANDED_KEY) {
              applyExpandedLocal(readLocalExpanded());
            }
            if (event.key === null || event.key === SORT_KEY) {
              const nextSort = readLocalSort();
              if (nextSort !== state.unpinnedSort) {
                applySortLocal(nextSort);
                if (nextSort === 'recent') schedule();
              }
            }
          };
          window.addEventListener('storage', onStorage);
          return () => { window.removeEventListener('storage', onStorage); };
        }, 'workspace-pin: fallback storage sync');

        /**
         * Whether the current Peer may reorder one Workspace; an absent
         * authority service leaves the Host request authoritative.
         * @param workspaceId - the Workspace the menu was raised on.
         * @returns false only when the permission source reports it.
         */
        function mayReorder(workspaceId) {
          const remoteAccess = ctx.get('remoteAccess');
          if (remoteAccess === undefined || typeof remoteAccess.source !== 'function') return true;
          try {
            return remoteAccess.source('workspace', workspaceId, 'workspace/insertBefore')
              .getSnapshot() !== false;
          } catch (_error) {
            return true;
          }
        }

        /**
         * Undo a pin: restore the Workspace near its previous slot (falling back
         * cleanly to just below the remaining pinned block if the captured
         * successor was deleted or moved) and remove its pin from storage.
         * @param workspaceId - Workspace to restore.
         * @param successor - id that followed it before pinning; omitted when it was last.
         */
        async function restore(workspaceId, successor) {
          const ok = await enqueue(async () => {
            const ids = currentIds();
            const remainingPins = state.pins.filter((id) => id !== workspaceId);
            const remainingSet = new Set(remainingPins);

            let anchor;
            if (
              successor !== undefined
              && successor !== workspaceId
              && ids.includes(successor)
              && !remainingSet.has(successor)
            ) {
              anchor = successor;
            } else {
              anchor = ids.find((id) => id !== workspaceId && !remainingSet.has(id));
            }

            if (ids.includes(workspaceId)) {
              const currentIndex = ids.indexOf(workspaceId);
              const anchorIndex = anchor === undefined ? ids.length : ids.indexOf(anchor);
              const alreadyPlaced = anchor === undefined
                ? currentIndex === ids.length - 1
                : currentIndex + 1 === anchorIndex;
              if (!alreadyPlaced) {
                state.reordering = true;
                try {
                  await workspaces.insertBefore(workspaceId, anchor);
                } catch (error) {
                  console.warn('[workspace-pin] restore rejected:', error);
                  return false;
                } finally {
                  state.reordering = false;
                }
              }
            }

            state.missing = [];
            const saved = await savePins(remainingPins);
            if (saved !== true) return false;
            await runPass();
            return true;
          });
          if (ok !== true) throw new Error('workspace order restore was not applied');
        }

        /**
         * Undo an unpin: add the Workspace back to pins, persist it, and lift it
         * back above unpinned rows. Rejects on failure so the toast displays `undoFailed`.
         * @param workspaceId - Workspace to pin again.
         */
        async function restorePin(workspaceId) {
          const ok = await enqueue(async () => {
            if (workspaces.list.getSnapshot().phase !== 'ready') return false;
            const wasPinned = state.pins.includes(workspaceId);
            const nextPins = [workspaceId].concat(state.pins.filter((id) => id !== workspaceId));
            state.missing = [];
            if (!(await savePins(nextPins))) return false;
            const moved = (await moveToHead(workspaceId)) && (await runPass());
            if (!moved) {
              if (!wasPinned) {
                await savePins(state.pins.filter((id) => id !== workspaceId));
              }
              return false;
            }
            return true;
          });
          if (ok !== true) throw new Error('workspace pin restore was not applied');
        }

        /**
         * Remove a pin. Remaining pinned Workspaces stay ahead of the unpinned
         * block, so the released Workspace settles just below the pinned block.
         * @param workspaceId - Workspace to unpin.
         * @returns whether the unpin succeeded.
         */
        async function unpinWorkspace(workspaceId) {
          const item = currentItems().find((candidate) => candidate.workspaceId === workspaceId);
          const title = item === undefined ? workspaceId : titleOf(item);
          const ok = await enqueue(async () => {
            if (!state.pins.includes(workspaceId)) return true;
            const nextPins = state.pins.filter((id) => id !== workspaceId);
            if (!(await savePins(nextPins))) return false;
            if (workspaces.list.getSnapshot().phase === 'ready') {
              await runPass();
            }
            return true;
          });
          if (ok !== true) {
            if (typeof contextMenus.notify === 'function') {
              contextMenus.notify(tr('failed', { title }), false);
            }
            return false;
          }
          if (typeof contextMenus.notify === 'function') {
            contextMenus.notify(tr('unpinned', { title }), true, {
              label: tr('undo'),
              failureLabel: tr('undoFailed'),
              run: () => restorePin(workspaceId),
            });
          }
          return true;
        }

        /**
         * Pin one Workspace at the head of the pinned block. Confirmation is
         * raised only after both Host persistence and Host ordering accept the
         * change; failures roll back only this id without clobbering concurrent edits.
         * @param target - the captured workspace menu target.
         */
        async function pinWorkspace(target) {
          const workspaceId = target.workspaceId;
          const items = currentItems();
          const title = typeof target.displayTitle === 'string' && target.displayTitle !== ''
            ? target.displayTitle
            : basenameOf(target.path);

          let successor;
          const ok = await enqueue(async () => {
            if (workspaces.list.getSnapshot().phase !== 'ready') return false;
            const idsBefore = currentIds();
            const index = idsBefore.indexOf(workspaceId);
            if (index === -1) return false;
            successor = idsBefore[index + 1];

            const wasPinned = state.pins.includes(workspaceId);
            const nextPins = [workspaceId].concat(state.pins.filter((id) => id !== workspaceId));
            state.missing = [];
            if (!(await savePins(nextPins))) return false;

            const moved = (await moveToHead(workspaceId)) && (await runPass());
            if (!moved) {
              if (!wasPinned) {
                await savePins(state.pins.filter((id) => id !== workspaceId));
              }
              return false;
            }
            return true;
          });

          if (ok !== true) {
            if (typeof contextMenus.notify === 'function') {
              contextMenus.notify(tr('failed', { title }), false);
            }
            return;
          }
          if (typeof contextMenus.notify === 'function') {
            const parent = parentTitleOf(items, target.path);
            contextMenus.notify(
              parent === undefined
                ? tr('pinned', { title })
                : tr('pinnedNested', { title, parent }),
              true,
              { label: tr('undo'), failureLabel: tr('undoFailed'), run: () => restore(workspaceId, successor) },
            );
          }
        }

        ctx.effect(() => contextMenus.register({
          id: 'workspace-pin.toggle',
          target: 'workspace',
          order: 150,
          observe: (target) => {
            const sources = [pinSource, workspaces.list];
            if (locale !== undefined && typeof locale.subscribe === 'function') {
              sources.push(locale);
            }
            const remoteAccess = ctx.get('remoteAccess');
            if (
              remoteAccess !== undefined
              && typeof remoteAccess.source === 'function'
              && target.workspaceId !== undefined
            ) {
              try {
                sources.push(remoteAccess.source('workspace', target.workspaceId, 'workspace/insertBefore'));
              } catch (_error) {
                // Ignore if remoteAccess does not expose this resource yet.
              }
            }
            return sources;
          },
          resolve: (target) => {
            const workspaceId = target.workspaceId;
            if (workspaceId === undefined || mayReorder(workspaceId) !== true) return [];
            const pinned = state.pins.includes(workspaceId);
            return [{
              id: pinned === true ? 'unpin' : 'pin',
              label: tr(pinned === true ? 'unpin' : 'pin'),
              icon: { key: pinned === true ? ICON_UNPIN : ICON_PIN },
              run: () => {
                if (state.pins.includes(workspaceId)) void unpinWorkspace(workspaceId);
                else void pinWorkspace(target);
              },
            }];
          },
        }), 'workspace-pin: workspace menu item');

        ctx.slots.inject('contextMenu.icon', function* () {
          yield ctx.slots.register({ name: 'contextMenu.icon', key: ICON_PIN }, PinGlyph);
          yield ctx.slots.register({ name: 'contextMenu.icon', key: ICON_UNPIN }, UnpinGlyph);
        });

        /**
         * Compute live running and waiting-for-input activity for each Workspace
         * from `sessions.list` and optional `uiSession.pendingInteractions`.
         * Priority matches DSH native session rows: `waiting` > `running` > `idle`.
         * NOTE: never touch `uiSession.sessionStatus` here — it is a separate
         * Cordis sub-service that throws unless explicitly injected; the live
         * running flag is already maintained on `sessions.list.byId[id].running`.
         * @param items - current WorkspaceView rows.
         * @returns Map<workspaceId, { state: 'waiting' | 'running' | 'idle'; runningCount: number; subagentOnly: boolean; waitingCount: number; fromChild: boolean }>
         */
        function computeWorkspaceActivities(items) {
          const result = new Map();
          const sessionList = currentSessionList();
          const byId = sessionList && sessionList.byId ? sessionList.byId : undefined;
          const projections = sessionList && sessionList.projectionsBySession ? sessionList.projectionsBySession : undefined;
          const pendingMap = (
            uiSession !== undefined
            && uiSession.pendingInteractions !== undefined
            && typeof uiSession.pendingInteractions.getSnapshot === 'function'
          ) ? uiSession.pendingInteractions.getSnapshot() : undefined;

          if (byId === undefined && pendingMap === undefined) {
            return result;
          }

          const archivedSet = currentArchivedSet();
          for (const ws of items) {
            const sessionIds = Array.isArray(ws.sessionIds) ? ws.sessionIds : [];
            let runningDirect = 0;
            let runningSubagentSessions = 0;
            let waitingCount = 0;

            for (const sid of sessionIds) {
              if (archivedSet.has(sid)) continue;
              const summary = byId !== undefined ? byId[sid] : undefined;
              const pending = pendingMap !== undefined && typeof pendingMap.get === 'function'
                ? pendingMap.get(sid)
                : undefined;
              const pendingKind = pending !== undefined && pending !== null ? pending.kind : undefined;
              if (pendingKind === 'approval' || pendingKind === 'plan-review' || pendingKind === 'question') {
                waitingCount += 1;
              }

              const directRunning = summary !== undefined && summary.running === true;
              let hasRunningChild = false;
              const catalog = projections && projections[sid] && projections[sid].values
                ? projections[sid].values.subagentCatalog
                : undefined;
              if (Array.isArray(catalog)) {
                for (const child of catalog) {
                  if (!child || typeof child.id !== 'string') continue;
                  const childRunning = (byId && byId[child.id] ? byId[child.id].running : false) === true;
                  if (childRunning) {
                    hasRunningChild = true;
                    break;
                  }
                }
              }

              if (directRunning) runningDirect += 1;
              else if (hasRunningChild) runningSubagentSessions += 1;
            }

            const runningCount = runningDirect + runningSubagentSessions;
            if (waitingCount > 0 || runningCount > 0) {
              result.set(ws.workspaceId, {
                state: waitingCount > 0 ? 'waiting' : 'running',
                runningCount,
                subagentOnly: runningDirect === 0 && runningSubagentSessions > 0,
                waitingCount,
                fromChild: false,
              });
            }
          }
          return result;
        }

        /**
         * Format localized tooltip / aria-label for one Workspace activity indicator.
         */
        function activityLabelOf(activity) {
          if (activity.fromChild === true) {
            return tr(activity.state === 'waiting' ? 'activityChildWaiting' : 'activityChildRunning');
          }
          if (activity.state === 'waiting') {
            if (activity.waitingCount > 1) return tr('activityWaitingMany', { n: activity.waitingCount });
            if (activity.runningCount > 0) return tr('activityWaitingAndRunning', { n: activity.runningCount });
            return tr('activityWaitingOne');
          }
          if (activity.subagentOnly === true) return tr('activitySubagent');
          if (activity.runningCount > 1) return tr('activityRunningMany', { n: activity.runningCount });
          return tr('activityRunningOne');
        }

        // In-place pinned section framing, unpinned sort toggle, and live
        // running/waiting workspace indicators inside `[data-sidebar-list-area]`.
        ctx.effect(() => {
          const doc = typeof document === 'undefined' ? undefined : document;
          if (doc === undefined) return undefined;

          const existingStyle = doc.getElementById(INLINE_STYLE_ID);
          if (existingStyle !== null) existingStyle.remove();
          const style = doc.createElement('style');
          style.id = INLINE_STYLE_ID;
          style.textContent = INLINE_CSS;
          doc.head.appendChild(style);
          for (const stale of doc.querySelectorAll('[data-dsh-wp-bar], [data-dsh-wp-group]')) stale.remove();

          // Persistent compact header bar above the native workspace tree:
          // left button collapses/expands pinned workspaces; right button
          // toggles unpinned sort mode (recent vs manual).
          const bar = doc.createElement('div');
          bar.className = 'dsh-wp-bar';
          bar.setAttribute('data-dsh-wp-bar', '');
          bar.hidden = true;

          const barToggle = doc.createElement('button');
          barToggle.type = 'button';
          barToggle.className = 'dsh-wp-bar-toggle';
          barToggle.setAttribute('data-dsh-wp-toggle', '');
          barToggle.setAttribute('aria-labelledby', HEADER_TITLE_ID);

          const barGlyph = doc.createElement('span');
          barGlyph.className = 'dsh-wp-bar-glyph';
          barGlyph.setAttribute('aria-hidden', 'true');
          const barTitle = doc.createElement('span');
          barTitle.id = HEADER_TITLE_ID;
          barTitle.className = 'dsh-wp-bar-title';
          const barActivity = doc.createElement('span');
          barActivity.className = 'dsh-wp-bar-activity';
          barActivity.setAttribute('data-dsh-wp-bar-activity', 'idle');
          barActivity.setAttribute('role', 'img');
          barActivity.hidden = true;
          const barCount = doc.createElement('span');
          barCount.className = 'dsh-wp-bar-count';
          barCount.setAttribute('aria-hidden', 'true');
          barToggle.append(barGlyph, barTitle, barActivity, barCount);

          barToggle.addEventListener('click', () => {
            saveExpanded(!state.expanded);
            sync();
          });

          const barSortBtn = doc.createElement('button');
          barSortBtn.type = 'button';
          barSortBtn.className = 'dsh-wp-sort-btn';
          barSortBtn.setAttribute('data-dsh-wp-sort-btn', state.unpinnedSort);
          const barSortGlyph = doc.createElement('span');
          barSortGlyph.className = 'dsh-wp-sort-glyph';
          barSortGlyph.setAttribute('aria-hidden', 'true');
          const barSortLabel = doc.createElement('span');
          barSortLabel.className = 'dsh-wp-sort-label';
          barSortBtn.append(barSortGlyph, barSortLabel);

          barSortBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const nextMode = state.unpinnedSort === 'recent' ? 'manual' : 'recent';
            void switchSortMode(nextMode);
          });

          bar.append(barToggle, barSortBtn);

          let host = null;
          let hostParent = null;
          let frame;
          let retry;
          let retryAttempts = 0;
          let hostObserver;
          let parentObserver;
          let bodyObserver;
          let disposed = false;

          const onHostDragStart = (event) => {
            if (state.unpinnedSort !== 'recent') return;
            const rawTarget = event && event.target;
            const targetEl = rawTarget && rawTarget.nodeType === 3 ? rawTarget.parentElement : rawTarget;
            const row = targetEl && typeof targetEl.closest === 'function'
              ? targetEl.closest('[data-row-key^="workspace:"]')
              : null;
            if (row === null) return;
            const key = row.getAttribute('data-row-key') || '';
            const workspaceId = key.slice('workspace:'.length);
            if (!workspaceId || state.pins.includes(workspaceId)) return;
            const pinSet = new Set(state.pins);
            state.pendingDrag = {
              workspaceId,
              unpinnedBefore: currentIds().filter((id) => !pinSet.has(id)),
              expiresAt: Date.now() + 15000,
            };
          };

          const onHostDragEnd = () => {
            if (state.pendingDrag !== null) {
              state.pendingDrag.expiresAt = Date.now() + 2000;
            }
          };

          /** @returns the current list area, or null when unmounted. */
          const findArea = () => doc.querySelector('[data-sidebar-list-area]');

          /** Whether a DOM node belongs to this plugin rather than React's workspace tree. */
          const isPluginOwnedNode = (node) => {
            if (!node) return false;
            if (node === bar || bar.contains(node)) return true;
            if (typeof node.getAttribute === 'function') {
              if (node.getAttribute('data-dsh-wp-unpin-btn') !== null) return true;
              if (node.getAttribute('data-dsh-wp-activity') !== null) return true;
            }
            return false;
          };

          /** Remove all in-place attributes and injected controls/indicators under `root`. */
          const clearDecorations = (root) => {
            if (root === null || root === undefined) return;
            root.removeAttribute('data-dsh-wp-collapsed');
            for (const el of root.querySelectorAll('[data-dsh-wp-section]')) {
              el.removeAttribute('data-dsh-wp-section');
            }
            for (const el of root.querySelectorAll('[data-dsh-wp-boundary]')) {
              el.removeAttribute('data-dsh-wp-boundary');
            }
            for (const el of root.querySelectorAll('[data-dsh-wp-pinned]')) {
              el.removeAttribute('data-dsh-wp-pinned');
            }
            for (const el of root.querySelectorAll('[data-dsh-wp-activity]')) {
              el.remove();
            }
            for (const btn of root.querySelectorAll('[data-dsh-wp-unpin-btn]')) {
              btn.remove();
            }
          };

          /**
           * Attach or refresh the trailing hover quick-unpin button on one
           * pinned native workspace row without disturbing React's own children.
           */
          const ensureUnpinButton = (row, workspaceId, title) => {
            const label = tr('unpinRow', { title });
            let btn = null;
            for (const child of row.children) {
              if (child.getAttribute('data-dsh-wp-unpin-btn') !== null) {
                btn = child;
                break;
              }
            }
            if (btn === null) {
              btn = doc.createElement('button');
              btn.type = 'button';
              btn.setAttribute('data-dsh-wp-unpin-btn', workspaceId);
              btn.append(domClose(doc));
              btn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                const id = btn.getAttribute('data-dsh-wp-unpin-btn');
                if (id) void unpinWorkspace(id);
              });
              row.appendChild(btn);
            } else if (btn.getAttribute('data-dsh-wp-unpin-btn') !== workspaceId) {
              btn.setAttribute('data-dsh-wp-unpin-btn', workspaceId);
            }
            if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label);
            if (btn.title !== label) btn.title = label;
          };

          /** Remove quick-unpin button from a native row that is no longer pinned. */
          const removeUnpinButton = (row) => {
            for (const child of Array.from(row.children)) {
              if (child.getAttribute('data-dsh-wp-unpin-btn') !== null) child.remove();
            }
          };

          /**
           * Attach or refresh the live running spinner / waiting amber dot on
           * one workspace row, preserving the DOM node across unchanged frames
           * so CSS animations never reset.
           */
          const syncRowActivity = (row, activity) => {
            let badge = null;
            let unpinBtn = null;
            for (const child of row.children) {
              if (child.getAttribute('data-dsh-wp-activity') !== null) badge = child;
              else if (child.getAttribute('data-dsh-wp-unpin-btn') !== null) unpinBtn = child;
            }
            if (activity === undefined || activity.state === 'idle') {
              if (badge !== null) badge.remove();
              return;
            }

            const count = activity.state === 'waiting' ? activity.waitingCount : activity.runningCount;
            const showCount = activity.fromChild !== true && count >= 2;
            const label = activityLabelOf(activity);
            const sig = `${activity.state}:${showCount ? count : 0}`;

            if (badge === null) {
              badge = doc.createElement('span');
              badge.setAttribute('role', 'img');
              if (unpinBtn !== null) row.insertBefore(badge, unpinBtn);
              else row.appendChild(badge);
            } else if (unpinBtn !== null) {
              const kids = Array.from(row.children);
              if (kids.indexOf(badge) > kids.indexOf(unpinBtn)) {
                row.insertBefore(badge, unpinBtn);
              }
            }

            if (badge.getAttribute('data-dsh-wp-activity') !== activity.state) {
              badge.setAttribute('data-dsh-wp-activity', activity.state);
            }
            if (badge.getAttribute('data-dsh-wp-activity-sig') !== sig) {
              badge.setAttribute('data-dsh-wp-activity-sig', sig);
              const glyph = doc.createElement('span');
              glyph.className = activity.state === 'waiting' ? 'dsh-wp-wait-dot' : 'dsh-wp-spinner';
              glyph.setAttribute('aria-hidden', 'true');
              if (showCount) {
                const num = doc.createElement('span');
                num.className = 'dsh-wp-activity-count';
                num.setAttribute('aria-hidden', 'true');
                num.textContent = String(count);
                badge.replaceChildren(glyph, num);
              } else {
                badge.replaceChildren(glyph);
              }
            }
            if (badge.getAttribute('aria-label') !== label) badge.setAttribute('aria-label', label);
            if (badge.title !== label) badge.title = label;
          };

          /** Watch `document.body` ONLY while `[data-sidebar-list-area]` is absent. */
          function ensureBodyWatch() {
            if (disposed || bodyObserver !== undefined || !doc.body) return;
            bodyObserver = new MutationObserver(() => {
              if (findArea() !== null) {
                stopBodyWatch();
                scheduleDom();
              }
            });
            bodyObserver.observe(doc.body, { childList: true, subtree: true });
          }

          function stopBodyWatch() {
            if (bodyObserver !== undefined) {
              bodyObserver.disconnect();
              bodyObserver = undefined;
            }
          }

          function detachHostListeners(el) {
            if (el !== null && typeof el.removeEventListener === 'function') {
              el.removeEventListener('dragstart', onHostDragStart);
              el.removeEventListener('dragend', onHostDragEnd);
            }
          }

          function detachHostObservers() {
            if (hostObserver !== undefined) {
              hostObserver.disconnect();
              hostObserver = undefined;
            }
            if (parentObserver !== undefined) {
              parentObserver.disconnect();
              parentObserver = undefined;
            }
          }

          /**
           * Reconcile in-place pinned markers, boundary divider, hover quick
           * unpin buttons, live running/waiting indicators, and the compact top bar.
           */
          function sync() {
            if (disposed) return;
            const target = findArea();
            if (target !== host) {
              if (host !== null) {
                detachHostListeners(host);
                clearDecorations(host);
              }
              host = target;
              hostParent = target !== null ? target.parentElement : null;
              detachHostObservers();
              if (host !== null) {
                retryAttempts = 0;
                stopBodyWatch();
                if (typeof host.addEventListener === 'function') {
                  host.addEventListener('dragstart', onHostDragStart);
                  host.addEventListener('dragend', onHostDragEnd);
                }
                hostObserver = new MutationObserver((mutations) => {
                  const external = mutations.some((record) => {
                    if (isPluginOwnedNode(record.target)) return false;
                    const added = record.addedNodes ? Array.from(record.addedNodes) : [];
                    const removed = record.removedNodes ? Array.from(record.removedNodes) : [];
                    if (added.length > 0 || removed.length > 0) {
                      return added.some((n) => !isPluginOwnedNode(n)) || removed.some((n) => !isPluginOwnedNode(n));
                    }
                    return true;
                  });
                  if (external) scheduleDom();
                });
                hostObserver.observe(host, { childList: true, subtree: true });
                if (hostParent !== null) {
                  parentObserver = new MutationObserver(() => {
                    if (host === null || !host.isConnected) scheduleDom();
                  });
                  parentObserver.observe(hostParent, { childList: true });
                }
              } else {
                ensureBodyWatch();
              }
            }

            if (host === null || !host.isConnected) {
              bar.hidden = true;
              if (bar.parentNode !== null) bar.remove();
              return;
            }

            const wsRows = Array.from(host.querySelectorAll('[data-row-key^="workspace:"]'));
            if (wsRows.length === 0) {
              // Rail, SearchResults, FlatList, or empty list: hide and clean up.
              clearDecorations(host);
              bar.hidden = true;
              if (bar.parentNode !== null) bar.remove();
              return;
            }

            const items = currentItems();
            const pinSet = new Set(state.pins);
            const itemById = new Map(items.map((item) => [item.workspaceId, item]));
            const activities = computeWorkspaceActivities(items);

            // Bubble activity from hidden nested workspaces up to their nearest
            // visible collapsed ancestor in Workspace Tree mode.
            const visibleRowIds = new Set();
            const visibleRowById = new Map();
            for (const row of wsRows) {
              const key = row.getAttribute('data-row-key') || '';
              const wid = key.slice('workspace:'.length);
              if (wid !== '') {
                visibleRowIds.add(wid);
                visibleRowById.set(wid, row);
              }
            }
            for (const [wid, act] of Array.from(activities.entries())) {
              if (visibleRowIds.has(wid)) continue;
              const childItem = itemById.get(wid);
              if (childItem === undefined) continue;
              const childPath = folderPath(childItem.path);
              if (childPath === '') continue;
              let bestAncestor = null;
              let bestLen = -1;
              for (const candidateId of visibleRowIds) {
                const candidate = itemById.get(candidateId);
                if (candidate === undefined) continue;
                const candPath = folderPath(candidate.path);
                if (candPath === '' || candPath === childPath || !childPath.startsWith(candPath + '/')) continue;
                if (candPath.length > bestLen) {
                  bestAncestor = candidateId;
                  bestLen = candPath.length;
                }
              }
              if (bestAncestor !== null) {
                const ancestorRow = visibleRowById.get(bestAncestor);
                if (ancestorRow && ancestorRow.getAttribute('aria-expanded') === 'false') {
                  const existing = activities.get(bestAncestor);
                  if (existing === undefined) {
                    activities.set(bestAncestor, {
                      state: act.state,
                      runningCount: act.runningCount,
                      subagentOnly: act.subagentOnly,
                      waitingCount: act.waitingCount,
                      fromChild: true,
                    });
                  } else if (act.state === 'waiting' && existing.state !== 'waiting') {
                    activities.set(bestAncestor, {
                      ...existing,
                      state: 'waiting',
                      waitingCount: existing.waitingCount + act.waitingCount,
                    });
                  }
                }
              }
            }

            const treeRoot = host.querySelector('[role="tree"]');

            /**
             * Resolve the enclosing workspace `.groupSection` even when host
             * primitives (e.g. HoverCard / AnimatedRows) wrap the row or tree.
             * @returns {{ section: Element | null; isTopLevel: boolean }}
             */
            const resolveSection = (row) => {
              // 1. Primary: WorkspaceBrowser stamps `--dsh-workspace-indent` on every `.groupSection`
              //    (`0px` for top-level workspaces, `12px+` for nested tree children).
              let cur = row.parentElement;
              while (cur !== null && cur !== host && cur !== treeRoot) {
                const indent = cur.style && typeof cur.style.getPropertyValue === 'function'
                  ? cur.style.getPropertyValue('--dsh-workspace-indent').trim()
                  : '';
                if (indent !== '') {
                  return { section: cur, isTopLevel: indent === '0px' || indent === '0' };
                }
                cur = cur.parentElement;
              }
              // 2. Fallback: find the direct child of `treeRoot` (or single inner wrapper).
              if (treeRoot !== null) {
                let container = treeRoot;
                while (
                  container.children.length === 1
                  && container.children[0].querySelector('[data-row-key^="workspace:"]') !== null
                  && container.children[0].querySelectorAll('[data-row-key^="workspace:"]').length === wsRows.length
                  && wsRows.length > 1
                ) {
                  container = container.children[0];
                }
                let node = row;
                while (node !== null && node.parentElement !== null && node.parentElement !== container) {
                  node = node.parentElement;
                }
                if (node !== null && node.parentElement === container) {
                  return { section: node, isTopLevel: true };
                }
              }
              return { section: row.parentElement, isTopLevel: row.parentElement !== null };
            };

            let visiblePinnedCount = 0;
            let pinnedRunningCount = 0;
            let pinnedWaitingCount = 0;
            const topPinnedSections = [];
            let hasTopUnpinnedSection = false;
            const activePinnedSections = new Set();

            for (const row of wsRows) {
              const key = row.getAttribute('data-row-key') || '';
              const workspaceId = key.slice('workspace:'.length);
              const isPinned = pinSet.has(workspaceId);
              const { section, isTopLevel } = resolveSection(row);
              const rowActivity = activities.get(workspaceId);

              if (isPinned) {
                visiblePinnedCount += 1;
                if (rowActivity !== undefined) {
                  if (rowActivity.state === 'waiting') pinnedWaitingCount += 1;
                  else if (rowActivity.state === 'running') pinnedRunningCount += 1;
                }
                if (row.getAttribute('data-dsh-wp-pinned') !== 'true') {
                  row.setAttribute('data-dsh-wp-pinned', 'true');
                }
                const item = itemById.get(workspaceId);
                const title = item !== undefined ? titleOf(item) : workspaceId;
                ensureUnpinButton(row, workspaceId, title);
                if (isTopLevel && section !== null) {
                  activePinnedSections.add(section);
                  topPinnedSections.push(section);
                  if (section.getAttribute('data-dsh-wp-section') !== 'pinned') {
                    section.setAttribute('data-dsh-wp-section', 'pinned');
                  }
                }
              } else {
                if (row.getAttribute('data-dsh-wp-pinned') !== null) {
                  row.removeAttribute('data-dsh-wp-pinned');
                }
                removeUnpinButton(row);
                if (isTopLevel && section !== null) {
                  hasTopUnpinnedSection = true;
                }
              }

              syncRowActivity(row, rowActivity);
            }

            // Clear stale section markers from unpinned or moved sections.
            for (const el of host.querySelectorAll('[data-dsh-wp-section]')) {
              if (!activePinnedSections.has(el)) el.removeAttribute('data-dsh-wp-section');
            }

            // Place bottom divider on the last top-level pinned section when unpinned rows follow.
            const boundarySection = (topPinnedSections.length > 0 && hasTopUnpinnedSection)
              ? topPinnedSections[topPinnedSections.length - 1]
              : null;
            for (const el of host.querySelectorAll('[data-dsh-wp-boundary]')) {
              if (el !== boundarySection) el.removeAttribute('data-dsh-wp-boundary');
            }
            if (boundarySection !== null && boundarySection.getAttribute('data-dsh-wp-boundary') !== 'true') {
              boundarySection.setAttribute('data-dsh-wp-boundary', 'true');
            }

            const hasPins = visiblePinnedCount > 0 && topPinnedSections.length > 0;
            const showSortToggle = wsRows.length > 1 || hasPins;
            if (!hasPins && !showSortToggle) {
              host.removeAttribute('data-dsh-wp-collapsed');
              bar.hidden = true;
              if (bar.parentNode !== null) bar.remove();
              return;
            }

            const collapsed = hasPins && state.expanded !== true;
            if (collapsed) host.setAttribute('data-dsh-wp-collapsed', 'true');
            else host.removeAttribute('data-dsh-wp-collapsed');

            bar.hidden = false;
            bar.setAttribute('data-has-pins', hasPins ? 'true' : 'false');
            bar.setAttribute('data-collapsed', collapsed ? 'true' : 'false');

            if (hasPins) {
              barToggle.hidden = false;
              barToggle.setAttribute('aria-expanded', String(!collapsed));
              barGlyph.replaceChildren(domChevron(doc, !collapsed));
              const labelText = tr('panel');
              if (barTitle.textContent !== labelText) barTitle.textContent = labelText;
              const countText = String(visiblePinnedCount);
              if (barCount.textContent !== countText) barCount.textContent = countText;

              // Surface active pinned workspace status on the header bar when collapsed.
              const collapsedState = collapsed
                ? (pinnedWaitingCount > 0 ? 'waiting' : (pinnedRunningCount > 0 ? 'running' : 'idle'))
                : 'idle';
              if (collapsedState === 'idle') {
                barActivity.hidden = true;
                barActivity.setAttribute('data-dsh-wp-bar-activity', 'idle');
              } else {
                barActivity.hidden = false;
                if (barActivity.getAttribute('data-dsh-wp-bar-activity') !== collapsedState) {
                  barActivity.setAttribute('data-dsh-wp-bar-activity', collapsedState);
                  const dot = doc.createElement('span');
                  dot.className = collapsedState === 'waiting' ? 'dsh-wp-wait-dot' : 'dsh-wp-spinner';
                  dot.setAttribute('aria-hidden', 'true');
                  barActivity.replaceChildren(dot);
                }
                const tip = collapsedState === 'waiting'
                  ? tr(pinnedWaitingCount > 1 ? 'pinnedWaitingMany' : 'pinnedWaiting', { n: pinnedWaitingCount })
                  : tr(pinnedRunningCount > 1 ? 'pinnedRunningMany' : 'pinnedRunning', { n: pinnedRunningCount });
                if (barActivity.getAttribute('aria-label') !== tip) barActivity.setAttribute('aria-label', tip);
                if (barActivity.title !== tip) barActivity.title = tip;
              }
            } else {
              barToggle.hidden = true;
              barActivity.hidden = true;
              barActivity.setAttribute('data-dsh-wp-bar-activity', 'idle');
            }

            // Update the unpinned sort toggle button.
            const sortMode = state.unpinnedSort;
            if (barSortBtn.getAttribute('data-dsh-wp-sort-btn') !== sortMode) {
              barSortBtn.setAttribute('data-dsh-wp-sort-btn', sortMode);
              barSortGlyph.replaceChildren(domSortGlyph(doc, sortMode));
            } else if (barSortGlyph.children.length === 0) {
              barSortGlyph.replaceChildren(domSortGlyph(doc, sortMode));
            }
            barSortBtn.setAttribute('aria-pressed', sortMode === 'recent' ? 'true' : 'false');
            const sortText = hasPins
              ? tr(sortMode === 'recent' ? 'sortRecentShort' : 'sortManualShort')
              : tr(sortMode === 'recent' ? 'sortRecentLabel' : 'sortManualLabel');
            if (barSortLabel.textContent !== sortText) barSortLabel.textContent = sortText;
            const sortTip = hasPins
              ? tr(sortMode === 'recent' ? 'sortRecentTip' : 'sortManualTip')
              : tr(sortMode === 'recent' ? 'sortRecentTipNoPins' : 'sortManualTipNoPins');
            if (barSortBtn.title !== sortTip) barSortBtn.title = sortTip;
            if (barSortBtn.getAttribute('aria-label') !== sortTip) barSortBtn.setAttribute('aria-label', sortTip);

            if (host.firstChild !== bar) {
              host.insertBefore(bar, host.firstChild);
            }
          }

          /** Coalesce DOM work into one animation frame, retrying while the list is not mounted yet. */
          function scheduleDom() {
            if (disposed || frame !== undefined) return;
            frame = window.requestAnimationFrame(() => {
              frame = undefined;
              sync();
              if (host === null) armRetry();
            });
          }

          function armRetry() {
            if (disposed || retry !== undefined) return;
            retryAttempts += 1;
            if (retryAttempts > 40) return;
            retry = window.setTimeout(() => {
              retry = undefined;
              scheduleDom();
            }, 400);
          }

          const unsubscribePins = pinSource.subscribe(() => { scheduleDom(); });
          const unsubscribeExpanded = (() => {
            const listener = () => { scheduleDom(); };
            expandedListeners.add(listener);
            return () => { expandedListeners.delete(listener); };
          })();
          const unsubscribeSort = (() => {
            const listener = () => { scheduleDom(); };
            sortListeners.add(listener);
            return () => { sortListeners.delete(listener); };
          })();
          const unsubscribeWorkspaces = workspaces.list.subscribe(() => { scheduleDom(); });
          const unsubscribeSessions = (
            sessions !== undefined
            && sessions.list !== undefined
            && typeof sessions.list.subscribe === 'function'
          ) ? sessions.list.subscribe(() => { scheduleDom(); }) : undefined;
          const unsubscribePending = (
            uiSession !== undefined
            && uiSession.pendingInteractions !== undefined
            && typeof uiSession.pendingInteractions.subscribe === 'function'
          ) ? uiSession.pendingInteractions.subscribe(() => { scheduleDom(); }) : undefined;
          const unsubscribeLocale = locale !== undefined && typeof locale.subscribe === 'function'
            ? locale.subscribe(() => { scheduleDom(); })
            : undefined;

          scheduleDom();

          return () => {
            disposed = true;
            if (frame !== undefined) window.cancelAnimationFrame(frame);
            if (retry !== undefined) window.clearTimeout(retry);
            stopBodyWatch();
            detachHostObservers();
            detachHostListeners(host);
            unsubscribePins();
            unsubscribeExpanded();
            unsubscribeSort();
            unsubscribeWorkspaces();
            if (unsubscribeSessions !== undefined) unsubscribeSessions();
            if (unsubscribePending !== undefined) unsubscribePending();
            if (unsubscribeLocale !== undefined) unsubscribeLocale();
            clearDecorations(host);
            bar.remove();
            style.remove();
          };
        }, 'workspace-pin: in-place pinned section, sort toggle, and activity indicators');
      },
    };
  },
});
