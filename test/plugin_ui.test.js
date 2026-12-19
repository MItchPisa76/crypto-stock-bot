// Plugin dashboard parts since 2.4.0: api.tab / api.panel / api.chart on the server, GET /api/plugins lists
// them with their kind, and client/src/pluginParts.js joins that list with the code the plugins ship.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePluginApi } from '../src/core/pluginApi.js';
import { PluginRegistry } from '../src/core/plugins/registry.js';
import { pluginsView } from '../src/core/plugins/boot.js';
import { pluginTabs, pluginCharts, pluginPanels, pluginNameOf, boardOf } from '../client/src/pluginParts.js';
import registerOrbit from '../src/plugins/view-orbit/index.js';
import registerLine from '../src/plugins/chart-line/index.js';

function load(name, register) {
  const registry = new PluginRegistry();
  registry.plugins.push({ name, version: '1.0.0', description: '', adds: [] });
  const api = makePluginApi({ plugin: { name }, registry, bus: null, logger: console, config: {}, registerVenue() {}, addStrategy() {} });
  register(api);
  return registry;
}

test('api.tab, api.panel and api.chart are listed by GET /api/plugins with their kind', () => {
  const registry = load('demo-ui', (api) => {
    api.tab({ id: 'one', label: 'One' });
    api.panel({ id: 'open-position', label: 'Preview', order: 5 });
    api.chart({ id: 'bars', label: 'Bars', order: 2 });
  });
  const [p] = pluginsView({ registry, off: [] }).plugins;
  assert.deepEqual(p.tabs, [
    { id: 'one', label: 'One', order: 100, kind: 'tab' },
    { id: 'open-position', label: 'Preview', order: 5, kind: 'panel' },
    { id: 'bars', label: 'Bars', order: 2, kind: 'chart' },
  ]);
  assert.deepEqual(p.adds, ['tab one', 'panel open-position', 'chart bars']);
});

test('view-orbit says it brings the Portfolio orbit, the Open a position preview and the one-asset orbit chart; chart-line the line chart', () => {
  const orbit = pluginsView({ registry: load('view-orbit', registerOrbit), off: [] }).plugins[0].tabs;
  assert.deepEqual(orbit.map(t => [t.kind, t.id]), [['panel', 'portfolio-chart'], ['panel', 'open-position'], ['chart', 'orbit']]);
  assert.equal(orbit.find(t => t.kind === 'chart').order, 3, 'after the line and candles charts');
  const line = pluginsView({ registry: load('chart-line', registerLine), off: [] }).plugins[0].tabs;
  assert.deepEqual(line.map(t => [t.kind, t.id, t.order]), [['chart', 'line', 1]]);
});

const A = () => null;
const B = () => null;
const L = () => null;
const view = {
  plugins: [
    { name: 'p-two', tabs: [{ id: 'bars', label: 'Bars', order: 5, kind: 'chart' }, { id: 'stats', label: 'Stats', kind: 'tab' }] },
    { name: 'p-one', tabs: [{ id: 'line', label: 'Line', order: 1, kind: 'chart' }, { id: 'open-position', label: 'Preview', kind: 'panel' }, { id: 'ghost', label: 'No code', kind: 'tab' }] },
    { name: 'p-none', tabs: [{ id: 'x', label: 'X', kind: 'tab' }] },
  ],
};
const ui = {
  'p-one': { charts: { line: { Component: A, Legend: L } }, panels: { 'open-position': B } },
  'p-two': { charts: { bars: { Component: B } }, tabs: { stats: A } },
};

test('pluginParts: each kind joined with its code, sorted by order; listed parts without code are left out', () => {
  assert.deepEqual(pluginCharts(view, ui), [
    { id: 'line', label: 'Line', order: 1, Component: A, Legend: L },
    { id: 'bars', label: 'Bars', order: 5, Component: B, Legend: null },
  ]);
  assert.deepEqual(pluginTabs(view, ui), [{ id: 'stats', label: 'Stats', order: 100, Component: A }]);
  assert.deepEqual(pluginPanels(view, ui), [{ id: 'open-position', label: 'Preview', order: 100, Component: B }]);
});

test('pluginParts: nothing loaded yet or a plugin switched off = no parts, no error', () => {
  assert.deepEqual(pluginTabs(null, ui), []);
  assert.deepEqual(pluginCharts({ plugins: [] }, ui), []);
  assert.deepEqual(pluginPanels(view, {}), []);
});

test('pluginNameOf: the plugin folder of a found ui file', () => {
  assert.equal(pluginNameOf('../../src/plugins/view-orbit/ui/index.jsx'), 'view-orbit');
  assert.equal(pluginNameOf('/src/plugins/chart-line/ui/index.jsx'), 'chart-line');
});

test('boardOf: a board-view panel is shown for view board:<label>; anything else is not a board', () => {
  const boards = [{ id: 'board-view', label: 'Stars' }, { id: 'board-view', label: 'Other' }];
  assert.equal(boardOf('board:Stars', boards), boards[0]);
  assert.equal(boardOf('board:Gone', boards), null, 'a removed plugin: back to the asset view');
  assert.equal(boardOf('portfolio', boards), null);
  assert.equal(boardOf(undefined, boards), null);
  assert.equal(boardOf('board:Stars'), null);
});

test('pluginParts: a backtest-result panel is found like any other place, so BacktestPanel can show it under the comparison', () => {
  const R = () => null;
  const results = { plugins: [{ name: 'p-tax', tabs: [{ id: 'taxes', label: 'Taxes', kind: 'tab' }, { id: 'backtest-result', label: 'After tax', kind: 'panel' }] }] };
  const code = { 'p-tax': { tabs: { taxes: A }, panels: { 'backtest-result': R } } };
  const found = pluginPanels(results, code).filter((p) => p.id === 'backtest-result');
  assert.deepEqual(found, [{ id: 'backtest-result', label: 'After tax', order: 100, Component: R }]);
  assert.deepEqual(pluginPanels(results, { 'p-tax': { tabs: { taxes: A } } }), [], 'a plugin without the panel code: nothing under the comparison');
});
