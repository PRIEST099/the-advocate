// Bundle the app with the Forge CLI's own bundler config (webpack + ts-loader, exactly as `forge deploy` does),
// then load the Node bundle and check every handler the manifest names is exported as a function.
// This is the offline proof for the "type": "module" blocker (SHARED.md section 14) and for D-013/F-022 (JSON
// import attributes in a Forge build). Not part of `npm test`: it needs the project-pinned CLI in ../../node_modules.
// Usage: npm run bundle:check [-- <outDir>]
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const APP = resolve(import.meta.dirname, '..');
const CLI = resolve(APP, '../../node_modules/@forge/cli');
const BUNDLER = join(CLI, 'node_modules/@forge/bundler/out');
if (!existsSync(BUNDLER)) {
  console.error(`Forge CLI bundler not found at ${BUNDLER}`);
  process.exit(2);
}
const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8'));
if (pkg.type === 'module') {
  console.error('package.json has "type": "module": every deployed Forge function would fail to load (SHARED.md section 14).');
  process.exit(1);
}

process.chdir(APP);
const { getCommonWebpackConfig } = await import(pathToFileURL(join(BUNDLER, 'config/common.js')).href);
const { getNativeUiBuildConfig } = await import(pathToFileURL(join(BUNDLER, 'config/nativeui.js')).href);
const requireFromCli = createRequire(join(BUNDLER, 'index.js'));
const webpack = requireFromCli('webpack');

const out = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), 'advocate-bundle-'));

function compile(config) {
  return new Promise((ok, fail) => {
    webpack(config).run((err, stats) => {
      if (err) return fail(err);
      const info = stats.toJson({ all: false, errors: true, warnings: true });
      if (stats.hasErrors()) return fail(new Error(info.errors.map((e) => e.message).join('\n\n')));
      for (const w of info.warnings ?? []) console.warn(`warning: ${w.message.split('\n')[0]}`);
      ok(stats);
    });
  });
}

// Node runtime bundle, configured as NodeBundler.getConfigs does.
const node = getCommonWebpackConfig({ entryPoints: [{ name: 'index', path: 'src/index.ts' }], appDirectory: APP });
node.target = 'node18';
node.output.filename = '[name].cjs';
node.output.path = join(out, 'node');
node.module.rules.push({ test: /\.m?js$/, resolve: { fullySpecified: false } });
await compile(node);
console.log(`node bundle: ${join(out, 'node', 'index.cjs')}`);

// UI Kit resource bundle, as NativeUIBundler does.
const ui = getNativeUiBuildConfig([{ name: 'admin', path: 'src/frontend/admin.jsx' }], undefined, false);
ui.output = { ...ui.output, path: join(out, 'admin') };
await compile(ui);
console.log(`admin bundle: ${join(out, 'admin')}`);

// Load the bundle the way the runtime does (CommonJS require) and check the handlers.
const requireBundle = createRequire(join(out, 'node', 'index.cjs'));
const mod = requireBundle(join(out, 'node', 'index.cjs'));
const handlers = ['resolver', 'worker', 'onLifecycle', 'hourly'];
const missing = handlers.filter((h) => typeof mod[h] !== 'function');
if (missing.length) {
  console.error(`handlers not exported as functions: ${missing.join(', ')}`);
  process.exit(1);
}
console.log(`loaded with require(): ${handlers.map((h) => `index.${h}`).join(', ')} are functions`);
