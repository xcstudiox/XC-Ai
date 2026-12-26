const { app, BrowserWindow, ipcMain, session, safeStorage, shell } = require("electron");
const { createDevice } = require("./device.cjs");
const fs = require("node:fs");
const { parseEnv } = require("node:util");
const path = require("node:path");
const { prepareSpeech, speak, stopWindowsSpeech } = require("./speech.cjs");
const { createAppServer } = require("../server.js");
const { installGeminiTransport } = require("./gemini.cjs");
const { transcribeWav, prepareTranscription, cancelTranscription } = require("./transcribe.cjs");

let appServer;
let mainWindow;
let speechProcess;
let appOrigin;
app.setName("XC");
let deviceTurn;
ipcMain.on("xc:cancel-device", event => {
  if (trustedFrame(event)) deviceTurn = null;
});
ipcMain.handle("xc:device", async (event, action, value) => {
  if (process.platform !== "win32" || !trustedFrame(event)) return "blocked";
  const id = deviceTurn = Symbol();
  const active = () => deviceTurn === id && trustedFrame(event) && mainWindow.isFocused();
  const execute = createDevice({shell, active, documents:app.getPath("documents"), getPath:key=>app.getPath(key)});
  const result = await execute(action,value);
  if (id === deviceTurn) {
    deviceTurn = null;
    if (result === "opened" && trustedFrame(event)) mainWindow.minimize();
  }
  return result;
});

function trustedFrame(event) {
  try {
    return !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents &&
      event.senderFrame === mainWindow.webContents.mainFrame &&
      new URL(event.senderFrame.url).origin === appOrigin;
  } catch { return false; }
}
const cancelRequests = installGeminiTransport(ipcMain, trustedFrame);
function dataPath(file) { return path.join(app.getPath("userData"), file); }
const providerKeys = new Map([
  ["gemini", ["GEMINI_API_KEY"]],
  ["openai", ["OPENAI_API_KEY"]],
  ["anthropic", ["ANTHROPIC_API_KEY", "CLAUDE_API_KEY"]]
]);
ipcMain.handle("xc:key:read", async (event, provider = "gemini") => {
  if (!trustedFrame(event) || !providerKeys.has(provider)) return "";
  const file = dataPath(provider + ".enc");
  try {
    if (fs.existsSync(file)) return (await safeStorage.decryptStringAsync(fs.readFileSync(file))).result;
    const lookup = env => providerKeys.get(provider).map(name => env[name]).find(Boolean);
    const envFile = app.isPackaged ? dataPath(".env") : path.join(__dirname, "..", ".env");
    return lookup(process.env) ||
      (fs.existsSync(envFile) && lookup(parseEnv(fs.readFileSync(envFile, "utf8")))) || "";
  } catch { return ""; }
});
ipcMain.handle("xc:key:save", async (event, key, provider = "gemini") => {
  if (!trustedFrame(event) || !providerKeys.has(provider) || typeof key !== "string" ||
      (key && !/^[a-z0-9_.-]{16,512}$/i.test(key))) return false;
  const file = dataPath(provider + ".enc");
  try {
    if (!key) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      return true;
    }
    if (!await safeStorage.isAsyncEncryptionAvailable()) return false;
    fs.writeFileSync(file + ".tmp", await safeStorage.encryptStringAsync(key));
    fs.renameSync(file + ".tmp", file);
    return true;
  } catch { return false; }
});
// The embedded server has a new port every launch, so use stable profile files.
const stateFiles = new Map([
  ["xec.preferences.v1", "preferences.json"],
  ["xec.conversation.v1", "chat.json"],
  ["xc.recordings.v1", "recordings.json"]
]);
ipcMain.on("xc:state:read", (event, key) => {
  let value = null;
  if (trustedFrame(event) && stateFiles.has(key)) {
    const file = dataPath(stateFiles.get(key));
    try { value = fs.readFileSync(file, "utf8"); } catch { /* First launch. */ }
  }
  event.returnValue = value;
});
ipcMain.on("xc:state:save", (event, key, data) => {
  if (!trustedFrame(event) || !stateFiles.has(key) || typeof data !== "string" || data.length > 2000000) return;
  try { fs.writeFileSync(dataPath(stateFiles.get(key)), data, "utf8"); } catch { /* In-memory state still works. */ }
});

function installMicrophonePermissions(origin) {
  const trusted = (contents, url) => {
    try {
      return contents === mainWindow?.webContents && new URL(url).origin === origin;
    } catch {
      return false;
    }
  };
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const audioOnly = details.mediaTypes?.length === 1 && details.mediaTypes[0] === "audio";
    callback(permission === "media" && audioOnly && trusted(contents, details.requestingUrl));
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
    return permission === "media" && details.mediaType === "audio" && trusted(contents, requestingOrigin);
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    appServer = createAppServer();
    appServer.once("error", reject);
    appServer.listen(0, "127.0.0.1", () => {
      appServer.removeListener("error", reject);
      resolve(appServer.address().port);
    });
  });
}

async function createWindow() {
  const port = await startServer();
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 960,
    minWidth: 380,
    minHeight: 650,
    show: false,
    title: "XC",
    icon: path.join(__dirname, "../www/assets/xc.ico"),
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    fullscreen: true,
    webPreferences: {
      preload: `${__dirname}/preload.cjs`,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: "no-user-gesture-required"
    }
  });
  mainWindow.once("ready-to-show", () => {
    // Keep fullscreen native so Escape is available to dismiss renderer panels.
    if (!mainWindow.isFullScreen()) mainWindow.setFullScreen(true);
    mainWindow.show();
  });
  let closing = false;
  mainWindow.on("close", event => {
    if (closing || mainWindow.webContents.isCrashed()) return;
    event.preventDefault();
    closing = true;
    mainWindow.webContents.send("xc:shutdown");
    setTimeout(() => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close(); }, 980);
  });
  mainWindow.on("closed", () => { stopSession(); mainWindow = null; });
  mainWindow.webContents.on("render-process-gone", stopSession);
  mainWindow.webContents.on("did-navigate", stopSession);
  const origin = `http://127.0.0.1:${port}`;
  appOrigin = origin;
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", event => event.preventDefault());
  installMicrophonePermissions(origin);
  await mainWindow.loadURL(origin);
}

ipcMain.on("xc:exit", event => { if (trustedFrame(event)) mainWindow.close(); });
ipcMain.on("xc:prepare-transcription", event => { if (trustedFrame(event)) prepareTranscription(); });
ipcMain.handle("xc:transcribe", (event, data) => trustedFrame(event) ? transcribeWav(data) : "");
ipcMain.on("xc:cancel-transcription", event => { if (trustedFrame(event)) cancelTranscription(); });
ipcMain.on("xc:prepare-speech", event => { if (trustedFrame(event)) prepareSpeech(); });
ipcMain.on("xc:stop-speech", event => { if (trustedFrame(event)) stopWindowsSpeech(); });
ipcMain.handle("xc:speak", (event, text, rate, volume) => trustedFrame(event) && speak(text, rate, volume));
ipcMain.on("xc:toggle-fullscreen", event => {
  if (trustedFrame(event)) mainWindow.setFullScreen(!mainWindow.isFullScreen());
});

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());
function stopSession() {
  deviceTurn = null;
  cancelRequests();
  cancelTranscription(true);
  stopWindowsSpeech(true);
}
app.on("before-quit", () => {
  stopSession();
  if (appServer) appServer.close();
});
