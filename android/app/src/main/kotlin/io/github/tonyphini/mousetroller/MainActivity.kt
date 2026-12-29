package io.github.tonyphini.mousetroller

import android.annotation.SuppressLint
import android.Manifest.permission.BLUETOOTH_ADVERTISE
import android.Manifest.permission.BLUETOOTH_CONNECT
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_DENIED
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException

/** La pagina di MouseTroller dentro l'app: stessi disegni e stessi gesti. Quello che un browser non può fare passa dal ponte. */
class MainActivity : Activity() {
    private lateinit var pagina: WebView
    private lateinit var tvRete: Tv
    private lateinit var tvBlu: TvBlu
    @Volatile private var tv: Telecomando? = null   // quella in uso
    private lateinit var blu: Blu

    /** Le funzioni che la pagina vede come `Ponte`. Arrivano da un altro filo. */
    inner class Ponte {
        /** La TV si cerca solo quando si usa il suo telecomando: altrimenti sullo schermo comparirebbe la richiesta di permesso. */
        @JavascriptInterface fun tv(m: String) {
            val o = JSONObject(m)
            when (o.getString("cosa")) {
                "ciao" -> {
                    val nuova = if (o.optString("via") == "wifi") tvRete else tvBlu
                    if (tv !== nuova) tv?.pausa()
                    tv = nuova.also { it.avvia() }
                }
                "basta" -> { tv?.pausa(); tv = null }
            }
            tv?.chiedi(o)
        }
        @JavascriptInterface fun apri(id: Int) = blu.apri(id)
        @JavascriptInterface fun manda(id: Int, m: String) = blu.manda(id, m)
        @JavascriptInterface fun chiudi(id: Int) = blu.chiudi(id)
        @JavascriptInterface fun blu(cosa: String) = runOnUiThread {
            when (cosa) {
                "impostazioni" -> startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
                "permesso" -> requestPermissions(arrayOf(BLUETOOTH_CONNECT), 1)
                "visibile" -> visibile()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")   // ci gira solo la pagina che sta nell'app
    override fun onCreate(stato: Bundle?) {
        super.onCreate(stato)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        pagina = object : WebView(this) {
            // quello che si scrive può essere una password: la tastiera del tablet non deve impararlo
            override fun onCreateInputConnection(a: EditorInfo): InputConnection? =
                super.onCreateInputConnection(a).also { a.imeOptions = a.imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING }
        }
        tvRete = Tv(applicationContext) { m -> alla("window.daPonte?.($m)") }
        tvBlu = TvBlu(applicationContext) { m -> alla("window.daPonte?.($m)") }
        blu = Blu(applicationContext) { id, cosa, valore -> alla("window.daBlu?.($id,'$cosa','$valore')") }
        if (BuildConfig.DEBUG) intent.getStringExtra("finto")?.split(":")?.let { (a, p) -> blu.finto = a to p.toInt() }
        pagina.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            textZoom = 100
        }
        pagina.webViewClient = Interna()
        pagina.addJavascriptInterface(Ponte(), "Ponte")
        setContentView(pagina)
        pagina.loadUrl("$CASA/index.html")
    }

    private fun alla(js: String) = runOnUiThread { if (!isDestroyed) pagina.evaluateJavascript(js, null) }

    override fun onStart() { super.onStart(); tv?.avvia() }
    override fun onStop() { tv?.pausa(); super.onStop() }   // il computer lo saluta la pagina, quando si accorge di essere nascosta
    override fun onDestroy() { blu.basta(); pagina.destroy(); super.onDestroy() }

    /** Per tre minuti gli altri dispositivi possono trovare il tablet: serve ad abbinare la TV partendo dalla TV. */
    private fun visibile() {
        val servono = arrayOf(BLUETOOTH_CONNECT, BLUETOOTH_ADVERTISE)
        if (servono.any { checkSelfPermission(it) != PERMISSION_GRANTED }) return requestPermissions(servono, 2)
        startActivity(Intent(BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE).putExtra(BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION, 180))
    }

    /** Dopo due no Android non mostra più la domanda: restano le impostazioni dell'app. */
    override fun onRequestPermissionsResult(n: Int, p: Array<String>, r: IntArray) {
        super.onRequestPermissionsResult(n, p, r)
        if (n == 2 && r.isNotEmpty() && r.all { it == PERMISSION_GRANTED }) return visibile()
        if (r.firstOrNull() == PERMISSION_DENIED && !shouldShowRequestPermissionRationale(BLUETOOTH_CONNECT)) {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        }
    }

    override fun onWindowFocusChanged(ce: Boolean) {
        super.onWindowFocusChanged(ce)
        if (ce) window.insetsController?.apply {
            systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsets.Type.systemBars())
        }
    }

    /** Serve i file che stanno nell'app da un indirizzo https inventato, così il giroscopio è permesso; tutto il resto è chiuso fuori. */
    private inner class Interna : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse {
            val nome = r.url.path.orEmpty().trimStart('/')
            val tipo = when (nome.substringAfterLast('.')) { "html" -> "text/html"; "js" -> "text/javascript"; "png" -> "image/png"; "ttf" -> "font/ttf"; else -> "text/plain" }
            if (r.url.toString().startsWith("$CASA/")) try {
                return WebResourceResponse(tipo, "utf-8", assets.open(nome))
            } catch (_: IOException) { }
            return WebResourceResponse("text/plain", "utf-8", 404, "Non trovato", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
    }

    private companion object { const val CASA = "https://mousetroller.invalid" }
}
