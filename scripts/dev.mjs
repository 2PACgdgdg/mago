// Ambiente de desenvolvimento: Vite (interface) + esbuild em modo watch (main/preload) + Electron.
import { spawn } from 'node:child_process';
import { context } from 'esbuild';
import electronPath from 'electron';
import { createServer } from 'vite';
import { entries, nodeBuildOptions } from './build-config.mjs';

const server = await createServer({ configFile: 'vite.config.mts' });
await server.listen();
const devUrl = server.resolvedUrls?.local[0] ?? 'http://localhost:5173/';

let electron = null;
let restarting = false;

function launch() {
  electron = spawn(electronPath, ['.'], {
    stdio: 'inherit',
    env: { ...process.env, MAGO_DEV_URL: devUrl }
  });
  electron.on('exit', () => {
    if (!restarting) shutdown();
  });
}

function restart() {
  if (!electron) return launch();
  restarting = true;
  electron.once('exit', () => {
    restarting = false;
    launch();
  });
  electron.kill();
}

let firstBuild = true;
const restartOnRebuild = {
  name: 'restart-electron',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) return;
      if (firstBuild) firstBuild = false;
      else restart();
    });
  }
};

const contexts = await Promise.all(
  entries.map((entry) => context({ ...nodeBuildOptions, ...entry, plugins: [restartOnRebuild] }))
);
await Promise.all(contexts.map((c) => c.watch()));

launch();

async function shutdown() {
  await Promise.all(contexts.map((c) => c.dispose()));
  await server.close();
  electron?.kill();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
