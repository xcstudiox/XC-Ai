package com.xc.assistant;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

public class MainActivity extends BridgeActivity {
    private static final int MICROPHONE_REQUEST = 7142;
    private final AiTransport transport = new AiTransport(this::runOnUiThread, this::dispatchAi);
    private SpeechRecognizer recognizer;
    private int recognitionGeneration;
    private boolean waitingForPermission;
    private boolean activityStarted;
    private boolean startAfterPermission;
    private TextToSpeech tts;
    private boolean ttsReady;
    private boolean ttsFailed;
    private String pendingText;
    private float pendingRate, outputVolume = 1f;
    private String currentUtterance;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        hideSystemBars();
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                WebView webView = getBridge() == null ? null : getBridge().getWebView();
                if (webView == null) {
                    defaultBack();
                    return;
                }
                // Allow the web UI to dismiss its topmost panel before leaving XC.
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('xc-back', {cancelable:true}))",
                    result -> {
                        if (!"false".equals(result) && !isFinishing() && !isDestroyed()) defaultBack();
                    });
            }

            private void defaultBack() {
                setEnabled(false);
                try {
                    getOnBackPressedDispatcher().onBackPressed();
                } finally {
                    setEnabled(true);
                }
            }
        });
    }

    @Override
    protected void load() {
        // Install the interface before Capacitor navigates to its first page.
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        webView.addJavascriptInterface(new XecAndroidBridge(), "xcAndroid");
        super.load();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }

    private void dispatch(String event, String type, String text, String error) {
        dispatch(event, type, text, error, null, 0);
    }

    private void dispatchAi(String id, String type, int status, String text, String error) {
        // Keep the event name shared with the original Gemini bridge.
        dispatch("xc-gemini", type, text, error, id, status);
    }

    private void dispatch(String event, String type, String text, String error, String id, int status) {
        if (isFinishing() || isDestroyed() || getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        JSONObject detail = new JSONObject();
        try {
            detail.put("type", type);
            if (id != null) detail.put("id", id);
            if (status != 0) detail.put("status", status);
            if (text != null) detail.put("text", text);
            if (error != null) detail.put("error", error);
        } catch (JSONException ignored) {
            return;
        }
        String json = detail.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        webView.evaluateJavascript("window.dispatchEvent(new CustomEvent(" + JSONObject.quote(event)
            + ",{detail:" + json + "}));", null);
    }

    private void startRecognition() {
        if (!activityStarted || recognizer != null || waitingForPermission || startAfterPermission) return;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            waitingForPermission = true;
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MICROPHONE_REQUEST);
            return;
        }
        beginRecognition();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != MICROPHONE_REQUEST || !waitingForPermission) return;
        waitingForPermission = false;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            if (activityStarted) beginRecognition();
            else startAfterPermission = true;
        } else {
            dispatch("xec-speech", "error", null, "permission_denied");
            dispatch("xec-speech", "end", null, null);
        }
    }

    private void beginRecognition() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            dispatch("xec-speech", "error", null, "unavailable");
            dispatch("xec-speech", "end", null, null);
            return;
        }
        final int generation = ++recognitionGeneration;
        try {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new RecognitionListener() {
                private boolean active() {
                    return generation == recognitionGeneration && recognizer != null;
                }
                private String firstText(Bundle results) {
                    if (results == null) return "";
                    ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    return matches == null || matches.isEmpty() ? "" : matches.get(0);
                }
                @Override public void onReadyForSpeech(Bundle params) {
                    if (active()) dispatch("xec-speech", "ready", null, null);
                }
                @Override public void onPartialResults(Bundle partialResults) {
                    if (active()) dispatch("xec-speech", "partial", firstText(partialResults), null);
                }
                @Override public void onResults(Bundle results) {
                    if (!active()) return;
                    dispatch("xec-speech", "final", firstText(results), null);
                    releaseRecognizer(false);
                    dispatch("xec-speech", "end", null, null);
                }
                @Override public void onError(int error) {
                    if (!active()) return;
                    releaseRecognizer(false);
                    dispatch("xec-speech", "error", null, recognitionError(error));
                    dispatch("xec-speech", "end", null, null);
                }
                @Override public void onBeginningOfSpeech() {
                    if (active()) dispatch("xec-speech", "begin", null, null);
                }
                // The recognizer supplies relative loudness. Skip repeated levels
                // so silence doesn't continually send events into the WebView.
                private int lastLevel = 0;
                @Override public void onRmsChanged(float rmsdB) {
                    if (!active()) return;
                    int level = Math.round(Math.max(0f, Math.min(1f, rmsdB / 10f)) * 32);
                    if (level == lastLevel) return;
                    lastLevel = level;
                    dispatch("xec-speech", "level", Float.toString(level / 32f), null);
                }
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() { onRmsChanged(0f); }
                @Override public void onEvent(int eventType, Bundle params) {}
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag());
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            recognizer.startListening(intent);
        } catch (RuntimeException exception) {
            releaseRecognizer(true);
            dispatch("xec-speech", "error", null, "unavailable");
            dispatch("xec-speech", "end", null, null);
        }
    }

    private String recognitionError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO: return "audio";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "permission_denied";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER: return "network";
            case SpeechRecognizer.ERROR_NO_MATCH: return "no_match";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "speech_timeout";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "busy";
            default: return "recognition";
        }
    }

    private void releaseRecognizer(boolean cancel) {
        recognitionGeneration++;
        if (recognizer != null) {
            SpeechRecognizer old = recognizer;
            recognizer = null;
            try {
                if (cancel) old.cancel();
            } catch (RuntimeException ignored) {
                // The recognition service may already have disconnected.
            } finally {
                old.destroy();
            }
        }
    }

    private void cancelRecognition(boolean notify) {
        boolean wasActive = recognizer != null || waitingForPermission || startAfterPermission;
        waitingForPermission = false;
        startAfterPermission = false;
        releaseRecognizer(true);
        if (notify && wasActive) dispatch("xec-speech", "end", null, null);
    }

    private void requestSpeech(String text, float rate) {
        if (text == null || text.trim().isEmpty()) return;
        stopSpeech(false);
        pendingText = text;
        pendingRate = Math.max(0.75f, Math.min(1.25f, rate));
        if (ttsFailed) {
            pendingText = null;
            dispatch("xec-tts", "error", null, "unavailable");
        } else if (ttsReady) {
            speakPending();
        } else prepareSpeechEngine();
    }

    private void prepareSpeechEngine() {
        if (tts != null || ttsFailed || isDestroyed()) return;
        tts = new TextToSpeech(this, status ->
            getWindow().getDecorView().post(() -> initializeSpeech(status)));
    }

    private void initializeSpeech(int status) {
        if (tts == null || isDestroyed()) return;
        if (status != TextToSpeech.SUCCESS) {
            ttsFailed = true;
            pendingText = null;
            dispatch("xec-tts", "error", null, "unavailable");
            return;
        }
        Locale locale = Locale.getDefault();
        tts.setLanguage(locale);
        Set<Voice> voices = tts.getVoices();
        Voice best = null;
        if (voices != null) {
            for (Voice voice : voices) {
                if (!voice.getLocale().getLanguage().equals(locale.getLanguage())) continue;
                if (voice.getFeatures() != null && voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                if (best == null || voiceScore(voice, locale) > voiceScore(best, locale)) best = voice;
            }
        }
        if (best != null) tts.setVoice(best);
        tts.setPitch(1.0f);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {
                runOnUiThread(() -> {
                    if (id.equals(currentUtterance)) dispatch("xec-tts", "start", null, null);
                });
            }
            @Override public void onDone(String id) {
                runOnUiThread(() -> finishSpeech(id, null));
            }
            @Override public void onError(String id) {
                runOnUiThread(() -> finishSpeech(id, "speech"));
            }
        });
        ttsReady = true;
        speakPending();
    }

    private int voiceScore(Voice voice, Locale locale) {
        return (voice.getLocale().equals(locale) ? 1000 : 0)
            + (!voice.isNetworkConnectionRequired() ? 2500 : 0)
            + voice.getQuality() - voice.getLatency();
    }

    private void speakPending() {
        if (pendingText == null || tts == null || !ttsReady) return;
        String text = pendingText;
        pendingText = null;
        tts.setSpeechRate(pendingRate);
        currentUtterance = UUID.randomUUID().toString();
        Bundle options = new Bundle();
        options.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, outputVolume);
        if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, options, currentUtterance) == TextToSpeech.ERROR) {
            finishSpeech(currentUtterance, "speech");
        }
    }

    private void finishSpeech(String id, String error) {
        if (currentUtterance == null || !currentUtterance.equals(id)) return;
        currentUtterance = null;
        dispatch("xec-tts", error == null ? "end" : "error", null, error);
    }

    private void stopSpeech(boolean notify) {
        boolean wasSpeaking = pendingText != null || currentUtterance != null;
        pendingText = null;
        currentUtterance = null;
        if (tts != null) tts.stop();
        if (notify && wasSpeaking) dispatch("xec-tts", "stopped", null, null);
    }

    @Override
    public void onStart() {
        super.onStart();
        activityStarted = true;
        if (startAfterPermission) {
            startAfterPermission = false;
            beginRecognition();
        }
    }

    @Override
    public void onStop() {
        activityStarted = false;
        // A permission dialog can temporarily stop the activity. Keep the request
        // alive until its result arrives, unless the web app explicitly cancels it.
        if (!waitingForPermission && !startAfterPermission) cancelRecognition(true);
        stopSpeech(true);
        super.onStop();
    }

    @Override
    public void onDestroy() {
        transport.close();
        cancelRecognition(false);
        stopSpeech(false);
        if (tts != null) {
            tts.shutdown();
            tts = null;
        }
        super.onDestroy();
    }

    private final class XecAndroidBridge {
        private volatile String deviceRequest;
        @JavascriptInterface public void deviceAction(String id, String action, String value) {
            if (id == null || !id.matches("[0-9]{1,12}")) return;
            deviceRequest = id;
            runOnUiThread(() -> {
                if (!id.equals(deviceRequest) || isFinishing() || isDestroyed() || getBridge() == null) return;
                String result = activityStarted ? DeviceActions.execute(MainActivity.this,
                    getBridge().getWebView().getUrl(), action, value) : "blocked";
                dispatch("xc-device", "result", result, null, id, 0);
            });
        }
        @JavascriptInterface public void cancelDeviceAction() { deviceRequest = null; }
        @JavascriptInterface public void aiRequest(String id, String provider, String path, String key, String bodyJson) {
            transport.request(id, AiProvider.find(provider), path, key, bodyJson);
        }
        @JavascriptInterface public String readApiKey(String provider) {
            return ApiKeyStore.read(MainActivity.this, AiProvider.find(provider));
        }
        @JavascriptInterface public boolean saveApiKey(String provider, String key) {
            return ApiKeyStore.save(MainActivity.this, AiProvider.find(provider), key);
        }
        @JavascriptInterface public void geminiRequest(String id, String path, String key, String bodyJson) {
            transport.request(id, AiProvider.GEMINI, path, key, bodyJson);
        }
        @JavascriptInterface public void cancelGeminiRequest(String id) {
            transport.cancel(id);
        }
        @JavascriptInterface public String readGeminiKey() {
            return ApiKeyStore.read(MainActivity.this, AiProvider.GEMINI);
        }
        @JavascriptInterface public boolean saveGeminiKey(String key) {
            return ApiKeyStore.save(MainActivity.this, AiProvider.GEMINI, key);
        }
        @JavascriptInterface public void hideApp() {
            runOnUiThread(() -> {
                if (activityStarted && !isFinishing() && !isDestroyed()) moveTaskToBack(true);
            });
        }
        @JavascriptInterface public void startListening() {
            runOnUiThread(MainActivity.this::startRecognition);
        }
        @JavascriptInterface public void stopListening() {
            runOnUiThread(() -> {
                if (waitingForPermission) cancelRecognition(true);
                else if (startAfterPermission) cancelRecognition(true);
                else if (recognizer != null) {
                    try {
                        recognizer.stopListening();
                    } catch (RuntimeException exception) {
                        cancelRecognition(true);
                    }
                }
            });
        }
        @JavascriptInterface public void cancelListening() {
            runOnUiThread(() -> cancelRecognition(true));
        }
        @JavascriptInterface public void prepareSpeech() {
            runOnUiThread(MainActivity.this::prepareSpeechEngine);
        }
        @JavascriptInterface public void speak(String text, float rate, float volume) {
            runOnUiThread(() -> {
                outputVolume = Math.max(0f, Math.min(1f, volume));
                requestSpeech(text, rate);
            });
        }
        @JavascriptInterface public void stopSpeaking() {
            runOnUiThread(() -> stopSpeech(true));
        }
    }
}
