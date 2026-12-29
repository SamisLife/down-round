// Runs the game server and the Vite dev server together.
import { spawn } from 'node:child_process';
const kids = [
  spawn('node', ['--watch', 'server/index.ts'], { stdio: 'inherit', env: { ...process.env, PORT: '8787' } }),
  spawn('npx', ['vite'], { stdio: 'inherit' }),
];
for (const s of ['SIGINT', 'SIGTERM'])
  process.on(s, () => {
    kids.forEach((k) => k.kill());
    process.exit();
  });
