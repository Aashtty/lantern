const { app, BrowserWindow, dialog } = require('electron');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { once } = require('node:events');

let server;
let window;

async function start() {
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });

  // A free port lets the desktop app coexist with a source checkout on 4173.
  process.env.PORT = '0';
  const serverFile = app.isPackaged
    ? join(process.resourcesPath, 'lantern', 'lantern.mjs')
    : join(__dirname, '..', 'release', 'lantern.mjs');
  ({ server } = await import(pathToFileURL(serverFile).href));
  if (!server.listening) await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  window = new BrowserWindow({
    width: 1260, height: 860, minWidth: 850, minHeight: 640,
    backgroundColor: '#071019',
    title: 'Lantern Share',
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(origin + '/')) event.preventDefault(); });
  await window.loadURL(origin);
}

app.whenReady().then(start).catch(error => {
  dialog.showErrorBox('Lantern could not start', `${error.message}\n\nTry closing other Lantern windows and reopening the app.`);
  app.quit();
});
app.on('window-all-closed', () => { server?.close(); app.quit(); });
