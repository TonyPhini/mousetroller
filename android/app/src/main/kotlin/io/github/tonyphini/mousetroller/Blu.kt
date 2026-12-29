package io.github.tonyphini.mousetroller

import android.Manifest.permission.BLUETOOTH_CONNECT
import android.content.Context
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.util.Base64
import android.util.Log
import java.io.Closeable
import java.io.IOException
import java.util.concurrent.LinkedBlockingQueue
import kotlin.concurrent.thread

/**
 * Il collegamento col computer, per la pagina (blu.js): porta avanti e indietro messaggi già cifrati, senza guardarci dentro.
 * `dice(id, cosa, valore)`: «aperto», «m» (un messaggio in base64), «chiuso», e «stato» per spiegare che cosa manca.
 */
class Blu(private val c: Context, private val dice: (Int, String, String) -> Unit) {
    /** Solo nelle prove, senza Bluetooth: indirizzo e porta di `mousetroller --finto` acceso con MT_BLU. */
    var finto: Pair<String, Int>? = null
    private var uno: Uno? = null

    private inner class Uno(val id: Int, private val prima: Uno?) : Thread("blu-$id") {
        private val coda = LinkedBlockingQueue<ByteArray>()
        @Volatile private var presa: Closeable? = null
        @Volatile private var fermo = false

        override fun run() {
            prima?.join(3000)
            val k = try {
                finto?.let { Canale.wifi(it.first, it.second) } ?: Canale.bluetooth(c, Canale.COMPUTER) { presa = it; if (fermo) throw IOException("annullato") }
            } catch (e: IOException) {
                Log.i("MouseTroller", "computer: $e")
                if (!fermo) dice(id, "stato", when (e) { is NienteAbbinato -> "nessuno"; is Spento -> "spento"; else -> "assente" })
                return dice(id, "chiuso", "")
            }
            presa = k
            dice(id, "stato", "collegato")
            dice(id, "aperto", "")
            thread(name = "blu-manda") {
                try {
                    while (true) k.manda(coda.take().takeIf { it.isNotEmpty() } ?: break)
                } catch (_: IOException) { } finally { k.close() }
            }
            try {
                while (true) dice(id, "m", Base64.encodeToString(k.leggi(), Base64.NO_WRAP))
            } catch (_: IOException) { }
            coda.put(FINE)
            k.close()
            dice(id, "chiuso", "")
        }
        fun manda(m: ByteArray) { coda.put(m) }
        /** Prima parte quello che è in coda, compreso il ciao; se non ce la fa in fretta si chiude lo stesso. */
        fun ferma() {
            fermo = true
            coda.put(FINE)
            thread(name = "blu-chiudi") { if (isAlive) sleep(400); try { presa?.close() } catch (_: IOException) { } }
        }
    }

    @Synchronized fun apri(id: Int) {
        val prima = uno?.also { it.ferma() }
        uno = null
        if (finto == null && c.checkSelfPermission(BLUETOOTH_CONNECT) != PERMISSION_GRANTED) {
            dice(id, "stato", "permesso")
            return dice(id, "chiuso", "")
        }
        uno = Uno(id, prima).also { it.start() }
    }
    @Synchronized fun manda(id: Int, m: String) { uno?.takeIf { it.id == id }?.manda(Base64.decode(m, Base64.NO_WRAP)) }
    @Synchronized fun chiudi(id: Int) { if (uno?.id == id) uno?.ferma() }
    @Synchronized fun basta() { uno?.ferma() }

    private companion object { val FINE = ByteArray(0) }
}
