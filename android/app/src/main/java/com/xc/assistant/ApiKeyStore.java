package com.xc.assistant;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class ApiKeyStore {
    private static final String FORMAT = "AES/GCM/NoPadding";

    // Each service has a separate Android Keystore alias and preferences file.
    // The original xc.gemini alias keeps keys from older XC builds readable.
    private static String alias(AiProvider provider) {
        return "xc." + provider.name;
    }

    private static SecretKey encryptionKey(String alias) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(alias)) return (SecretKey) store.getKey(alias, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    static synchronized boolean save(Context context, AiProvider provider, String value) {
        if (provider == null || value == null || (!value.isEmpty() && !AiProvider.validKey(value))) return false;
        String alias = alias(provider);
        SharedPreferences.Editor editor = context.getSharedPreferences(alias, Context.MODE_PRIVATE).edit();
        if (value.isEmpty()) return editor.clear().commit();
        try {
            Cipher cipher = Cipher.getInstance(FORMAT);
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey(alias));
            byte[] data = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            return editor.putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .putString("data", Base64.encodeToString(data, Base64.NO_WRAP)).commit();
        } catch (Exception ignored) { return false; }
    }

    static synchronized String read(Context context, AiProvider provider) {
        if (provider == null) return "";
        String alias = alias(provider);
        SharedPreferences prefs = context.getSharedPreferences(alias, Context.MODE_PRIVATE);
        if (!prefs.contains("data")) return "";
        try {
            byte[] iv = Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance(FORMAT);
            cipher.init(Cipher.DECRYPT_MODE, encryptionKey(alias), new GCMParameterSpec(128, iv));
            byte[] data = Base64.decode(prefs.getString("data", ""), Base64.NO_WRAP);
            return new String(cipher.doFinal(data), StandardCharsets.UTF_8);
        } catch (Exception ignored) { return ""; }
    }
}
