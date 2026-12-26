package com.xc.assistant;

import javax.net.ssl.HttpsURLConnection;

/** The WebView selects an API by name. It cannot supply the host or authentication headers. */
enum AiProvider {
    GEMINI("gemini", "https://generativelanguage.googleapis.com/v1beta/"),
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
        if (this == OPENAI) return post && path.equals("chat/completions");
        if (this == ANTHROPIC) return post && path.equals("messages");
        if (!post) {
            return path.matches("models(?:\\?pageSize=[0-9]{1,4})?(?:[?&]pageToken=[a-zA-Z0-9_%.=~-]+)?")
                || path.matches("models/gemini-[a-zA-Z0-9_.-]+");
        }
        return path.equals("interactions")
            || path.matches("models/gemini-[a-zA-Z0-9_.-]+:(?:generateContent|streamGenerateContent\\?alt=sse)");
    }

    void setHeaders(HttpsURLConnection connection, String key, String path) {
        switch (this) {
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
        String accept = this != GEMINI ? "application/json, text/event-stream"
            : path.endsWith("?alt=sse") ? "text/event-stream" : "application/json";
        connection.setRequestProperty("Accept", accept);
    }
}
