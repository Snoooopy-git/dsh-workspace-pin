import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import module from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

/**
 * Locate the DSH installation's Schemastery build without depending on this
 * machine's layout. The Host half imports it at module scope, so the whole file
 * is skipped when it cannot be found (for example on a clean CI runner).
 * @returns {string | undefined} file URL of the Schemastery entry, if any.
 */
function locateSchemastery() {
  const candidates = [
    process.env.DSH_SCHEMASTERY,
    process.env.DSH_INSTALL_DIR
      && path.join(process.env.DSH_INSTALL_DIR, '..', 'schemastery', 'lib', 'index.mjs'),
    process.env.DSH_PROFILE_DIR
      && path.join(process.env.DSH_PROFILE_DIR, 'node_modules', '@deepseek-ai', 'schemastery', 'lib', 'index.mjs'),
    process.env.DSH_HOME
      && path.join(process.env.DSH_HOME, 'profiles', 'desktop', 'node_modules', '@deepseek-ai', 'schemastery', 'lib', 'index.mjs'),
    process.env.DSH_HOME
      && path.join(process.env.DSH_HOME, 'profiles', 'node_modules', '@deepseek-ai', 'schemastery', 'lib', 'index.mjs'),
    path.join(ROOT, 'node_modules', '@deepseek-ai', 'schemastery', 'lib', 'index.mjs'),
  ].filter((candidate) => typeof candidate === 'string' && candidate !== '');
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return pathToFileURL(candidate).href;
    } catch {
      // An unreadable candidate simply does not qualify.
    }
  }
  return undefined;
}

const schemasteryUrl = locateSchemastery();

if (schemasteryUrl === undefined) {
  test('Host tests skipped: @deepseek-ai/schemastery is not resolvable here', { skip: true }, () => {});
} else {
  // Provide lightweight module resolution for DSH installation-scoped packages
  // when running unit tests outside the Electron/AppBoot runtime.
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@deepseek-ai/schemastery') {
        return { url: schemasteryUrl, shortCircuit: true };
      }
      if (specifier === '@deepseek-ai/dsh-tools') {
        return { url: 'dsh-mock:tools', shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'dsh-mock:tools') {
        return {
          format: 'module',
          source: 'export function defineTool(def) { return def; }',
          shortCircuit: true,
        };
      }
      return nextLoad(url, context);
    },
  });

  const hostMod = await import(pathToFileURL(path.join(ROOT, 'index.js')).href);


test('Host Config declares volatile pinnedWorkspaceIds, groupExpanded, and unpinnedSort fields', () => {
  const schema = hostMod.Config;
  assert.ok(schema && typeof schema.toJSON === 'function', 'Config must be a Schemastery schema');
  assert.equal(schema.type, 'object');
  assert.equal(schema.dict.pinnedWorkspaceIds.meta.volatile, true);
  assert.equal(schema.dict.groupExpanded.meta.volatile, true);
  assert.equal(schema.dict.unpinnedSort.meta.volatile, true);
  const defaults = schema({});
  assert.equal(typeof defaults.pinnedWorkspaceIds.get, 'function');
  assert.equal(typeof defaults.groupExpanded.get, 'function');
  assert.equal(typeof defaults.unpinnedSort.get, 'function');
  assert.deepEqual(defaults.pinnedWorkspaceIds.get(), []);
  assert.equal(defaults.groupExpanded.get(), true);
  assert.equal(defaults.unpinnedSort.get(), 'recent');
});

test('Host apply registers settings presentation policy and workspace_pin agent tool', async () => {
  let storedConfig = { pinnedWorkspaceIds: [], groupExpanded: true, unpinnedSort: 'recent' };
  let workspaces = [
    { id: 'w1', title: 'Alpha', path: 'D:\\Projects\\Alpha' },
    { id: 'w2', title: 'Beta', path: 'D:\\Projects\\Beta' },
    { id: 'w3', title: 'Gamma', path: 'D:\\Projects\\Gamma' },
  ];
  let failInsert = false;
  const configuredPolicies = [];
  const registeredTools = [];

  const configEditor = {
    async edit(_entry, change) {
      storedConfig = change({ ...storedConfig });
    },
  };
  const workspaceRegistry = {
    list: () => workspaces,
    async insertBefore(id, beforeId) {
      if (failInsert) throw new Error('registry refused');
      const idx = workspaces.findIndex((w) => w.id === id);
      if (idx === -1) throw new Error('missing');
      const [item] = workspaces.splice(idx, 1);
      if (beforeId === undefined) workspaces.push(item);
      else workspaces.splice(workspaces.findIndex((w) => w.id === beforeId), 0, item);
      return workspaces.map((w) => w.id);
    },
  };
  const settings = {
    configure(policy, owner) {
      configuredPolicies.push({ policy, owner });
      return () => {};
    },
  };
  const tools = {
    register(def) {
      registeredTools.push(def);
      return () => {};
    },
  };

  const services = { configEditor, workspaceRegistry, settings, tools };
  const ctx = {
    fiber: { entry: { id: 'include:workspace-pin', options: { id: 'workspace-pin' } } },
    get: (name) => services[name],
    effect(fn) { fn(); },
    inject(deps, cb) {
      const sub = {
        ...ctx,
        settings,
        tools,
      };
      if (deps.every((d) => services[d] !== undefined)) cb(sub);
    },
  };

  const volatileConfig = {
    pinnedWorkspaceIds: { get: () => storedConfig.pinnedWorkspaceIds },
    groupExpanded: { get: () => storedConfig.groupExpanded },
    unpinnedSort: { get: () => storedConfig.unpinnedSort },
  };

  hostMod.apply(ctx, volatileConfig);

  assert.equal(configuredPolicies.length, 1);
  assert.deepEqual(configuredPolicies[0].policy, { auto: false });
  assert.equal(registeredTools.length, 1);
  const tool = registeredTools[0];
  assert.equal(tool.name, 'workspace_pin');

  // 1. list empty
  const list0 = await tool.execute({ action: 'list' });
  assert.deepEqual(list0.pinned, []);
  assert.equal(list0.groupExpanded, true);
  assert.equal(list0.unpinnedSort, 'recent');

  // 2. pin by Windows case-insensitive path
  const pinRes = await tool.execute({ action: 'pin', path: 'd:/projects/gamma/' });
  assert.equal(pinRes.changed, true);
  assert.equal(pinRes.unpinnedSort, 'recent');
  assert.deepEqual(storedConfig.pinnedWorkspaceIds, ['w3']);
  assert.deepEqual(workspaces.map((w) => w.id), ['w3', 'w1', 'w2']);

  // 3. pin failure rolls back storedConfig
  failInsert = true;
  await assert.rejects(() => tool.execute({ action: 'pin', workspaceId: 'w2' }), /registry refused/);
  assert.deepEqual(storedConfig.pinnedWorkspaceIds, ['w3'], 'stored pins rolled back on reorder failure');
  failInsert = false;

  // 4. unpin removes from storedConfig
  const unpinRes = await tool.execute({ action: 'unpin', workspaceId: 'w3' });
  assert.equal(unpinRes.changed, true);
  assert.deepEqual(storedConfig.pinnedWorkspaceIds, []);

  // 5. set_sort switches and persists unpinnedSort
  const sortRes1 = await tool.execute({ action: 'set_sort', unpinnedSort: 'manual' });
  assert.equal(sortRes1.changed, true);
  assert.equal(sortRes1.unpinnedSort, 'manual');
  assert.equal(storedConfig.unpinnedSort, 'manual');
  const sortRes2 = await tool.execute({ action: 'set_sort', unpinnedSort: 'manual' });
  assert.equal(sortRes2.changed, false);
  await assert.rejects(() => tool.execute({ action: 'set_sort', unpinnedSort: 'invalid' }), /unpinnedSort/);

  // 6. missing workspace throws clear error
  await assert.rejects(() => tool.execute({ action: 'pin', workspaceId: 'does-not-exist' }), /Workspace not found/);
});
}
