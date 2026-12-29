package io.github.tonyphini.mousetroller

import android.Manifest.permission.BLUETOOTH_CONNECT
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.Locale
import kotlin.concurrent.thread

/** Prova del ritardo, prima dell'app vera: gli stessi messaggi al computer via Bluetooth e via Wi-Fi. */
class ProvaActivity : Activity() {
    private lateinit var testo: TextView
    private lateinit var tasto: TextView
    @Volatile private var inCorso = false

    override fun onCreate(stato: Bundle?) {
        super.onCreate(stato)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val dp = resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()
        val titolo = TextView(this).apply {
            text = "MouseTroller · prova del ritardo"
            typeface = resources.getFont(R.font.jersey10); textSize = 34f; setTextColor(Color.BLACK)
        }
        testo = TextView(this).apply {
            typeface = resources.getFont(R.font.vt323); textSize = 21f; setTextColor(Color.BLACK)
            setPadding(0, px(16), 0, px(16))
        }
        tasto = TextView(this).apply {
            typeface = resources.getFont(R.font.jersey10); textSize = 28f; setTextColor(Color.BLACK); gravity = Gravity.CENTER
            background = GradientDrawable().apply { setColor(Color.WHITE); setStroke(px(3), Color.BLACK) }
            setPadding(px(24), px(12), px(24), px(12))
        }
        val colonna = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(28), px(28), px(28), px(28))
            addView(titolo); addView(testo)
            addView(tasto, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        }
        setContentView(ScrollView(this).apply { fitsSystemWindows = true; addView(colonna) })
        pronto("Metti il tablet o il telefono dove lo useresti e non toccarlo.\nDura circa un minuto.")
        if (BuildConfig.DEBUG && intent.hasExtra("solo_wifi")) avvia()
    }

    private fun pronto(messaggio: String) = mostra(messaggio, "COMINCIA") { avvia() }

    private fun mostra(messaggio: String, scritta: String?, azione: () -> Unit = {}) = runOnUiThread {
        testo.text = messaggio
        tasto.visibility = if (scritta == null) TextView.GONE else TextView.VISIBLE
        tasto.text = scritta
        tasto.setOnClickListener { azione() }
    }

    private fun avvia() {
        val soloWifi = if (BuildConfig.DEBUG) intent.getStringExtra("solo_wifi") else null
        if (soloWifi == null && checkSelfPermission(BLUETOOTH_CONNECT) != PERMISSION_GRANTED) {
            return requestPermissions(arrayOf(BLUETOOTH_CONNECT), 1)
        }
        if (inCorso) return
        inCorso = true
        thread(name = "prova") {
            try {
                prova(soloWifi)
            } catch (_: NienteAbbinato) {
                mostra("Questo dispositivo non è ancora abbinato al computer.\nAbbinalo dalle impostazioni del Bluetooth, poi torna qui.", "APRI IL BLUETOOTH") {
                    startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
                    pronto("Fatto l'abbinamento?")
                }
            } catch (e: Exception) {
                pronto("Non riuscita: ${e.message}")
            } finally {
                inCorso = false
            }
        }
    }

    override fun onRequestPermissionsResult(codice: Int, permessi: Array<out String>, esiti: IntArray) {
        if (esiti.firstOrNull() == PERMISSION_GRANTED) avvia()
        else pronto("Senza il permesso «Dispositivi nelle vicinanze» non posso usare il Bluetooth.")
    }

    /** Col Wi-Fi in modalità a basso ritardo, altrimenti il confronto sarebbe truccato a favore del Bluetooth. */
    private fun <T> wifiVeloce(cosa: () -> T): T {
        val blocco = getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "mousetroller:prova")
        blocco.acquire()
        try { return cosa() } finally { blocco.release() }
    }

    private fun prova(soloWifi: String?) {
        val righe = StringBuilder()
        val dati = JSONObject().put("dispositivo", "${Build.MANUFACTURER} ${Build.MODEL}").put("android", Build.VERSION.RELEASE)
            .put("app", BuildConfig.VERSION_NAME).put("prove", JSONArray())

        fun giro(nome: String, c: Canale, scelte: List<Fase>) {
            val racconta = { f: Fase -> mostra("$righe$nome\n  ${f.nome}…", null) }
            var esiti = misura(c, scelte, racconta)
            if (scelte === FASI_BLUETOOTH && esiti[2].percentile(.5) > 1.5 * esiti[1].percentile(.5)) esiti = esiti + misura(c, SVEGLIO, racconta)
            righe.append("$nome, andata e ritorno in millisecondi\n")
            val fasi = JSONArray()
            for (e in esiti) {
                righe.append("  ${e.fase.nome}: di solito ${n(e.percentile(.5))}, 95 su 100 entro ${n(e.percentile(.95))}, il peggiore ${n(e.percentile(1.0))}\n")
                fasi.put(JSONObject().put("fase", e.fase.nome).put("ogni_ms", e.fase.ogni).put("sveglio", e.fase.sveglio)
                    .put("ms", JSONArray(e.tempi.map { n(it).toDouble() })))
            }
            righe.append('\n')
            dati.getJSONArray("prove").put(JSONObject().put("canale", nome).put("fasi", fasi))
        }

        if (soloWifi != null) {
            val (indirizzo, porta) = soloWifi.split(":")
            Canale.wifi(indirizzo, porta.toInt(), intent.getStringExtra("gettone").orEmpty()).use { giro("Wi-Fi", it, FASI_WIFI); consegna(it, dati) }
            return pronto("${righe}Risultati salvati sul computer.")
        }
        mostra("Cerco il computer…", null)
        val (nome, blu) = Canale.bluetooth(this)
        blu.use {
            val benvenuto = JSONObject(String(blu.leggi().drop(1).toByteArray()))
            dati.put("computer", nome)
            giro("Bluetooth", blu, FASI_BLUETOOTH)
            try {
                wifiVeloce { wifi(benvenuto).use { giro("Wi-Fi", it, FASI_WIFI) } }
            } catch (e: IOException) {
                righe.append("Wi-Fi: non riuscita (${e.message})\n\n")
                dati.put("wifi_errore", e.message)
            }
            consegna(blu, dati)
        }
        pronto("${righe}Risultati salvati sul computer.")
    }

    private fun wifi(b: JSONObject): Canale {
        val indirizzi = b.getJSONArray("indirizzi")
        var errore = IOException("il computer non ha una rete")
        for (i in 0 until indirizzi.length()) {
            try { return Canale.wifi(indirizzi.getString(i), b.getInt("porta"), b.getString("gettone")) } catch (e: IOException) { errore = e }
        }
        throw errore
    }

    /** Il risultato va al computer: così si legge senza collegare il cavo. */
    private fun consegna(c: Canale, dati: JSONObject) {
        c.manda("R$dati".toByteArray())
        if (!c.leggi().contentEquals("R".toByteArray())) throw IOException("il computer non ha confermato i risultati")
    }

    private fun n(v: Double) = String.format(Locale.ROOT, "%.1f", v)
}
