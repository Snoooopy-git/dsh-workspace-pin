import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

/* -------------------------------------------------------------------------- */
/* Minimal DOM + Browser harness for running client.js directly in Node       */
/* -------------------------------------------------------------------------- */

function createMockDom() {
  const listeners = new Map();
  let nextId = 0;

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    add(...names) { for (const n of names) this._set.add(n); }
    remove(...names) { for (const n of names) this._set.delete(n); }
    contains(name) { return this._set.has(name); }
    toString() { return [...this._set].join(' '); }
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this._uid = ++nextId;
      this.tagName = String(tagName).toUpperCase();
      this.ownerDocument = ownerDocument;
      this.attributes = new Map();
      this.children = [];
      this.parentNode = null;
      this.hidden = false;
      this.type = '';
      this.title = '';
      this._textContent = '';
      this.classList = new MockClassList(this);
      this._styleMap = new Map();
      this.style = {
        setProperty: (k, v) => { this._styleMap.set(k, String(v)); },
        getPropertyValue: (k) => this._styleMap.get(k) || '',
      };
      this._listeners = new Map();
      this.scrolledIntoView = 0;
      this.clicked = 0;
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._syncFromString(v); }
    get parentElement() { return this.parentNode; }
    get firstChild() { return this.children[0] || null; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._textContent = String(v);
      for (const c of this.children) c.parentNode = null;
      this.children = [];
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name === 'class') this.classList._syncFromString(value);
    }
    getAttribute(name) {
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    removeAttribute(name) {
      this.attributes.delete(name);
    }
    append(...nodes) {
      for (const node of nodes) this.appendChild(node);
    }
    appendChild(node) {
      if (node.parentNode) node.remove();
      node.parentNode = this;
      this.children.push(node);
      this.ownerDocument._notifyMutation(this);
      return node;
    }
    insertBefore(node, ref) {
      if (node.parentNode) node.remove();
      node.parentNode = this;
      if (ref === null || ref === undefined) {
        this.children.push(node);
      } else {
        const idx = this.children.indexOf(ref);
        if (idx === -1) this.children.push(node);
        else this.children.splice(idx, 0, node);
      }
      this.ownerDocument._notifyMutation(this);
      return node;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) {
        if (n.parentNode) n.remove();
        n.parentNode = this;
        this.children.push(n);
      }
      this.ownerDocument._notifyMutation(this);
    }
    remove() {
      if (!this.parentNode) return;
      const parent = this.parentNode;
      const idx = parent.children.indexOf(this);
      if (idx !== -1) parent.children.splice(idx, 1);
      this.parentNode = null;
      this.ownerDocument._notifyMutation(parent);
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(selector) {
      if (selector.includes(',')) {
        return selector.split(',').some((part) => this.matches(part.trim()));
      }
      if (selector === '[data-sidebar-list-area]') return this.attributes.has('data-sidebar-list-area');
      if (selector === '[data-dsh-wp-group]') return this.attributes.has('data-dsh-wp-group');
      if (selector === '[data-dsh-wp-bar]') return this.attributes.has('data-dsh-wp-bar');
      if (selector === '[data-dsh-wp-toggle]') return this.attributes.has('data-dsh-wp-toggle');
      if (selector === '[data-dsh-wp-sort-btn]') return this.attributes.has('data-dsh-wp-sort-btn');
      if (selector === '[data-dsh-wp-bar-activity]') return this.attributes.has('data-dsh-wp-bar-activity');
      if (selector === '[data-dsh-wp-section]') return this.attributes.has('data-dsh-wp-section');
      if (selector === '[data-dsh-wp-boundary]') return this.attributes.has('data-dsh-wp-boundary');
      if (selector === '[data-dsh-wp-pinned]') return this.attributes.has('data-dsh-wp-pinned');
      if (selector === '[data-dsh-wp-activity]') return this.attributes.has('data-dsh-wp-activity');
      if (selector === '[data-dsh-wp-unpin-btn]') return this.attributes.has('data-dsh-wp-unpin-btn');
      if (selector === '[role="tree"]') return this.attributes.get('role') === 'tree';
      if (selector === '[data-row-key]') return this.attributes.has('data-row-key');
      if (selector === '[data-row-key^="workspace:"]') {
        const val = this.attributes.get('data-row-key');
        return typeof val === 'string' && val.startsWith('workspace:');
      }
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
      if (selector.startsWith('#')) return this.id === selector.slice(1);
      return false;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatch(type, event = {}) {
      const ev = {
        target: this,
        defaultPrevented: false,
        stopped: false,
        bubbles: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        ...event,
      };
      let cur = this;
      while (cur) {
        for (const fn of cur._listeners.get(type) || []) fn(ev);
        if (ev.stopped || !ev.bubbles) break;
        cur = cur.parentNode;
      }
      return ev;
    }
    click() {
      this.clicked += 1;
      return this.dispatch('click');
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    scrollIntoView() {
      this.scrolledIntoView += 1;
    }
    getBoundingClientRect() {
      return { left: 42, top: 100, right: 200, bottom: 132, width: 158, height: 32 };
    }
  }

  const observers = new Set();
  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
    }
    observe(target, opts) {
      this.targets.push({ target, opts: opts || {} });
      observers.add(this);
    }
    disconnect() {
      this.targets = [];
      observers.delete(this);
    }
  }

  const doc = {
    head: null,
    body: null,
    activeElement: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    getElementById(id) {
      return doc.head.querySelector('#' + id) || doc.body.querySelector('#' + id);
    },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    _notifyMutation(target) {
      for (const obs of Array.from(observers)) {
        for (const entry of obs.targets) {
          const hit = entry.target === target || (entry.opts.subtree && entry.target.contains(target));
          if (hit) {
            obs.cb([{ target }]);
            break;
          }
        }
      }
    },
  };
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);

  const storageMap = new Map();
  const localStorage = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); },
    clear() { storageMap.clear(); },
    _map: storageMap,
  };

  let rafId = 0;
  const rafQueue = new Map();
  const timers = new Map();
  let timerId = 0;

  const win = {
    localStorage,
    navigator: { language: 'zh-CN' },
    requestAnimationFrame(cb) {
      const id = ++rafId;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout(cb, ms) {
      const id = ++timerId;
      timers.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev) {
      for (const fn of listeners.get(type) || []) fn(ev);
    },
    _flushRaf() {
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) cb();
    },
    _flushTimers() {
      const batch = Array.from(timers.entries());
      timers.clear();
      for (const [, entry] of batch) entry.cb();
    },
  };

  return { doc, win, MutationObserver: MockMutationObserver, observers };
}

function loadClientPlugin(options = {}) {
  const { doc, win, MutationObserver, observers } = createMockDom();
  let loadedModule;
  const clientCode = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8');

  const sandbox = {
    window: win,
    document: doc,
    MutationObserver,
    console: { warn: () => {}, error: () => {}, log: () => {} },
    Date,
    Promise,
    Set,
    Map,
    Array,
    Object,
    JSON,
    String,
    Number,
    Boolean,
    Error,
    RegExp,
  };
  win.__ModuleLoader__ = {
    load(def) { loadedModule = def; },
  };
  vm.runInNewContext(clientCode, sandbox, { filename: 'client.js' });
  assert.ok(loadedModule, 'client.js must call window.__ModuleLoader__.load');

  const plugin = loadedModule.factory((name) => {
    if (name === 'react') {
      return { createElement: (type, props, ...children) => ({ type, props, children }) };
    }
    throw new Error(`Unexpected require: ${name}`);
  });

  // Mock workspaces service
  let wsItems = (options.workspaces || []).map((w) => ({ ...w }));
  let wsPhase = options.phase || 'ready';
  let archivedSessionIds = [...(options.archivedSessionIds || [])];
  const wsListeners = new Set();
  const insertCalls = [];
  let rejectInsert = options.rejectInsert || false;
  let noopInsert = false;

  const workspaces = {
    list: {
      getSnapshot: () => ({ phase: wsPhase, items: wsItems, archivedSessionIds }),
      subscribe: (fn) => { wsListeners.add(fn); return () => wsListeners.delete(fn); },
    },
    async insertBefore(id, beforeId) {
      insertCalls.push({ id, beforeId });
      if (rejectInsert) throw new Error('denied');
      if (noopInsert) return;
      const idx = wsItems.findIndex((w) => w.workspaceId === id);
      if (idx === -1) throw new Error('missing source');
      if (beforeId !== undefined && !wsItems.some((w) => w.workspaceId === beforeId)) {
        throw new Error('missing anchor');
      }
      const [moved] = wsItems.splice(idx, 1);
      if (beforeId === undefined) wsItems.push(moved);
      else wsItems.splice(wsItems.findIndex((w) => w.workspaceId === beforeId), 0, moved);
      for (const fn of wsListeners) fn();
    },
  };

  // Optional mock sessions service
  let sessionState = options.sessions === undefined
    ? null
    : {
      phase: options.sessions.phase ?? 'ready',
      ids: [...(options.sessions.ids || Object.keys(options.sessions.byId || {}))],
      byId: structuredClone(options.sessions.byId || {}),
      projectionsBySession: structuredClone(options.sessions.projectionsBySession || {}),
    };
  const sessionListeners = new Set();
  const sessions = sessionState === null ? undefined : {
    list: {
      getSnapshot: () => sessionState,
      subscribe: (fn) => { sessionListeners.add(fn); return () => sessionListeners.delete(fn); },
    },
  };

  // Optional mock uiSession service (pendingInteractions)
  let pendingMap = options.pendingInteractions !== undefined
    ? new Map(Object.entries(options.pendingInteractions))
    : null;
  const pendingListeners = new Set();
  const uiSession = pendingMap === null ? undefined : new Proxy({
    pendingInteractions: {
      getSnapshot: () => pendingMap,
      subscribe: (fn) => { pendingListeners.add(fn); return () => pendingListeners.delete(fn); },
    },
  }, {
    // Mirror Cordis 0.3.0 service-access enforcement: reading a sub-service
    // that the plugin did not declare in `inject` throws at runtime.
    get(target, prop, receiver) {
      if (prop === 'sessionStatus') {
        throw new Error('cannot get property "uiSession.sessionStatus" without inject');
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  // Mock configForms (Host persistence)
  let hostFormState = options.hostForm === null
    ? null
    : {
      status: options.hostForm?.status ?? 'ready',
      writable: options.hostForm?.writable ?? true,
      value: {
        pinnedWorkspaceIds: [...(options.hostForm?.pins || [])],
        groupExpanded: options.hostForm?.expanded ?? true,
        unpinnedSort: options.hostForm?.unpinnedSort ?? 'recent',
      },
    };
  const hostFormListeners = new Set();
  const hostWrites = [];
  let rejectHostWrite = false;

  const hostForm = hostFormState === null ? undefined : {
    getSnapshot: () => ({ ...hostFormState, value: { ...hostFormState.value } }),
    subscribe: (fn) => { hostFormListeners.add(fn); return () => hostFormListeners.delete(fn); },
    async set(field, value) {
      hostWrites.push({ field, value: structuredClone(value) });
      if (rejectHostWrite) return false;
      hostFormState.value[field] = structuredClone(value);
      for (const fn of hostFormListeners) fn();
      return true;
    },
    async mutate(ops) {
      hostWrites.push({ ops: structuredClone(ops) });
      if (rejectHostWrite) return false;
      for (const op of ops) {
        if (op.op === 'set' && op.path.length === 1) {
          hostFormState.value[op.path[0]] = structuredClone(op.value);
        }
      }
      for (const fn of hostFormListeners) fn();
      return true;
    },
  };

  const configForms = hostForm === undefined ? undefined : {
    get: (ns) => (ns === 'workspace-pin' ? hostForm : undefined),
  };

  // Mock contextMenus
  const menuContributions = [];
  const notifications = [];
  const openedMenus = [];
  const contextMenus = {
    register(contrib) {
      menuContributions.push(contrib);
      return () => {
        const i = menuContributions.indexOf(contrib);
        if (i !== -1) menuContributions.splice(i, 1);
      };
    },
    open(target, point) { openedMenus.push({ target: structuredClone(target), point: structuredClone(point) }); },
    notify(text, success, action) { notifications.push({ text, success, action }); },
  };

  // Mock locale
  let lang = options.lang || 'zh';
  const dicts = new Map();
  const localeListeners = new Set();
  const locale = {
    register(ns, map) { dicts.set(ns, map); return () => dicts.delete(ns); },
    bind(ns) {
      return (key, values) => {
        const dict = dicts.get(ns)?.[lang] || dicts.get(ns)?.en || {};
        const tpl = dict[key];
        if (!tpl) return key;
        return tpl.replace(/\{(\w+)\}/g, (m, k) => (values && values[k] !== undefined ? String(values[k]) : m));
      };
    },
    subscribe(fn) { localeListeners.add(fn); return () => localeListeners.delete(fn); },
    _setLang(next) { lang = next; for (const fn of localeListeners) fn(); },
  };

  // Mock uiWorkspace
  const openedWorkspaces = [];
  let rejectOpenWorkspace = false;
  const uiWorkspace = {
    async openWorkspace(id) {
      openedWorkspaces.push(id);
      if (rejectOpenWorkspace) throw new Error('cannot create session');
    },
  };

  // Mock slots & ctx
  const cleanups = [];
  const services = {
    contextMenus,
    workspaces,
    sessions,
    uiSession,
    locale,
    configForms,
    uiWorkspace,
    remoteAccess: options.remoteAccess,
    slots: {
      inject(_name, fn) {
        const gen = fn();
        if (gen && typeof gen[Symbol.iterator] === 'function') {
          for (const d of gen) if (typeof d === 'function') cleanups.push(d);
        }
      },
      register() { return () => {}; },
    },
  };

  const ctx = {
    get: (name) => services[name],
    slots: services.slots,
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') cleanups.push(dispose);
    },
  };

  if (options.initialLocalPins) {
    win.localStorage.setItem('dsh.workspace-pin.v1', JSON.stringify(options.initialLocalPins));
  }
  if (options.initialLocalExpanded !== undefined) {
    win.localStorage.setItem('dsh.workspace-pin.expanded', options.initialLocalExpanded ? '1' : '0');
  }

  plugin.apply(ctx);

  return {
    doc,
    win,
    observers,
    menuContributions,
    notifications,
    openedMenus,
    openedWorkspaces,
    insertCalls,
    hostWrites,
    locale,
    setWorkspaces(next, phase = wsPhase, nextArchived = archivedSessionIds) {
      wsItems = next.map((w) => ({ ...w }));
      wsPhase = phase;
      archivedSessionIds = [...nextArchived];
      for (const fn of wsListeners) fn();
    },
    getWorkspaceOrder() {
      return wsItems.map((w) => w.workspaceId);
    },
    setSessions(next) {
      sessionState = {
        phase: next.phase ?? 'ready',
        ids: [...(next.ids || Object.keys(next.byId || {}))],
        byId: structuredClone(next.byId || {}),
        projectionsBySession: structuredClone(next.projectionsBySession || {}),
      };
      for (const fn of sessionListeners) fn();
    },
    setPendingInteractions(mapObj) {
      pendingMap = new Map(Object.entries(mapObj || {}));
      for (const fn of pendingListeners) fn();
    },
    setRejectInsert(val) { rejectInsert = val; },
    setNoopInsert(val) { noopInsert = val; },
    setRejectHostWrite(val) { rejectHostWrite = val; },
    setRejectOpenWorkspace(val) { rejectOpenWorkspace = val; },
    pushHostState(nextPins, nextExpanded = true, nextSort = hostFormState.value.unpinnedSort) {
      hostFormState.value.pinnedWorkspaceIds = [...nextPins];
      hostFormState.value.groupExpanded = nextExpanded;
      hostFormState.value.unpinnedSort = nextSort;
      for (const fn of hostFormListeners) fn();
    },
    dispose() { for (const fn of cleanups.splice(0)) fn(); },
  };
}

function mountWorkspaceTreeDom(doc, workspaces, expandedMap = {}) {
  const sidebar = doc.createElement('div');
  const listArea = doc.createElement('div');
  listArea.setAttribute('data-sidebar-list-area', '');
  sidebar.append(listArea);
  doc.body.append(sidebar);

  const treeBody = doc.createElement('div');
  const tree = doc.createElement('div');
  tree.setAttribute('role', 'tree');
  const animatedInner = doc.createElement('div');
  tree.append(animatedInner);
  treeBody.append(tree);
  listArea.append(treeBody);

  const sections = [];
  for (const ws of workspaces) {
    const section = doc.createElement('div');
    section.className = 'groupSection';
    section.style.setProperty('--dsh-workspace-indent', '0px');
    // Mirror real HoverCard anchor wrapper around ProjectRow
    const hoverWrapper = doc.createElement('span');
    hoverWrapper.className = 'hoverAnchor';
    const row = doc.createElement('div');
    row.setAttribute('data-row-key', `workspace:${ws.workspaceId}`);
    row.setAttribute('aria-expanded', String(expandedMap[ws.workspaceId] ?? false));
    row.addEventListener('click', () => {
      const next = row.getAttribute('aria-expanded') === 'true' ? 'false' : 'true';
      row.setAttribute('aria-expanded', next);
    });
    hoverWrapper.append(row);
    section.append(hoverWrapper);
    animatedInner.append(section);
    sections.push({ section, row, workspaceId: ws.workspaceId });
  }
  return { sidebar, listArea, treeBody, tree, animatedInner, sections };
}

/* -------------------------------------------------------------------------- */
/* 1. Manifest, metadata, CSS & bundle integrity                              */
/* -------------------------------------------------------------------------- */

test('manifest, bilingual metadata, detail docs, and CSS syntax are valid', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const enMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'locale', 'en.json'), 'utf8'));
  const zhMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'locale', 'zh.json'), 'utf8'));
  assert.equal(enMeta.meta.detail, 'docs/DETAIL.md');
  assert.equal(zhMeta.meta.detail, 'docs/DETAIL.zh.md');
  assert.ok(fs.existsSync(path.join(ROOT, enMeta.meta.detail)));
  assert.ok(fs.existsSync(path.join(ROOT, zhMeta.meta.detail)));
  assert.ok(fs.existsSync(path.join(ROOT, 'icon.svg')));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-settings'));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-api-workspace-controller'));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-api-session-controller'));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-session'));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'));

  // Publishing metadata: the bundle must be installable as a standalone package.
  assert.equal(pkg.name, 'dsh-workspace-pin');
  assert.equal(pkg.private, undefined, 'published package must not be private');
  assert.equal(pkg.license, 'MIT');
  assert.ok(pkg.repository.url.includes('github.com/Snoooopy-git/dsh-workspace-pin'));
  assert.ok(pkg.files.includes('README.md') && pkg.files.includes('README.zh-CN.md'));
  assert.ok(fs.existsSync(path.join(ROOT, 'LICENSE')));
  assert.ok(fs.existsSync(path.join(ROOT, 'README.md')));
  assert.ok(fs.existsSync(path.join(ROOT, 'README.zh-CN.md')));

  const clientSrc = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8');
  new vm.Script(clientSrc);
  // The browser module id must equal the package name, or the bundle never binds.
  const loaderId = clientSrc.match(/__ModuleLoader__\.load\(\{\s*id:\s*'([^']+)'/);
  assert.ok(loaderId, 'client.js declares a module loader id');
  assert.equal(loaderId[1], pkg.name, 'module loader id must match the package name');
  const patch = fs.readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8');
  assert.ok(patch.includes(`name: '${pkg.name}'`), 'bundle patch must insert the package name');
  const cssMatch = clientSrc.match(/const INLINE_CSS = `([\s\S]*?)`;/);
  assert.ok(cssMatch, 'INLINE_CSS template literal present');
  let balance = 0;
  for (const ch of cssMatch[1]) {
    if (ch === '{') balance += 1;
    else if (ch === '}') balance -= 1;
    assert.ok(balance >= 0, 'CSS braces never go negative');
  }
  assert.equal(balance, 0, 'CSS braces balanced');
  assert.equal(cssMatch[1].includes('${'), false);
});

/* -------------------------------------------------------------------------- */
/* 2. Host persistence, migration, concurrency & undo                         */
/* -------------------------------------------------------------------------- */

test('Host persistence: pins write through configForms, sync remotely, and skip no-op RPCs', async () => {
  const env = loadClientPlugin({
    workspaces: [
      { workspaceId: 'w1', title: 'Alpha', path: 'D:\\work\\Alpha' },
      { workspaceId: 'w2', title: 'Beta', path: 'D:\\work\\Beta' },
    ],
    hostForm: { pins: [], expanded: true },
  });

  const menu = env.menuContributions[0];
  assert.ok(typeof menu.observe === 'function', 'context menu contribution defines observe()');
  const observed = menu.observe({ workspaceId: 'w2' });
  assert.ok(observed.length >= 2);

  // Pin w2 -> writes Host config + moves w2 before w1 + notifies with Undo
  const actions = menu.resolve({ workspaceId: 'w2', path: 'D:\\work\\Beta', displayTitle: 'Beta' });
  assert.equal(actions[0].id, 'pin');
  actions[0].run();
  await new Promise((r) => setTimeout(r, 20));

  assert.deepEqual(env.hostWrites[0], { field: 'pinnedWorkspaceIds', value: ['w2'] });
  assert.deepEqual(env.insertCalls, [{ id: 'w2', beforeId: 'w1' }]);
  assert.equal(env.notifications.length, 1);
  assert.equal(env.notifications[0].success, true);

  // Undo pin -> restores w2 back to end and clears Host pin
  await env.notifications[0].action.run();
  assert.deepEqual(env.hostWrites[env.hostWrites.length - 1], { field: 'pinnedWorkspaceIds', value: [] });

  // Single workspace pin -> skips insertBefore RPC completely
  env.setWorkspaces([{ workspaceId: 'solo', title: 'Solo', path: 'D:\\work\\Solo' }]);
  env.insertCalls.length = 0;
  menu.resolve({ workspaceId: 'solo', path: 'D:\\work\\Solo', displayTitle: 'Solo' })[0].run();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(env.insertCalls.length, 0, 'single workspace pin must not call insertBefore(solo, undefined)');

  env.dispose();
});

test('Host persistence: migrates legacy localStorage pins once on upgrade', async () => {
  const env = loadClientPlugin({
    workspaces: [
      { workspaceId: 'w1', title: 'Alpha', path: 'D:\\work\\Alpha' },
      { workspaceId: 'w2', title: 'Beta', path: 'D:\\work\\Beta' },
    ],
    hostForm: { pins: [], expanded: true },
    initialLocalPins: ['w2', 'stale-gone'],
    initialLocalExpanded: false,
  });

  await new Promise((r) => setTimeout(r, 20));
  assert.equal(env.hostWrites.length, 1);
  assert.deepEqual(env.hostWrites[0].ops, [
    { op: 'set', path: ['pinnedWorkspaceIds'], value: ['w2'] },
    { op: 'set', path: ['groupExpanded'], value: false },
  ]);
  env.dispose();
});

test('Pin failure rolls back only the failed id, and phase !== ready rejects cleanly', async () => {
  const env = loadClientPlugin({
    workspaces: [
      { workspaceId: 'w1', title: 'Alpha', path: 'D:\\work\\Alpha' },
      { workspaceId: 'w2', title: 'Beta', path: 'D:\\work\\Beta' },
    ],
    hostForm: { pins: ['w1'], expanded: true },
    phase: 'loading',
  });

  const menu = env.menuContributions[0];
  menu.resolve({ workspaceId: 'w2', path: 'D:\\work\\Beta', displayTitle: 'Beta' })[0].run();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(env.insertCalls.length, 0, 'must not call insertBefore before phase === ready');
  assert.equal(env.notifications[0].success, false);

  // Ready state, but Host insertBefore rejects -> rolls back w2 while preserving w1
  env.setWorkspaces([
    { workspaceId: 'w1', title: 'Alpha', path: 'D:\\work\\Alpha' },
    { workspaceId: 'w2', title: 'Beta', path: 'D:\\work\\Beta' },
  ], 'ready');
  env.setRejectInsert(true);
  menu.resolve({ workspaceId: 'w2', path: 'D:\\work\\Beta', displayTitle: 'Beta' })[0].run();
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(env.notifications[env.notifications.length - 1].success, false);
  const lastWrite = env.hostWrites[env.hostWrites.length - 1];
  assert.deepEqual(lastWrite, { field: 'pinnedWorkspaceIds', value: ['w1'] });
  env.dispose();
});

test('Unpin Undo awaits Host persistence & reorder and throws on refusal', async () => {
  const env = loadClientPlugin({
    workspaces: [
      { workspaceId: 'w1', title: 'Alpha', path: 'D:\\work\\Alpha' },
      { workspaceId: 'w2', title: 'Beta', path: 'D:\\work\\Beta' },
    ],
    hostForm: { pins: ['w1'], expanded: true },
  });

  const menu = env.menuContributions[0];
  const unpinAction = menu.resolve({ workspaceId: 'w1', path: 'D:\\work\\Alpha', displayTitle: 'Alpha' })[0];
  assert.equal(unpinAction.id, 'unpin');
  unpinAction.run();
  await new Promise((r) => setTimeout(r, 20));

  const notice = env.notifications[env.notifications.length - 1];
  assert.equal(notice.success, true);

  // If Host rejects writes when user clicks Undo, promise MUST reject so toast shows undoFailed
  env.setRejectHostWrite(true);
  await assert.rejects(() => notice.action.run(), /not applied/);
  env.dispose();
});

test('Local fallback mode handles storage clear (key===null) without write-back loop', async () => {
  const env = loadClientPlugin({
    workspaces: [{ workspaceId: 'w1', title: 'Alpha', path: 'D:\\work\\Alpha' }],
    hostForm: null,
    initialLocalPins: ['w1'],
    initialLocalExpanded: false,
  });

  // Simulate another tab clearing localStorage
  env.win.localStorage.clear();
  let writeCount = 0;
  const origSet = env.win.localStorage.setItem;
  env.win.localStorage.setItem = (...args) => { writeCount += 1; return origSet.apply(env.win.localStorage, args); };

  env.win.dispatchEvent('storage', { key: null });
  assert.equal(writeCount, 0, 'storage event must never write back to localStorage');
  const resolved = env.menuContributions[0].resolve({ workspaceId: 'w1', path: 'D:\\work\\Alpha', displayTitle: 'Alpha' });
  assert.equal(resolved[0].id, 'pin', 'pin cleared after localStorage.clear()');
  env.dispose();
});

/* -------------------------------------------------------------------------- */
/* 3. Single-list in-place framing, direct expand, hover unpin, views & focus */
/* -------------------------------------------------------------------------- */

test('In-place framing marks pinned native sections with zero duplicates and hides in Rail / Search / FlatList', () => {
  const workspaces = [
    { workspaceId: 'w1', title: 'Alpha', path: 'D:\\proj\\Alpha' },
    { workspaceId: 'w2', title: 'Beta', path: 'D:\\proj\\Beta' },
    { workspaceId: 'w3', title: 'Gamma', path: 'D:\\proj\\Gamma' },
  ];
  const env = loadClientPlugin({
    workspaces,
    hostForm: { pins: ['w1', 'w2'], expanded: true },
  });

  const { listArea, tree, sections } = mountWorkspaceTreeDom(env.doc, workspaces, { w1: false, w2: false, w3: false });
  env.win._flushRaf();

  // No duplicate list group exists; only one compact header bar above the native tree
  assert.equal(listArea.querySelector('[data-dsh-wp-group]'), null, 'must not duplicate pinned workspaces');
  const bar = listArea.querySelector('[data-dsh-wp-bar]');
  assert.ok(bar && !bar.hidden, 'compact pinned section bar renders');
  assert.equal(listArea.firstChild, bar);
  assert.equal(bar.querySelector('.dsh-wp-bar-count').textContent, '2');

  // Native pinned sections & rows marked in place; divider sits on the LAST pinned section (w2)
  assert.equal(sections[0].section.getAttribute('data-dsh-wp-section'), 'pinned');
  assert.equal(sections[0].section.getAttribute('data-dsh-wp-boundary'), null);
  assert.equal(sections[0].row.getAttribute('data-dsh-wp-pinned'), 'true');
  assert.ok(sections[0].row.querySelector('[data-dsh-wp-unpin-btn]'));

  assert.equal(sections[1].section.getAttribute('data-dsh-wp-section'), 'pinned');
  assert.equal(sections[1].section.getAttribute('data-dsh-wp-boundary'), 'true', 'divider on last pinned section');
  assert.equal(sections[1].row.getAttribute('data-dsh-wp-pinned'), 'true');
  assert.ok(sections[1].row.querySelector('[data-dsh-wp-unpin-btn]'));

  assert.equal(sections[2].section.getAttribute('data-dsh-wp-section'), null);
  assert.equal(sections[2].section.getAttribute('data-dsh-wp-boundary'), null);
  assert.equal(sections[2].row.getAttribute('data-dsh-wp-pinned'), null);
  assert.equal(sections[2].row.querySelector('[data-dsh-wp-unpin-btn]'), null);

  // Switch to Search / FlatList (no workspace: data-row-key) -> bar & decorations removed
  tree.replaceChildren();
  const flatRow = env.doc.createElement('div');
  flatRow.setAttribute('data-row-key', 'session:s1');
  tree.append(flatRow);
  env.win._flushRaf();
  assert.equal(listArea.querySelector('[data-dsh-wp-bar]'), null, 'bar removed in FlatList/Search');
  assert.equal(listArea.querySelector('[data-dsh-wp-unpin-btn]'), null);

  // Switch to collapsed Rail (empty listArea) -> stays hidden
  listArea.replaceChildren();
  env.win._flushRaf();
  assert.equal(listArea.querySelector('[data-dsh-wp-bar]'), null, 'bar stays hidden in Rail');

  env.dispose();
});

test('Direct native expand in pinned zone, hover quick-unpin, bar collapse, locale & clean dispose', async () => {
  const workspaces = [
    { workspaceId: 'w1', title: 'Alpha', path: 'D:\\Alpha' },
    { workspaceId: 'w2', title: 'Beta', path: 'D:\\Beta' },
  ];
  const env = loadClientPlugin({
    workspaces,
    hostForm: { pins: ['w1'], expanded: true },
  });

  const { listArea, sections } = mountWorkspaceTreeDom(env.doc, workspaces, { w1: false, w2: false });
  env.win._flushRaf();

  const bar = listArea.querySelector('[data-dsh-wp-bar]');
  const barToggle = listArea.querySelector('[data-dsh-wp-toggle]');
  assert.ok(bar && barToggle);

  // 1. Clicking pinned workspace directly expands its own native row in place (no jump!)
  sections[0].row.click();
  assert.equal(sections[0].row.getAttribute('aria-expanded'), 'true');

  // 2. Collapsing/expanding the pinned bar sets data-dsh-wp-collapsed and preserves focus on toggle
  barToggle.focus();
  barToggle.click();
  assert.equal(barToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(listArea.getAttribute('data-dsh-wp-collapsed'), 'true');
  assert.equal(env.doc.activeElement, barToggle, 'toggle focus preserved across collapse');
  barToggle.click();
  assert.equal(barToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(listArea.getAttribute('data-dsh-wp-collapsed'), null);

  // 3. Switching locale updates bar title and quick-unpin button aria-label live
  env.locale._setLang('en');
  env.win._flushRaf();
  assert.equal(bar.querySelector('#dsh-wp-bar-title').textContent, 'Pinned workspaces');
  const unpinBtn = sections[0].row.querySelector('[data-dsh-wp-unpin-btn]');
  assert.equal(unpinBtn.getAttribute('aria-label'), 'Unpin "Alpha"');

  // 4. Clicking trailing hover quick-unpin stops propagation (does NOT collapse row) and unpins
  const clickEv = unpinBtn.click();
  assert.equal(clickEv.stopped, true, 'quick-unpin must stopPropagation so row does not toggle');
  assert.equal(sections[0].row.getAttribute('aria-expanded'), 'true', 'row expansion untouched');
  await new Promise((r) => setTimeout(r, 20));
  env.win._flushRaf();

  assert.deepEqual(env.hostWrites[env.hostWrites.length - 1], { field: 'pinnedWorkspaceIds', value: [] });
  assert.equal(bar.getAttribute('data-has-pins'), 'false', 'pinned header hides while sort toggle stays visible for 2+ workspaces');
  assert.equal(barToggle.hidden, true);
  assert.equal(sections[0].row.getAttribute('data-dsh-wp-pinned'), null);
  assert.equal(sections[0].section.getAttribute('data-dsh-wp-boundary'), null);

  env.dispose();
  assert.equal(env.doc.getElementById('dsh-workspace-pin-inline'), null, 'stylesheet removed on dispose');
});

/* -------------------------------------------------------------------------- */
/* 4. Unpinned recent-activity sorting, toggle & drag-to-manual with Undo     */
/* -------------------------------------------------------------------------- */

test('Unpinned workspaces sort by latest non-blank unarchived session activity while pinned order stays untouched', async () => {
  const workspaces = [
    { workspaceId: 'p1', title: 'PinOld', path: 'D:\\p1', sessionIds: ['sp1'], updatedAt: '2026-01-01T00:00:00Z' },
    { workspaceId: 'p2', title: 'PinNew', path: 'D:\\p2', sessionIds: ['sp2'], updatedAt: '2026-01-02T00:00:00Z' },
    { workspaceId: 'u1', title: 'Oldest', path: 'D:\\u1', sessionIds: ['s1', 's1-archived'], updatedAt: '2026-01-01T00:00:00Z' },
    { workspaceId: 'u2', title: 'EmptyNew', path: 'D:\\u2', sessionIds: ['s2-blank'], updatedAt: '2026-06-01T00:00:00Z' },
    { workspaceId: 'u3', title: 'MostRecent', path: 'D:\\u3', sessionIds: ['s3'], updatedAt: '2026-01-01T00:00:00Z' },
  ];
  const env = loadClientPlugin({
    workspaces,
    archivedSessionIds: ['s1-archived'],
    hostForm: { pins: ['p1', 'p2'], expanded: true, unpinnedSort: 'recent' },
    sessions: {
      phase: 'pending',
      byId: {},
    },
  });

  // While sessions.list is still pending, unpinned workspaces are NOT reshuffled prematurely
  env.win._flushTimers();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(env.getWorkspaceOrder(), ['p1', 'p2', 'u1', 'u2', 'u3']);

  // Once sessions become ready, unpinned sort by recency (ignoring archived & blank):
  // u3 (s3: 2026-12-20) > u2 (fallback workspace.updatedAt: 2026-06-01) > u1 (s1: 2026-02-01; s1-archived ignored)
  // Pinned p1, p2 MUST remain in their exact pinned order even though sp2 is newer than sp1!
  env.setSessions({
    phase: 'ready',
    byId: {
      sp1: { id: 'sp1', running: false, blank: false, updatedAt: Date.parse('2026-01-10T00:00:00Z') },
      sp2: { id: 'sp2', running: false, blank: false, updatedAt: Date.parse('2026-12-24T00:00:00Z') },
      s1: { id: 's1', running: false, blank: false, updatedAt: Date.parse('2026-02-01T00:00:00Z') },
      's1-archived': { id: 's1-archived', running: false, blank: false, updatedAt: Date.parse('2026-12-24T12:00:00Z') },
      's2-blank': { id: 's2-blank', running: false, blank: true, updatedAt: Date.parse('2026-12-24T12:00:00Z') },
      s3: { id: 's3', running: false, blank: false, updatedAt: Date.parse('2026-12-20T00:00:00Z') },
    },
  });
  env.win._flushTimers();
  await new Promise((r) => setTimeout(r, 20));

  assert.deepEqual(env.getWorkspaceOrder(), ['p1', 'p2', 'u3', 'u2', 'u1']);

  // New message in u1 bumps s1.updatedAt -> u1 jumps to top of unpinned block in 1 RPC, pins still untouched
  env.insertCalls.length = 0;
  env.setSessions({
    phase: 'ready',
    byId: {
      sp1: { id: 'sp1', running: false, blank: false, updatedAt: Date.parse('2026-01-10T00:00:00Z') },
      sp2: { id: 'sp2', running: false, blank: false, updatedAt: Date.parse('2026-12-24T00:00:00Z') },
      s1: { id: 's1', running: false, blank: false, updatedAt: Date.parse('2026-12-24T15:00:00Z') },
      's1-archived': { id: 's1-archived', running: false, blank: false, updatedAt: Date.parse('2026-12-24T12:00:00Z') },
      's2-blank': { id: 's2-blank', running: false, blank: true, updatedAt: Date.parse('2026-12-24T12:00:00Z') },
      s3: { id: 's3', running: false, blank: false, updatedAt: Date.parse('2026-12-20T00:00:00Z') },
    },
  });
  env.win._flushTimers();
  await new Promise((r) => setTimeout(r, 20));

  assert.deepEqual(env.getWorkspaceOrder(), ['p1', 'p2', 'u1', 'u3', 'u2']);
  assert.equal(env.insertCalls.length, 1, 'promoting one unpinned workspace requires only one insertBefore RPC');
  env.dispose();
});

test('Sort toggle button switches modes, and dragging an unpinned workspace auto-switches to manual with Undo', async () => {
  const workspaces = [
    { workspaceId: 'p1', title: 'Pinned', path: 'D:\\p1', sessionIds: [] },
    { workspaceId: 'u1', title: 'First', path: 'D:\\u1', sessionIds: ['s1'] },
    { workspaceId: 'u2', title: 'Second', path: 'D:\\u2', sessionIds: ['s2'] },
  ];
  const env = loadClientPlugin({
    workspaces,
    hostForm: { pins: ['p1'], expanded: true, unpinnedSort: 'recent' },
    sessions: {
      phase: 'ready',
      byId: {
        s1: { id: 's1', running: false, blank: false, updatedAt: 2000 },
        s2: { id: 's2', running: false, blank: false, updatedAt: 1000 },
      },
    },
  });
  const { listArea, sections } = mountWorkspaceTreeDom(env.doc, workspaces);
  env.win._flushRaf();

  const sortBtn = listArea.querySelector('[data-dsh-wp-sort-btn]');
  assert.ok(sortBtn);
  assert.equal(sortBtn.getAttribute('data-dsh-wp-sort-btn'), 'recent');

  // 1. Clicking sort toggle switches recent -> manual -> recent and persists via Host config
  sortBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  env.win._flushRaf();
  assert.deepEqual(env.hostWrites[env.hostWrites.length - 1], { field: 'unpinnedSort', value: 'manual' });
  assert.equal(sortBtn.getAttribute('data-dsh-wp-sort-btn'), 'manual');

  sortBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  env.win._flushRaf();
  assert.deepEqual(env.hostWrites[env.hostWrites.length - 1], { field: 'unpinnedSort', value: 'recent' });
  assert.equal(sortBtn.getAttribute('data-dsh-wp-sort-btn'), 'recent');

  // 2. Simulate user dragging unpinned u2 above u1 while in recent mode
  sections[2].row.dispatch('dragstart', { bubbles: true });
  // Host applies the user's drop (u2 moved before u1)
  env.setWorkspaces([workspaces[0], workspaces[2], workspaces[1]]);
  sections[2].row.dispatch('dragend', { bubbles: true });
  await new Promise((r) => setTimeout(r, 20));
  env.win._flushRaf();

  assert.equal(sortBtn.getAttribute('data-dsh-wp-sort-btn'), 'manual', 'drag auto-switched unpinned sort to manual');
  assert.deepEqual(env.getWorkspaceOrder(), ['p1', 'u2', 'u1'], 'user manual drop preserved');
  const notice = env.notifications[env.notifications.length - 1];
  assert.ok(notice && notice.success === true && notice.action, 'auto-switch raises Undo toast');

  // 3. Clicking Undo restores recent mode and re-sorts u1 back ahead of u2
  await notice.action.run();
  env.win._flushRaf();
  assert.equal(sortBtn.getAttribute('data-dsh-wp-sort-btn'), 'recent');
  assert.deepEqual(env.getWorkspaceOrder(), ['p1', 'u1', 'u2']);

  env.dispose();
});

/* -------------------------------------------------------------------------- */
/* 5. Live running spinner, waiting amber dot, subagents & bubbling           */
/* -------------------------------------------------------------------------- */

test('Workspace rows show running spinner, multi-session count, waiting amber dot, and bubble when collapsed', () => {
  const workspaces = [
    { workspaceId: 'p1', title: 'PinnedRun', path: 'D:\\p1', sessionIds: ['s-pin'] },
    { workspaceId: 'u1', title: 'MultiRun', path: 'D:\\u1', sessionIds: ['s-run1', 's-run2'] },
    { workspaceId: 'u2', title: 'WaitAndRun', path: 'D:\\u2', sessionIds: ['s-wait'] },
    { workspaceId: 'u3', title: 'SubagentRun', path: 'D:\\u3', sessionIds: ['s-parent'] },
    { workspaceId: 'parent', title: 'Parent', path: 'D:\\tree', sessionIds: [] },
    { workspaceId: 'child', title: 'Child', path: 'D:\\tree\\sub', sessionIds: ['s-child'] },
  ];
  const env = loadClientPlugin({
    workspaces,
    hostForm: { pins: ['p1'], expanded: true, unpinnedSort: 'manual' },
    sessions: {
      phase: 'ready',
      byId: {
        's-pin': { id: 's-pin', running: true, blank: false, updatedAt: 5000 },
        's-run1': { id: 's-run1', running: true, blank: false, updatedAt: 4000 },
        's-run2': { id: 's-run2', running: true, blank: false, updatedAt: 3000 },
        's-wait': { id: 's-wait', running: true, blank: false, updatedAt: 2000 },
        's-parent': { id: 's-parent', running: false, blank: false, updatedAt: 1000 },
        's-sub': { id: 's-sub', running: true, blank: false, updatedAt: 1000 },
        's-child': { id: 's-child', running: true, blank: false, updatedAt: 1000 },
      },
      projectionsBySession: {
        's-parent': { values: { subagentCatalog: [{ id: 's-sub' }] } },
      },
    },
    pendingInteractions: {
      's-wait': { key: 'req-1', kind: 'approval', sessionId: 's-wait' },
    },
  });

  // Mount DOM omitting hidden nested 'child' (parent is collapsed)
  const visibleWorkspaces = workspaces.filter((w) => w.workspaceId !== 'child');
  const { listArea, sections } = mountWorkspaceTreeDom(env.doc, visibleWorkspaces, { parent: false });
  env.win._flushRaf();

  // p1: pinned + running -> spinner badge sits BEFORE unpin button
  const p1Badge = sections[0].row.querySelector('[data-dsh-wp-activity]');
  const p1Unpin = sections[0].row.querySelector('[data-dsh-wp-unpin-btn]');
  assert.ok(p1Badge && p1Badge.getAttribute('data-dsh-wp-activity') === 'running');
  assert.ok(p1Badge.querySelector('.dsh-wp-spinner'));
  assert.ok(sections[0].row.children.indexOf(p1Badge) < sections[0].row.children.indexOf(p1Unpin));

  // u1: 2 running sessions -> spinner + count "2"
  const u1Badge = sections[1].row.querySelector('[data-dsh-wp-activity]');
  assert.equal(u1Badge.getAttribute('data-dsh-wp-activity'), 'running');
  assert.equal(u1Badge.querySelector('.dsh-wp-activity-count').textContent, '2');

  // u2: waiting approval outranks running -> amber pulsing dot
  const u2Badge = sections[2].row.querySelector('[data-dsh-wp-activity]');
  assert.equal(u2Badge.getAttribute('data-dsh-wp-activity'), 'waiting');
  assert.ok(u2Badge.querySelector('.dsh-wp-wait-dot'));

  // u3: parent idle, subagent running -> running spinner
  const u3Badge = sections[3].row.querySelector('[data-dsh-wp-activity]');
  assert.equal(u3Badge.getAttribute('data-dsh-wp-activity'), 'running');

  // parent (collapsed in tree mode): bubbles hidden running child
  const parentBadge = sections[4].row.querySelector('[data-dsh-wp-activity]');
  assert.ok(parentBadge && parentBadge.getAttribute('data-dsh-wp-activity') === 'running');

  // Collapsing the pinned bar surfaces running spinner on the bar itself
  const barToggle = listArea.querySelector('[data-dsh-wp-toggle]');
  const barActivity = listArea.querySelector('[data-dsh-wp-bar-activity]');
  assert.equal(barActivity.hidden, true, 'bar activity hidden while pinned section is expanded');
  barToggle.click();
  assert.equal(barActivity.hidden, false, 'bar activity visible when pinned section collapsed with running pin');
  assert.equal(barActivity.getAttribute('data-dsh-wp-bar-activity'), 'running');

  // Stopping all sessions clears every indicator cleanly
  env.setPendingInteractions({});
  env.setSessions({ phase: 'ready', byId: {} });
  env.win._flushRaf();
  assert.equal(listArea.querySelector('[data-dsh-wp-activity]'), null, 'all row indicators removed when idle');
  assert.equal(barActivity.hidden, true, 'bar activity hidden when idle');

  env.dispose();
});
