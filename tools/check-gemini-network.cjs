// Optional Electron connectivity check with deliberately invalid keys, empty requests and no user data.
const { app, session } = require("electron");
const { EventEmitter } = require("node:events");
const { installGeminiTransport } = require("../electron/gemini.cjs");
const fs = require("node:fs");
const path = require("node:path");
const dir = path.resolve(__dirname, "../release/checks");
fs.mkdirSync(dir, { recursive: true });
app.setPath("userData", fs.mkdtempSync(path.join(dir,"probe-")));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const ipc = new EventEmitter();
  const cancel = installGeminiTransport(ipc, () => true);
  const dummy = "invalid-test-key-for-xc-probe";
  function probe(provider, route, body) {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(provider+" timed out"), 20000);
      let code = 0, text = "";
      const event = {
        sender: { session: session.defaultSession },
        reply(channel, data) {
          if (data.type === "headers") code = data.status;
          if (data.type === "data") text += data.text;
          if (data.type === "error") { clearTimeout(timer); resolve(provider+" transport error "+data.error); }
          if (data.type === "end") {
            clearTimeout(timer);
            let reason;
            try {
              const {error} = JSON.parse(text);
              reason = error.details?.find(item => item.reason)?.reason || error.status || error.code || error.type;
            } catch {}
            const ok = [400,401,403].includes(code) && /^[a-z_]+$/i.test(reason || "") && !text.includes(dummy);
            resolve(provider + " HTTP " + code + " " + (ok ? reason + " reached" : "unexpected response"));
          }
        }
      };
      ipc.emit("xc:ai:start", event, provider, provider, route, dummy, body);
    });
  }
  const results = await Promise.all([
    probe("gemini","models?pageSize=1000",""),
    probe("openai","chat/completions","{}"),
    probe("anthropic","messages","{}")
  ]);
  cancel();
  fs.writeFileSync(path.join(dir, "gemini-probe.log"), results.join("\n")+"\n");
  app.exit(results.every(l=>l.endsWith(" reached")) ? 0 : 1);
});
