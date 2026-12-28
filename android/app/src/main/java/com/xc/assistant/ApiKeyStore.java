package com.xc.assistant;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.HashSet;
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

    // The encrypted record may hold ten slots. AiTransport accepts exactly one key.
    private static boolean validStoredKeys(AiProvider provider, String value) {
        if (value.isEmpty() || AiProvider.validKey(value)) return true;
        if (provider == AiProvider.FISH || provider == AiProvider.ELEVENLABS || value.length() > 5400) return false;
        String[] fields = value.split("\\|", -1);
        if (fields.length != 12 || !"xc1".equals(fields[0]) || !fields[1].matches("[0-9]|10")) return false;
        int active = Integer.parseInt(fields[1]);
        HashSet<String> keys = new HashSet<>();
        for (int i = 2; i < fields.length; i++) {
            String key = fields[i];
            if (!key.isEmpty() && (!AiProvider.validKey(key) || !keys.add(key))) return false;
        }
        return !keys.isEmpty() && (active == 0 || !fields[active + 1].isEmpty());
    }

    static synchronized boolean save(Context context, AiProvider provider, String value) {
        if (provider == null || value == null || !validStoredKeys(provider, value)) return false;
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
