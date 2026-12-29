package io.github.tonyphini.mousetroller

import android.annotation.SuppressLint
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothManager
import android.content.Context
import java.io.Closeable
import java.io.DataInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID

/** Un collegamento col computer: messaggi con due byte di lunghezza davanti. */
class Canale(entrata: InputStream, private val uscita: OutputStream, private val presa: Closeable) : Closeable {
    private val entrata = DataInputStream(entrata.buffered(4096))

    fun leggi(): ByteArray = ByteArray(entrata.readUnsignedShort()).also { entrata.readFully(it) }

    /** Una scrittura sola: il messaggio parte intero, in un pacchetto. */
    @Synchronized fun manda(m: ByteArray) {
        require(m.size <= 0xFFFF) { "messaggio troppo lungo" }
        val b = ByteArray(m.size + 2)
        b[0] = (m.size shr 8).toByte(); b[1] = m.size.toByte()
        m.copyInto(b, 2)
        uscita.write(b)
        uscita.flush()
    }

    override fun close() { try { presa.close() } catch (_: IOException) { } }

    companion object {
        /** Il servizio del programma sul computer (bluetooth.rs). */
        val COMPUTER: UUID = UUID.fromString("6d6f7573-6574-726f-6c6c-657200000002")

        /** Il primo computer abbinato su cui risponde MouseTroller. `tenta` riceve ogni presa prima che si colleghi: chiuderla annulla. */
        @SuppressLint("MissingPermission")   // chiesto prima da chi chiama
        fun bluetooth(c: Context, servizio: UUID, tenta: (Closeable) -> Unit): Canale {
            val radio = c.getSystemService(BluetoothManager::class.java)?.adapter ?: throw IOException("questo dispositivo non ha il Bluetooth")
            if (!radio.isEnabled) throw Spento()
            val computer = radio.bondedDevices.filter { it.bluetoothClass?.majorDeviceClass == BluetoothClass.Device.Major.COMPUTER }
            if (computer.isEmpty()) throw NienteAbbinato()
            var errore = IOException("nessuna risposta")
            for (d in computer) {
                val s = d.createRfcommSocketToServiceRecord(servizio)
                tenta(s)
                try {
                    s.connect()
                    return Canale(s.inputStream, s.outputStream, s)
                } catch (e: IOException) {
                    errore = IOException("${d.name}: ${e.message}")
                    s.close()
                }
            }
            throw errore
        }

        /** Solo per le prove. */
        fun wifi(indirizzo: String, porta: Int): Canale {
            val s = Socket()
            try {
                s.tcpNoDelay = true
                s.connect(InetSocketAddress(indirizzo, porta), 4000)
                return Canale(s.getInputStream(), s.getOutputStream(), s)
            } catch (e: IOException) {
                s.close()
                throw e
            }
        }
    }
}

class Spento : IOException("il Bluetooth è spento")
class NienteAbbinato : IOException("nessun computer abbinato")
