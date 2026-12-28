package com.xc.assistant;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;

/** Native transport for the XC WebView, shared by all supported AI providers. */
final class AiTransport {
    private static final int MAX_REQUEST = 12 * 1024 * 1024;
    private static final int MAX_ERROR = 64 * 1024;
    private static final int MAX_RESPONSE = 24 * 1024 * 1024;

    interface Listener {
        void send(String id, String type, int status, String text, String error);
    }

    private final Executor main;
    private final Listener listener;
    private final ConcurrentHashMap<String, Call> active = new ConcurrentHashMap<>();
    private final ThreadPoolExecutor requests = new ThreadPoolExecutor(
        3, 3, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(4));
    private final ExecutorService disconnects = Executors.newSingleThreadExecutor();

    AiTransport(Executor main, Listener listener) {
        this.main = main;
        this.listener = listener;
        requests.allowCoreThreadTimeOut(true);
    }

    synchronized void request(String id, AiProvider provider, String path, String key, String body) {
        if (requests.isShutdown() || id == null || id.isEmpty() || id.length() > 128) return;
        cancel(id);
        if (provider == null || body == null || body.length() > MAX_REQUEST
                || !provider.allows(path, !body.isEmpty()) || !AiProvider.validKey(key)) {
            main.execute(() -> listener.send(id, "error", 0, null, "invalid_request"));
            return;
        }
        Call call = new Call(id, provider, path, key, body);
        active.put(id, call);
        try {
            requests.execute(call);
        } catch (RejectedExecutionException ignored) {
            call.emit("error", 0, null, "busy");
        }
    }

    synchronized void cancel(String id) {
        if (id == null) return;
        Call call = active.remove(id);
        if (call == null) return;
        requests.remove(call);
        HttpsURLConnection connection = call.connection;
        // A blocked network read must never hold up the JavaScript bridge or the UI.
        if (connection != null) disconnects.execute(connection::disconnect);
    }

    synchronized void close() {
        for (String id : active.keySet()) cancel(id);
        requests.shutdownNow();
        disconnects.shutdown();
    }

    private final class Call implements Runnable {
        final AiProvider provider;
        final String id, path, key, body;
        volatile HttpsURLConnection connection;

        Call(String id, AiProvider provider, String path, String key, String body) {
            this.id = id;
            this.provider = provider;
            this.path = path;
            this.key = key;
            this.body = body;
        }

        boolean current() { return active.get(id) == this; }

        void emit(String type, int status, String text, String error) {
            main.execute(() -> {
                if (!current()) return;
                if (type.equals("end") || type.equals("error")) active.remove(id, this);
                listener.send(id, type, status, text, error);
            });
        }

        @Override public void run() {
            if (!current()) return;
            try {
                connection = (HttpsURLConnection) new URL(provider.root + path).openConnection();
                if (!current()) return;
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(60000);
                provider.setHeaders(connection, key, path);
                if (!body.isEmpty()) {
                    byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                    connection.setRequestMethod("POST");
                    connection.setDoOutput(true);
                    connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    connection.setFixedLengthStreamingMode(payload.length);
                    if (!current()) return;
                    try (OutputStream out = connection.getOutputStream()) {
                        out.write(payload);
                    }
                }
                if (!current()) return;
                int status = connection.getResponseCode();
                if (status < 100 || status > 599) throw new IOException();
                emit("headers", status, null, null);
                boolean success = status >= 200 && status < 300;
                InputStream stream = success ? connection.getInputStream() : connection.getErrorStream();
                if (stream != null) read(stream, success);
                emit("end", 0, null, null);
            } catch (SocketTimeoutException ignored) {
                emit("error", 0, null, "timeout");
            } catch (SSLException ignored) {
                emit("error", 0, null, "tls");
            } catch (IOException | RuntimeException ignored) {
                emit("error", 0, null, "network");
            } finally {
                if (connection != null) connection.disconnect();
                connection = null;
            }
        }

        private void read(InputStream stream, boolean success) throws IOException {
            if (success && provider.audio(path)) {
                try (InputStream input = stream) {
                    byte[] buffer = new byte[16384];
                    int total = 0;
                    while (current()) {
                        int n = input.read(buffer);
                        if (n < 0) break;
                        if ((total += n) > MAX_RESPONSE) throw new IOException();
                        emit("audio", 0, android.util.Base64.encodeToString(buffer, 0, n, android.util.Base64.NO_WRAP), null);
                    }
                }
                return;
            }
            try (InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
                char[] chars = new char[16384];
                int total = 0, carry = 0;
                StringBuilder errorBody = success ? null : new StringBuilder();
                while (current()) {
                    int n = reader.read(chars, carry, chars.length - carry);
                    if (n < 0) break;
                    if (n == 0) continue;
                    total += n;
                    if (total > MAX_RESPONSE) throw new IOException();
                    if (!success) {
                        errorBody.append(chars, 0, Math.min(n, MAX_ERROR - errorBody.length()));
                        if (errorBody.length() >= MAX_ERROR) break;
                        continue;
                    }
                    // Keep pairs intact when a non-BMP character straddles two JS events.
                    int length = n + carry;
                    carry = Character.isHighSurrogate(chars[length - 1]) ? 1 : 0;
                    length -= carry;
                    if (length > 0) emit("data", 0, new String(chars, 0, length), null);
                    if (carry != 0) chars[0] = chars[length];
                }
                if (!success && errorBody.length() > 0) {
                    emit("data", 0, errorBody.toString().replace(key, "[redacted]"), null);
                }
            }
        }
    }
}
