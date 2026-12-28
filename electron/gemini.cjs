const listModels = /^models(?:\/gemini-[\w.-]+|\?(?:pageSize=(?:[1-9]\d{0,2}|1000)(?:&pageToken=[\w%.=~-]+)?|pageToken=[\w%.=~-]+))?$/;
const generate = /^(?:interactions|models\/gemini-[\w.-]+:(?:generateContent|streamGenerateContent\?alt=sse))$/;

// Bind each credential to its own fixed host, method and endpoint.
function destination(provider, path, post, key) {
  if (provider === "gemini" && (post ? generate : listModels).test(path)) {
    return {
      url: "https://generativelanguage.googleapis.com/v1beta/" + path,
      headers: { "x-goog-api-key": key, Accept: path.endsWith("?alt=sse") ? "text/event-stream" : "application/json" }
    };
  }
  if (provider === "openai" && post && path === "chat/completions") {
    return {
      url: "https://api.openai.com/v1/chat/completions",
      headers: { Authorization: "Bearer " + key }
    };
  }
  if (provider === "grok" && post && (path === "responses" || path === "tts")) {
    return { url:"https://api.grok.com/v1/" + path, audio:path === "tts",
      headers:{ Authorization:"Bearer " + key, Accept:path === "tts" ? "audio/mpeg" : "text/event-stream" } };
  }
  if (provider === "fish" && post && path === "tts") {
    return { url:"https://api.fish.audio/v1/tts", audio:true,
      headers:{ Authorization:"Bearer " + key, model:"s3-pro", Accept:"audio/mpeg" } };
  }
  if (provider === "elevenlabs" && post && /^text-to-speech\/[A-Za-z0-9_-]{8,100}\/stream\?output_format=mp3_44100_128$/.test(path)) {
    return { url:"https://api.elevenlabs.io/v1/" + path, audio:true,
      headers:{ "xi-api-key":key, Accept:"audio/mpeg" } };
  }
  if (provider === "anthropic" && post && path === "messages") {
    return {
      url: "https://api.anthropic.com/v1/messages",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }
    };
  }
  return null;
}

function safeError(text, key) {
  // Some providers echo part of an invalid key in the message. Only pass back codes.
  try {
    const { error } = JSON.parse(text);
    const code = value => typeof value === "string" && /^[a-z0-9_.-]{1,100}$/i.test(value) && value !== key
      ? value : undefined;
    return JSON.stringify({ error: {
      type: code(error.type), code: Number.isInteger(error.code) ? error.code : code(error.code),
      status: code(error.status),
      details: Array.isArray(error.details) ? error.details.map(d => ({ reason: code(d?.reason) })) : []
    } });
  } catch { return "{}"; }
}

function networkError(error) {
  const reason = [error?.code, error?.message, error?.cause?.code].join(" ");
  if (/ERR_(?:CERT|SSL|TLS)|CERTIFICATE/i.test(reason)) return "tls";
  if (/TIMEOUT|TIMED_?OUT/i.test(reason)) return "timeout";
  return "network";
}

function installGeminiTransport(ipcMain, trustedFrame) {
  const active = new Map();
  function cancel(id) {
    const controller = active.get(id);
    active.delete(id);
    controller?.abort();
  }
  ipcMain.on("xc:gemini:cancel", (event, id) => {
    if (trustedFrame(event)) cancel(id);
  });

  ipcMain.on("xc:gemini:start", (event, id, path, key, bodyJson) =>
    request(event, id, "gemini", path, key, bodyJson));
  ipcMain.on("xc:ai:start", request);

  async function request(event, id, provider, path, key, bodyJson) {
    if (!trustedFrame(event)) return;
    if (!Number.isSafeInteger(id) && !(typeof id === "string" && id.length && id.length <= 128)) return;
    cancel(id);
    const controller = new AbortController();
    active.set(id, controller);
    function send(type, fields) {
      // An interrupted request must never send late chunks to a new conversation.
      if (active.get(id) !== controller) return;
      if (!trustedFrame(event)) return cancel(id);
      try { event.reply("xc:gemini:event", { id, type, ...fields }); }
      catch { cancel(id); } // The renderer closed during a reply.
    }
    const timer = setTimeout(() => {
      if (active.get(id) !== controller) return;
      send("error", { error: "timeout" });
      cancel(id);
    }, 65000);

    try {
      if (active.size > 7) return send("error", { error: "busy" });
      const post = bodyJson !== "";
      if (typeof key !== "string" || !/^[a-z0-9_.-]{16,512}$/i.test(key) ||
          typeof path !== "string" || path.length > 2048 ||
          typeof bodyJson !== "string" || Buffer.byteLength(bodyJson) > 12 * 1024 * 1024) {
        return send("error", { error: "invalid_request" });
      }
      const target = destination(provider, path, post, key);
      if (!target) return send("error", { error: "invalid_request" });
      // Use Chromium's system proxy and certificate settings without the page's CORS restrictions.
      const response = await event.sender.session.fetch(target.url, {
        method: post ? "POST" : "GET",
        headers: {
          ...target.headers,
          ...(post && { "Content-Type": "application/json" })
        },
        body: post ? bodyJson : undefined,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        bypassCustomProtocolHandlers: true,
        signal: controller.signal
      });
      send("headers", { status: response.status });
      if (response.body) {
        const decoder = new TextDecoder();
        let remaining = response.ok ? 24 * 1024 * 1024 : 64 * 1024;
        let errorBody = "";
        for await (const chunk of response.body) {
          if (controller.signal.aborted) return;
          remaining -= chunk.byteLength;
          if (remaining < 0) {
            if (response.ok) return send("error", { error: "network" });
            break;
          }
          if (response.ok && target.audio) {
            send("audio", { text: Buffer.from(chunk).toString("base64") });
            continue;
          }
          const text = decoder.decode(chunk, { stream: true });
          if (!response.ok) errorBody += text;
          else if (text) send("data", { text });
        }
        const tail = response.ok ? decoder.decode() : safeError(errorBody + decoder.decode(), key);
        if (tail) send("data", { text: tail });
      }
      send("end");
    } catch (error) {
      send("error", { error: networkError(error) });
    } finally {
      clearTimeout(timer);
      if (active.get(id) === controller) active.delete(id);
    }
  }

  return function cancelGeminiRequests() {
    for (const id of active.keys()) cancel(id);
  };
}

module.exports = { installGeminiTransport };
