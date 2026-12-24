import { spawn } from 'node:child_process';

const children = [
  spawn('npm', ['--workspace=@sky/server', 'run', 'dev'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  }),
  spawn('npm', ['--workspace=@sky/client', 'run', 'dev'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  }),
];

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

for (const child of children) {
  child.on('exit', (code) => {
    if (!shuttingDown && code !== null && code !== 0) {
      shutdown('SIGTERM');
      process.exitCode = code;
    }
  });
}
