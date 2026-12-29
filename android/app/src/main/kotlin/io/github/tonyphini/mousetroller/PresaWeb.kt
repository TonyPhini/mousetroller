package io.github.tonyphini.mousetroller

import android.annotation.SuppressLint
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.SocketFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager
import kotlin.concurrent.thread

class CertificatoCambiato : CertificateException("il certificato della TV non è più quello di prima")

/** WebSocket cifrato, quel tanto che serve per la TV: messaggi di testo. `impronta` è il certificato visto, da ricordare. */
class PresaWeb private constructor(private val s: SSLSocket, private val entrata: DataInputStream, val impronta: String) : Closeable {
    private val caso = SecureRandom()
    @Volatile private var chiusa = false

    fun manda(testo: String) = pezzo(1, testo.toByteArray())

    @Synchronized private fun pezzo(tipo: Int, dati: ByteArray) {
        val b = ByteArrayOutputStream(dati.size + 14)
        b.write(0x80 or tipo)
        when {
            dati.size < 126 -> b.write(0x80 or dati.size)
            dati.size <= 0xFFFF -> { b.write(0x80 or 126); b.write(dati.size shr 8); b.write(dati.size and 0xFF) }
            else -> throw IOException("messaggio troppo lungo")
        }
        val maschera = ByteArray(4).also(caso::nextBytes)
        b.write(maschera)
        for (i in dati.indices) b.write(dati[i].toInt() xor maschera[i and 3].toInt())
        s.outputStream.write(b.toByteArray())
        s.outputStream.flush()
    }

    /** Un filo a parte legge finché la TV non chiude; `fine` arriva una volta sola, e non se a chiudere siamo noi. */
    fun ascolta(testo: (String) -> Unit, fine: () -> Unit) = thread(name = "tv-ascolta") {
        try {
            val intero = ByteArrayOutputStream()
            while (true) {
                val a = entrata.readUnsignedByte(); val l = entrata.readUnsignedByte()
                val n = when (val k = l and 0x7F) { 126 -> entrata.readUnsignedShort().toLong(); 127 -> entrata.readLong(); else -> k.toLong() }
                if (n !in 0..MASSIMO || intero.size() + n > MASSIMO) throw IOException("messaggio troppo lungo")
                val dati = ByteArray(n.toInt()).also { entrata.readFully(it) }
                when (a and 0x0F) {
                    0, 1, 2 -> {
                        intero.write(dati)
                        if (a and 0x80 != 0) { val t = intero.toString("UTF-8"); intero.reset(); testo(t) }
                    }
                    8 -> break
                    9 -> pezzo(10, dati)
                }
            }
        } catch (_: IOException) { }
        if (!chiusa) fine()
    }

    override fun close() {
        chiusa = true
        try { s.close() } catch (_: IOException) { }
    }

    companion object {
        private const val MASSIMO = 4L shl 20

        /**
         * La TV ha un certificato fatto in casa, che nessuna autorità garantisce. Ci si fida del primo che si vede e si ricorda:
         * se poi cambia, dall'altra parte potrebbe esserci qualcun altro, e non ci si collega.
         */
        @SuppressLint("CustomX509TrustManager")
        private class Fiducia(private val attesa: String?) : X509TrustManager {
            var vista = ""
            override fun checkServerTrusted(catena: Array<X509Certificate>, tipo: String) {
                vista = MessageDigest.getInstance("SHA-256").digest(catena[0].encoded).joinToString("") { "%02x".format(it) }
                if (attesa != null && attesa != vista) throw CertificatoCambiato()
            }
            override fun checkClientTrusted(catena: Array<X509Certificate>, tipo: String) = throw CertificateException()
            override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
        }

        fun apri(fabbrica: SocketFactory, ip: String, porta: Int, percorso: String, attesa: String?): PresaWeb {
            val nuda = fabbrica.createSocket()
            try {
                nuda.tcpNoDelay = true
                nuda.connect(InetSocketAddress(ip, porta), 3000)
                nuda.soTimeout = 6000
                val fiducia = Fiducia(attesa)
                val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(fiducia), null) }
                val s = tls.socketFactory.createSocket(nuda, ip, porta, true) as SSLSocket
                s.startHandshake()
                val chiave = Base64.encodeToString(ByteArray(16).also { SecureRandom().nextBytes(it) }, Base64.NO_WRAP)
                s.outputStream.write(("GET $percorso HTTP/1.1\r\nHost: $ip:$porta\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                    "Sec-WebSocket-Key: $chiave\r\nSec-WebSocket-Version: 13\r\n\r\n").toByteArray())
                s.outputStream.flush()
                val entrata = DataInputStream(s.inputStream.buffered())
                val testa = StringBuilder()
                while (!testa.endsWith("\r\n\r\n")) {
                    if (testa.length > 16384) throw IOException("risposta senza fine")
                    testa.append(entrata.readUnsignedByte().toChar())
                }
                if (testa.split(" ").getOrNull(1) != "101") throw IOException("la TV ha risposto: ${testa.lines().first()}")
                s.soTimeout = 0
                return PresaWeb(s, entrata, fiducia.vista)
            } catch (e: Exception) {
                nuda.close()
                throw e
            }
        }
    }
}
