// Fake plugin for test/plugins_loader.test.js: uses most of the plugin API.
export default function register(api) {
  const seen = [];
  api.route('get', '/hello', (req, res) => res.json({ hello: api.name, seen }));
  api.beforeEntry((ctx) => (ctx.asset === 'blocked' ? { allow: false, reasons: ['hello says no'] } : { scale: 0.5, notes: ['hello halves it'] }), { order: 50 });
  api.on('trade', (t) => seen.push(t.symbol));
  api.setting('hello', { defaults: { greeting: 'hi' }, validate: (patch, cur) => ({ ...cur, ...patch }) });
  api.tab({ id: 'hello', label: 'Hello' });
  api.notifier('hello', { notify() {}, status: () => ({ on: true }) });
  api.connection(() => [{ id: 'hello', label: 'Hello server', ok: true }]);
  api.command('hello', { description: 'say hello', run: () => 'hello' });
}
