package io.github.tonyphini.mousetroller

import android.os.Process
import java.io.IOException
import java.nio.ByteBuffer
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.LockSupport
import kotlin.math.ceil

/** Una fase della prova: `n` messaggi, uno ogni `ogni` millisecondi. Con `sveglio` in mezzo passano messaggi vuoti. */
class Fase(val nome: String, val n: Int, val ogni: Double, val sveglio: Boolean = false)

// Il 29/12/2026, sul Tab Active3, un messaggio per ogni posizione del dito ha intasato il Bluetooth: ne passano circa 35 al secondo, e la
// coda arrivava a 13 secondi. Qui le posizioni raccolte nel frattempo partono insieme, e solo quando il computer ha già risposto.
val DITO = Fase("dito sul trackpad, 120 posizioni al secondo raggruppate", 720, 1000.0 / 120)
private val TASTI = Fase("tasti, 5 al secondo", 25, 200.0)
val FASI_BLUETOOTH = listOf(TASTI, Fase("un tasto dopo 8 s, tenendo sveglio il collegamento", 4, 8000.0, sveglio = true))
val FASI_WIFI = listOf(TASTI, Fase("un tasto dopo 2 s di pausa", 5, 2000.0))

/** Andata e ritorno in millisecondi di ogni messaggio tornato. */
class Esito(val fase: Fase, val tempi: List<Double>) {
    private val ordinati = tempi.sorted()
    fun percentile(p: Double) = ordinati.getOrNull(ceil(ordinati.size * p).toInt().coerceAtLeast(1) - 1) ?: Double.NaN
}

private const val IN_VIAGGIO = 2    // messaggi non ancora tornati, al massimo
private const val POSIZIONE = 24    // byte di una posizione con due o tre dita
private const val LUNGO = 48        // quanto un messaggio del trackpad con due o tre dita
private const val SVEGLIA_MS = 50.0

/** Manda i messaggi di ogni fase e misura quanto ci mettono a tornare. Blocca: va chiamata fuori dal filo dello schermo. */
fun misura(c: Canale, fasi: List<Fase>, racconta: (Fase) -> Unit): List<Esito> {
    val tempi = Array(fasi.size) { ArrayList<Double>() }
    val tornati = Semaphore(0)
    val guasto = AtomicReference<IOException>()
    val lettore = Thread({
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_DISPLAY)
        try {
            val quanti = fasi.sumOf { it.n }
            repeat(quanti) {
                val m = c.leggi()
                val ora = System.nanoTime()
                val b = ByteBuffer.wrap(m, 1, m.size - 1)
                val fase = b.get().toInt()
                synchronized(tempi) { tempi[fase] += (ora - b.long) / 1e6 }
                tornati.release()
            }
        } catch (e: IOException) {
            guasto.set(e)
            tornati.release(1_000_000)
        }
    }, "lettore").apply { start() }

    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_DISPLAY)
    for ((i, f) in fasi.withIndex()) {
        racconta(f)
        var prossimo = System.nanoTime() + 500_000_000L
        repeat(f.n) {
            while (f.sveglio && prossimo - System.nanoTime() > 2 * SVEGLIA_MS * 1e6) {
                aspettaFino(System.nanoTime() + (SVEGLIA_MS * 1e6).toLong())
                c.manda(byteArrayOf('K'.code.toByte()))
            }
            aspettaFino(prossimo)
            val b = ByteBuffer.allocate(LUNGO).put('P'.code.toByte()).put(i.toByte()).putLong(System.nanoTime())
            c.manda(b.array())
            prossimo += (f.ogni * 1e6).toLong()
        }
        if (!tornati.tryAcquire(f.n, 15, TimeUnit.SECONDS)) throw IOException("il collegamento è troppo lento in «${f.nome}»: dopo 15 secondi mancano ancora ${f.n - tornati.availablePermits()} risposte")
        guasto.get()?.let { throw it }
    }
    lettore.join(1000)
    return synchronized(tempi) { fasi.mapIndexed { i, f -> Esito(f, tempi[i].toList()) } }
}

/** L'età di ogni posizione del dito quando torna indietro, e quanti messaggi sono serviti. */
fun misuraDito(c: Canale): Pair<Esito, Int> {
    val eta = ArrayList<Double>(DITO.n)
    val liberi = Semaphore(IN_VIAGGIO)
    val guasto = AtomicReference<IOException>()
    val lettore = Thread({
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_DISPLAY)
        try {
            while (eta.size < DITO.n) {
                val b = ByteBuffer.wrap(c.leggi())
                val ora = System.nanoTime()
                for (i in 1 until b.capacity() step POSIZIONE) eta += (ora - b.getLong(i)) / 1e6
                liberi.release()
            }
        } catch (e: IOException) {
            guasto.set(e)
            liberi.release(1000)
        }
    }, "lettore").apply { start() }

    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_DISPLAY)
    val pronte = ArrayList<Long>()
    var messaggi = 0
    fun parti() {
        val b = ByteBuffer.allocate(1 + POSIZIONE * pronte.size).put('P'.code.toByte())
        pronte.forEachIndexed { i, t -> b.putLong(1 + i * POSIZIONE, t) }
        c.manda(b.array())
        pronte.clear()
        messaggi++
    }
    var prossimo = System.nanoTime() + 300_000_000L
    repeat(DITO.n) {
        aspettaFino(prossimo)
        pronte += System.nanoTime()
        if (liberi.tryAcquire()) parti()
        prossimo += (DITO.ogni * 1e6).toLong()
    }
    if (pronte.isNotEmpty()) { liberi.tryAcquire(5, TimeUnit.SECONDS); parti() }
    lettore.join(15_000)
    guasto.get()?.let { throw it }
    if (lettore.isAlive) throw IOException("il collegamento è troppo lento per il trackpad: dopo 15 secondi mancano ancora ${DITO.n - eta.size} posizioni")
    return Esito(DITO, eta) to messaggi
}

private fun aspettaFino(quando: Long) {
    while (true) {
        val manca = quando - System.nanoTime()
        if (manca <= 0) return
        LockSupport.parkNanos(manca)
    }
}
