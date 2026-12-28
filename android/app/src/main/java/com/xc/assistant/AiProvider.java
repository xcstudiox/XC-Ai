package com.xc.assistant;

import javax.net.ssl.HttpsURLConnection;

/** The WebView selects an API by name. It cannot supply the host or authentication headers. */
enum AiProvider {
    GEMINI("gemini", "https://generativelanguage.googleapis.com/v1beta/"),
    GROK("grok", "https://api.grok.com/v1/"),
    FISH("fish", "https://api.fish.audio/v1/"),
    ELEVENLABS("elevenlabs", "https://api.elevenlabs.io/v1/"),
    OPENAI("openai", "https://api.openai.com/v1/"),
    ANTHROPIC("anthropic", "https://api.anthropic.com/v1/");

    final String name;
    final String root;

    AiProvider(String name, String root) {
        this.name = name;
        this.root = root;
    }

    static AiProvider find(String name) {
        for (AiProvider provider : values()) {
            if (provider.name.equals(name)) return provider;
        }
        return null;
    }

    static boolean validKey(String key) {
        return key != null && key.matches("[a-zA-Z0-9_.-]{16,512}");
    }

    boolean allows(String path, boolean post) {
        if (path == null || path.length() > 2048) return false;
        if (this == GROK) return post && (path.equals("responses") || path.equals("tts"));
        if (this == FISH) return post && path.equals("tts");
        if (this == ELEVENLABS) return post && path.matches("text-to-speech/[A-Za-z0-9_-]{8,100}/stream\\?output_format=mp3_44100_128");
        if (this == OPENAI) return post && path.equals("chat/completions");
        if (this == ANTHROPIC) return post && path.equals("messages");
        if (!post) {
            return path.matches("models(?:\\?pageSize=[0-9]{1,4})?(?:[?&]pageToken=[a-zA-Z0-9_%.=~-]+)?")
                || path.matches("models/gemini-[a-zA-Z0-9_.-]+");
        }
        return path.equals("interactions")
            || path.matches("models/gemini-[a-zA-Z0-9_.-]+:(?:generateContent|streamGenerateContent\\?alt=sse)");
    }

    boolean audio(String path) {
        return this == ELEVENLABS || this == FISH || (this == GROK && "tts".equals(path));
    }

    void setHeaders(HttpsURLConnection connection, String key, String path) {
        switch (this) {
            case ELEVENLABS:
                connection.setRequestProperty("xi-api-key", key);
                break;
            case FISH:
                connection.setRequestProperty("model", "s3-pro");
                connection.setRequestProperty("Authorization", "Bearer " + key);
                break;
            case GROK:
            case OPENAI:
                connection.setRequestProperty("Authorization", "Bearer " + key);
                break;
            case ANTHROPIC:
                connection.setRequestProperty("x-api-key", key);
                connection.setRequestProperty("anthropic-version", "2023-06-01");
                break;
            case GEMINI:
                connection.setRequestProperty("x-goog-api-key", key);
                break;
        }
        String accept = audio(path) ? "audio/mpeg" : this != GEMINI ? "application/json, text/event-stream"
            : path.endsWith("?alt=sse") ? "text/event-stream" : "application/json";
        connection.setRequestProperty("Accept", accept);
    }
}
