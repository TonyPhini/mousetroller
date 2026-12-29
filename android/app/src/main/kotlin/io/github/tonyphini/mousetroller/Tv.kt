package io.github.tonyphini.mousetroller

import android.content.Context
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** Le due strade per comandare la TV: in rete (Tv) e via Bluetooth (TvBlu). La pagina parla con tutte e due allo stesso modo. */
interface Telecomando {
    fun avvia()
    fun pausa()
    fun chiedi(m: JSONObject)
}

/**
 * Telecomando per le TV Samsung in rete (dal 2016 in poi), senza passare dal computer. Tutto gira su un filo solo; `dice` porta alla pagina
 * lo stato, le TV trovate e l'elenco delle app.
 */
class Tv(c: Context, private val dice: (JSONObject) -> Unit) : Telecomando {
    private val rete = Rete(c)
    private val memoria = c.getSharedPreferences("tv", Context.MODE_PRIVATE)
    private val filo = Executors.newSingleThreadScheduledExecutor()
    private var giro: ScheduledFuture<*>? = null
    private var presa: PresaWeb? = null
    private var collegata = false
    private var ferma = true          // non si riprova da soli: ha detto no, il certificato è cambiato, o va scelta la TV
    private var assente = 0
    private var cercata = 0L
    private var accendo = 0L
    private var stato = "cerco"

    override fun avvia() = fai {
        ferma = false
        giro = giro ?: filo.scheduleWithFixedDelay({ protetto { controlla() } }, 0, 3, TimeUnit.SECONDS)
    }

    override fun pausa() = fai {
        giro?.cancel(false); giro = null
        chiudi()
    }

    override fun chiedi(m: JSONObject) {
        val quando = SystemClock.elapsedRealtime()
        fai {
            when (m.getString("cosa")) {
                "ciao" -> racconta()
                "tasto" -> comanda(quando) { tasto(m.getString("tasto")) }
                "muovi" -> comanda(quando) {
                    remoto(JSONObject().put("Cmd", "Move").put("Position", JSONObject().put("x", m.getInt("x")).put("y", m.getInt("y")).put("Time", "0"))
                        .put("TypeOfRemote", "ProcessMouseDevice"))
                }
                "clic" -> comanda(quando) { remoto(JSONObject().put("Cmd", "LeftClick").put("TypeOfRemote", "ProcessMouseDevice")) }
                "scrivi" -> comanda(quando) {
                    remoto(JSONObject().put("Cmd", Base64.encodeToString(m.getString("testo").toByteArray(), Base64.NO_WRAP))
                        .put("DataOfCmd", "base64").put("TypeOfRemote", "SendInputString"))
                }
                "elenco" -> comanda(quando) { canale("ed.installedApp.get", null) }
                "apri" -> comanda(quando) {
                    canale("ed.apps.launch", JSONObject().put("action_type", if (m.getInt("tipo") == 2) "DEEP_LINK" else "NATIVE_LAUNCH")
                        .put("appId", m.getString("id")).put("metaTag", ""))
                }
                "accendi" -> accendi()
                "riprova" -> { ferma = false; controlla() }
                "cerca" -> cerca()
                "scegli" -> scegli(m.getString("ip"))
            }
        }
    }

    // ------------------------------------------------------------ collegamento

    private fun controlla() {
        val ip = memoria.getString("ip", null)
        if (presa != null) {
            // la TV staccata dalla corrente non chiude il collegamento: ce ne si accorge chiedendole chi è
            assente = if (ip != null && rete.tv(ip) == null) assente + 1 else 0
            if (assente >= 2) cade()
            return
        }
        if (ferma) return
        if (rete.casa() == null) return stato("rete")
        if (ip == null) return cerca()
        val t = rete.tv(ip)
        if (t != null && t.id == memoria.getString("id", null)) return collega(t)
        // può aver cambiato indirizzo: si ricerca, ma non a ogni giro
        val ora = SystemClock.elapsedRealtime()
        if (cercata == 0L || ora - cercata > 30_000) {
            cercata = ora
            rete.cerca().firstOrNull { it.id == memoria.getString("id", null) }?.let { ricorda(it); return collega(it) }
        }
        stato(if (accendo != 0L && ora - accendo < 25_000) "accendo" else "spenta")
    }

    private fun cerca() {
        chiudi()
        if (rete.casa() == null) return stato("rete")
        stato("cerco")
        val tutte = rete.cerca()
        ferma = true
        when (tutte.size) {
            0 -> stato("nessuna")
            1 -> { dimentica(); ricorda(tutte[0]); ferma = false; collega(tutte[0]) }
            else -> { stato("scegli"); dice(JSONObject().put("trovate", JSONArray(tutte.map { it.json() }))) }
        }
    }

    private fun scegli(ip: String) {
        val t = rete.tv(ip) ?: return stato("nessuna")
        chiudi()
        if (t.id != memoria.getString("id", null)) dimentica()
        ricorda(t)
        ferma = false
        collega(t)
    }

    private fun ricorda(t: TvTrovata) = memoria.edit().putString("ip", t.ip).putString("id", t.id).putString("nome", t.nome).putString("mac", t.mac).apply()
    private fun dimentica() = memoria.edit().clear().apply()

    private fun collega(t: TvTrovata) {
        val casa = rete.casa() ?: return stato("rete")
        val gettone = memoria.getString("gettone", null)
        val nome = Base64.encodeToString("MouseTroller".toByteArray(), Base64.NO_WRAP)
        val p = try {
            PresaWeb.apri(casa.socketFactory, t.ip, 8002, "/api/v2/channels/samsung.remote.control?name=$nome" + if (gettone != null) "&token=$gettone" else "",
                memoria.getString("impronta", null))
        } catch (e: IOException) {
            Log.w("MouseTroller", "TV: $e")
            if (generateSequence<Throwable>(e) { it.cause }.any { it is CertificatoCambiato }) { ferma = true; stato("cambiata") } else stato("spenta")
            return
        }
        presa = p
        assente = 0
        // finché sulla TV non si sceglie «Consenti» non risponde niente
        filo.schedule({ protetto { if (presa === p && !collegata) stato("permesso") } }, 1200, TimeUnit.MILLISECONDS)
        p.ascolta({ testo -> fai { if (presa === p) arriva(p, testo) } }, { fai { if (presa === p) cade() } })
    }

    private fun arriva(p: PresaWeb, testo: String) {
        val m = JSONObject(testo)
        when (m.optString("event")) {
            "ms.channel.connect" -> {
                val e = memoria.edit().putString("impronta", p.impronta)
                m.optJSONObject("data")?.opt("token")?.let { e.putString("gettone", it.toString()) }
                e.apply()
                collegata = true
                accendo = 0
                stato("collegata")
            }
            "ms.channel.unauthorized", "ms.channel.timeOut" -> {
                memoria.edit().remove("gettone").apply()
                ferma = true      // riprovando da soli la domanda tornerebbe sulla TV di continuo
                chiudi()
                stato("negata")
            }
            "ed.installedApp.get" -> {
                val app = m.getJSONObject("data").getJSONArray("data")
                dice(JSONObject().put("app", JSONArray((0 until app.length()).map { app.getJSONObject(it) }.map {
                    JSONObject().put("id", it.get("appId").toString()).put("nome", it.optString("name")).put("tipo", it.optInt("app_type"))
                })))
            }
        }
    }

    private fun cade() {
        chiudi()
        stato("cerco")
        controlla()
    }

    private fun chiudi() {
        presa?.close(); presa = null
        collegata = false
    }

    /** Accesa: il tasto la spegne. Spenta: la si sveglia in rete e poi ci si ricollega. */
    private fun accendi() {
        if (collegata) return tasto("KEY_POWER")
        val mac = memoria.getString("mac", null) ?: return cerca()
        ferma = false
        accendo = SystemClock.elapsedRealtime()
        stato("accendo")
        repeat(3) { rete.sveglia(mac); Thread.sleep(60) }
    }

    // ------------------------------------------------------------ comandi

    /** Un tasto rimasto in coda mentre si cercava la TV non deve partire dopo: chi l'ha premuto ha già cambiato idea. */
    private fun comanda(quando: Long, cosa: () -> Unit) {
        if (collegata && SystemClock.elapsedRealtime() - quando < 700) cosa()
    }

    private fun tasto(k: String) = remoto(JSONObject().put("Cmd", "Click").put("DataOfCmd", k).put("Option", "false").put("TypeOfRemote", "SendRemoteKey"))
    private fun remoto(p: JSONObject) = manda(JSONObject().put("method", "ms.remote.control").put("params", p))
    private fun canale(evento: String, dati: JSONObject?) =
        manda(JSONObject().put("method", "ms.channel.emit").put("params", JSONObject().put("event", evento).put("to", "host").put("data", dati ?: "")))

    private fun manda(m: JSONObject) {
        try { presa?.manda(m.toString()) } catch (e: IOException) { Log.w("MouseTroller", "TV: $e"); cade() }
    }

    // ------------------------------------------------------------ servizio

    private fun stato(s: String) { stato = s; racconta() }
    private fun racconta() = dice(JSONObject().put("stato", stato).put("nome", memoria.getString("nome", "")).put("via", "wifi"))
    private fun fai(cosa: () -> Unit) { filo.execute { protetto(cosa) } }
    /** Un'eccezione qui dentro fermerebbe il giro per sempre. */
    private fun protetto(cosa: () -> Unit) {
        try { cosa() } catch (e: JSONException) { Log.w("MouseTroller", "TV: $e") } catch (e: IOException) { Log.w("MouseTroller", "TV: $e") }
    }
}
