package io.github.tonyphini.mousetroller

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.WindowInsets
import android.view.WindowInsetsController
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
    private lateinit var tv: Tv

    /** Le funzioni che la pagina vede come `Ponte`. Arrivano da un altro filo. */
    inner class Ponte {
        @JavascriptInterface fun tv(m: String) = tv.chiedi(JSONObject(m))
        @JavascriptInterface fun prova() = runOnUiThread { startActivity(Intent(this@MainActivity, ProvaActivity::class.java)) }
    }

    @SuppressLint("SetJavaScriptEnabled")   // ci gira solo la pagina che sta nell'app
    override fun onCreate(stato: Bundle?) {
        super.onCreate(stato)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        pagina = WebView(this)
        tv = Tv(applicationContext) { m -> runOnUiThread { pagina.evaluateJavascript("window.daPonte?.($m)", null) } }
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

    override fun onStart() { super.onStart(); tv.avvia() }
    override fun onStop() { tv.pausa(); super.onStop() }
    override fun onDestroy() { pagina.destroy(); super.onDestroy() }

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
