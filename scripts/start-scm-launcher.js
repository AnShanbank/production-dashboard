const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const projectDir = path.resolve(__dirname, '..');
const port = 5500;
const appUrl = `http://localhost:${port}/production-assistant.html`;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPortOpen(targetPort) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;

    function finish(result) {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(result);
    }

    socket.setTimeout(800);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(targetPort, '127.0.0.1');
  });
}

function getChromePath() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')
  ];
  return candidates.find((filePath) => filePath && fs.existsSync(filePath)) || null;
}

function openUrl(url) {
  const chromePath = getChromePath();
  if (chromePath) {
    const child = spawn(chromePath, [url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
    return;
  }

  const child = spawn('powershell.exe', [
    '-NoProfile',
    '-Command',
    `Start-Process "${url}"`
  ], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false
  });
  child.unref();
}

function startServerProcess() {
  // Reuse the current Node executable to avoid PATH/PowerShell differences
  // between an Explorer double-click launch and an interactive terminal.
  const child = spawn(process.execPath, ['server.js'], {
    cwd: projectDir,
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });

  child.unref();
}

async function main() {
  if (await isPortOpen(port)) {
    openUrl(appUrl);
    return;
  }

  startServerProcess();

  for (let i = 0; i < 20; i += 1) {
    await delay(1000);
    if (await isPortOpen(port)) {
      openUrl(appUrl);
      return;
    }
  }

  console.error('5500 port did not start successfully. Please check the new server window.');
  process.exit(1);
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
