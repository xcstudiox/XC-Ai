const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("xcDesktop", {
  voiceStatus: state=>ipcRenderer.send("xc:voice-status",state),
  vision: (action,data)=>ipcRenderer.invoke('xc:vision',action,data),
  stopVision: callback=>ipcRenderer.on('xc:vision-stop',callback),
  signInLaunch: enabled => ipcRenderer.invoke("xc:sign-in",enabled),
  deviceAction: (action, value) => ipcRenderer.invoke("xc:device", action, value),
  cancelDeviceAction: () => ipcRenderer.send("xc:cancel-device"),
  readGeminiKey: () => ipcRenderer.invoke("xc:key:read"),
  saveGeminiKey: value => ipcRenderer.invoke("xc:key:save", value),
  readApiKey: provider => ipcRenderer.invoke("xc:key:read", provider),
  saveApiKey: (provider, key) => ipcRenderer.invoke("xc:key:save", key, provider),
  geminiRequest: (id, path, key, bodyJson = "") => ipcRenderer.send("xc:gemini:start", id, path, key, bodyJson),
  aiRequest: (id, provider, path, key, bodyJson = "") =>
    ipcRenderer.send("xc:ai:start", id, provider, path, key, bodyJson),
  cancelGeminiRequest: id => ipcRenderer.send("xc:gemini:cancel", id),
  onGeminiEvent: callback => {
    const listener = (_, detail) => callback(detail);
    ipcRenderer.on("xc:gemini:event", listener);
    return () => ipcRenderer.removeListener("xc:gemini:event", listener);
  },
  readState: key => ipcRenderer.sendSync("xc:state:read", key),
  writeState: (key, value) => ipcRenderer.send("xc:state:save", key, value),
  trayLaunch: process.argv.includes("--xc-tray-launch"),
  onTray: callback => ipcRenderer.on("xc:tray", (_, state) => callback(state)),
  onShutdown: callback => ipcRenderer.once("xc:shutdown", () => callback()),
  exit: () => ipcRenderer.send("xc:exit"),
  toggleFullscreen: () => ipcRenderer.send("xc:toggle-fullscreen"),
  prepareTranscription: () => ipcRenderer.send("xc:prepare-transcription"),
  transcribeWav: base64 => ipcRenderer.invoke("xc:transcribe", base64),
  cancelTranscription: () => ipcRenderer.send("xc:cancel-transcription"),
  prepareSpeech: () => ipcRenderer.send("xc:prepare-speech"),
  speak: (text, rate, volume) => ipcRenderer.invoke("xc:speak", text, rate, volume),
  stopSpeaking: () => ipcRenderer.send("xc:stop-speech")
});
