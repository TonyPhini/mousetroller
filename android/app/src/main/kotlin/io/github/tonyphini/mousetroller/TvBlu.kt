package io.github.tonyphini.mousetroller

import android.Manifest.permission.BLUETOOTH_CONNECT
import android.annotation.SuppressLint
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothHidDevice
import android.bluetooth.BluetoothHidDeviceAppSdpSettings
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.Context
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * Telecomando via Bluetooth, senza Wi-Fi: per la TV il tablet è una tastiera senza fili. Vale per ogni TV che accetta una tastiera Bluetooth;
 * quali codici capisce dipende dalla marca (vedi TastiTv). Si ricorda di tutte le TV abbinate e chiama a turno finché una risponde.
 * Quello che una tastiera non ha (l'elenco delle app, il puntatore) da qui non si può fare. Tutto gira su un filo solo.
 */
@SuppressLint("MissingPermission")   // si controlla in `controlla`, prima di toccare il Bluetooth
class TvBlu(private val c: Context, private val dice: (JSONObject) -> Unit) : Telecomando {
    private class Nota(val indirizzo: String, val nome: String, val marca: String)

    private val memoria = c.getSharedPreferences("tv-blu", Context.MODE_PRIVATE)
    private val filo = Executors.newSingleThreadScheduledExecutor()
    private val radio get() = c.getSystemService(BluetoothManager::class.java)?.adapter
    private var giro: ScheduledFuture<*>? = null
    private var hid: BluetoothHidDevice? = null
    private var chiesto = false
    private var pronta = false          // Android ha accettato la nostra tastiera
    private var tv: BluetoothDevice? = null
    private var note = leggi()          // la prima è l'ultima usata
    private var nuova: String? = null   // marca della TV che si sta abbinando
    private var prova = 0
    private var stato = "cerco"

    override fun avvia() = fai { giro = giro ?: filo.scheduleWithFixedDelay({ protetto { controlla() } }, 0, 3, TimeUnit.SECONDS) }

    override fun pausa() = fai {
        giro?.cancel(false); giro = null
        lascia()
    }

    override fun chiedi(m: JSONObject) = fai {
        when (m.getString("cosa")) {
            "ciao" -> { nuova = null; racconta() }
            "tasto" -> tasto(m.getString("tasto"))
            "accendi" -> tasto("KEY_POWER")
            "scrivi" -> scrivi(m.getString("testo"))
            "riprova" -> { nuova = null; prova = 0; controlla() }
            "abbina" -> { nuova = m.getString("marca"); tv?.let { hid?.disconnect(it) }; tv = null; controlla() }
            "tipo" -> note.firstOrNull()?.let { ricorda(Nota(it.indirizzo, it.nome, m.getString("marca"))); racconta() }
        }
    }

    // ------------------------------------------------------------ collegamento

    private fun controlla() {
        val r = radio ?: return stato("blu-no")
        if (c.checkSelfPermission(BLUETOOTH_CONNECT) != PERMISSION_GRANTED) return stato("blu-permesso")
        if (!r.isEnabled) { lascia(); return stato("blu-spento") }
        if (tv != null) return
        val h = hid
        if (h == null) {
            if (!chiesto) { chiesto = r.getProfileProxy(c, servizio, BluetoothProfile.HID_DEVICE); if (!chiesto) stato("blu-no") }
            return
        }
        if (!pronta) { if (!h.registerApp(TASTIERA, null, null, filo, ascolto)) stato("blu-occupato"); return }
        // Una TV abbinata dalle impostazioni di Android vale lo stesso, anche se non ci ha ancora cercati
        val abbinate = r.bondedDevices.filter { d -> sembraTv(d) && note.none { it.indirizzo == d.address } }
        val quali = if (nuova != null) abbinate else note.map { r.getRemoteDevice(it.indirizzo) } + abbinate
        if (nuova != null) stato("attesa") else if (quali.isEmpty()) stato("abbina") else if (stato != "spenta") stato("cerco")
        if (quali.isNotEmpty()) h.connect(quali[prova++ % quali.size])
    }

    private fun sembraTv(d: BluetoothDevice) = d.bluetoothClass?.deviceClass in SCHERMI || NOMI.containsMatchIn(d.name.orEmpty())

    private val servizio = object : BluetoothProfile.ServiceListener {
        override fun onServiceConnected(p: Int, x: BluetoothProfile) = fai { hid = x as BluetoothHidDevice; if (giro == null) lascia() else controlla() }
        override fun onServiceDisconnected(p: Int) = fai { hid = null; chiesto = false; pronta = false; tv = null }
    }

    /** Chiamato sul nostro filo. */
    private val ascolto = object : BluetoothHidDevice.Callback() {
        override fun onAppStatusChanged(d: BluetoothDevice?, si: Boolean) {
            pronta = si
            if (si) protetto { controlla() } else tv = null
        }
        override fun onConnectionStateChanged(d: BluetoothDevice, s: Int) = protetto {
            Log.i("MouseTroller", "TV via Bluetooth: stato $s")
            val nota = note.firstOrNull { it.indirizzo == d.address }
            if (s == BluetoothProfile.STATE_CONNECTED) {
                // il computer è abbinato anche lui: i tasti della TV non devono finire lì
                val estraneo = d.bluetoothClass?.majorDeviceClass == BluetoothClass.Device.Major.COMPUTER || nota == null && nuova == null && !sembraTv(d)
                if (estraneo || tv != null && tv != d) hid?.disconnect(d)
                else {
                    val nome = d.name ?: "TV"
                    ricorda(Nota(d.address, nome, nuova ?: nota?.marca ?: if (nome.contains("samsung", true)) "samsung" else "google"))
                    tv = d; nuova = null; prova = 0
                    stato("collegata")
                }
            }
            if (s == BluetoothProfile.STATE_DISCONNECTED) {
                if (tv == d) { tv = null; if (giro != null) stato("cerco") } else if (tv == null && nuova == null && giro != null) stato("spenta")
            }
        }
        override fun onGetReport(d: BluetoothDevice, tipo: Byte, id: Byte, quanto: Int) {
            if (tipo == BluetoothHidDevice.REPORT_TYPE_INPUT) hid?.replyReport(d, tipo, id, ByteArray(if (id.toInt() == 2) 2 else 8))
            else hid?.reportError(d, BluetoothHidDevice.ERROR_RSP_UNSUPPORTED_REQ)
        }
        override fun onSetReport(d: BluetoothDevice, tipo: Byte, id: Byte, dati: ByteArray) { hid?.reportError(d, BluetoothHidDevice.ERROR_RSP_SUCCESS) }
        /** La TV ha dimenticato il tablet: va abbinata di nuovo. */
        override fun onVirtualCableUnplug(d: BluetoothDevice) { tv = null; note = note.filter { it.indirizzo != d.address }; salva() }
    }

    private fun lascia() {
        val h = hid
        if (h != null) {
            tv?.let { h.disconnect(it) }
            if (pronta) h.unregisterApp()
            radio?.closeProfileProxy(BluetoothProfile.HID_DEVICE, h)
        }
        hid = null; chiesto = false; pronta = false; tv = null
    }

    private fun leggi() = JSONArray(memoria.getString("note", "[]")).let { a -> (0 until a.length()).map { a.getJSONObject(it) }.map { Nota(it.getString("a"), it.getString("n"), it.getString("m")) } }
    private fun ricorda(n: Nota) { note = listOf(n) + note.filter { it.indirizzo != n.indirizzo }; salva() }
    private fun salva() = memoria.edit().putString("note", JSONArray(note.map { JSONObject().put("a", it.indirizzo).put("n", it.nome).put("m", it.marca) }).toString()).apply()

    // ------------------------------------------------------------ tasti

    private fun tasto(k: String) {
        if (tv == null) return
        batti(TastiTv.di(note.first().marca, k) ?: return dice(JSONObject().put("manca", true)))
    }

    /** Un tasto si preme e si lascia: se il collegamento cade a metà, è la TV che lo lascia. */
    private fun batti(t: Tasto) {
        val h = hid ?: return
        val d = tv ?: return
        val giu = if (t.media) byteArrayOf(t.codice.toByte(), (t.codice shr 8).toByte()) else ByteArray(8).also { it[0] = t.modi.toByte(); it[2] = t.codice.toByte() }
        val id = if (t.media) 2 else 1
        h.sendReport(d, id, giu)
        Thread.sleep(25)
        h.sendReport(d, id, ByteArray(giu.size))
        Thread.sleep(8)
    }

    /** Le vocali accentate perdono l'accento: una tastiera inglese non le ha. */
    private fun scrivi(testo: String) = Normalizer.normalize(testo, Normalizer.Form.NFD).forEach { x -> TastiTv.lettera(x)?.let { batti(it) } }

    // ------------------------------------------------------------ servizio

    private fun stato(s: String) { if (s != stato) { stato = s; racconta() } }
    private fun racconta() = dice(JSONObject().put("stato", stato).put("via", "blu").put("nome", note.firstOrNull()?.nome ?: "").put("marca", note.firstOrNull()?.marca ?: "")
        .put("io", if (c.checkSelfPermission(BLUETOOTH_CONNECT) == PERMISSION_GRANTED) radio?.name.orEmpty() else ""))
    private fun fai(cosa: () -> Unit) { filo.execute { protetto(cosa) } }
    /** Il permesso si può togliere mentre l'app è aperta: un'eccezione qui dentro fermerebbe il giro per sempre. */
    private fun protetto(cosa: () -> Unit) {
        try { cosa() } catch (e: SecurityException) { Log.w("MouseTroller", "TV via Bluetooth: $e"); stato("blu-permesso") }
    }

    private companion object {
        val SCHERMI = setOf(BluetoothClass.Device.AUDIO_VIDEO_VIDEO_DISPLAY_AND_LOUDSPEAKER, BluetoothClass.Device.AUDIO_VIDEO_VIDEO_MONITOR, BluetoothClass.Device.AUDIO_VIDEO_SET_TOP_BOX)
        val NOMI = Regex("""\bTV\b|BRAVIA|Chromecast|webOS|Shield""", RegexOption.IGNORE_CASE)

        /** Tastiera (rapporto 1: modificatori, un vuoto, sei tasti) e tasti multimediali (rapporto 2: un codice a 16 bit). */
        val TASTIERA = BluetoothHidDeviceAppSdpSettings("MouseTroller", "Telecomando", "MouseTroller", BluetoothHidDevice.SUBCLASS1_KEYBOARD,
            intArrayOf(
                0x05, 0x01, 0x09, 0x06, 0xA1, 0x01, 0x85, 0x01,
                0x05, 0x07, 0x19, 0xE0, 0x29, 0xE7, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x08, 0x81, 0x02,
                0x95, 0x01, 0x75, 0x08, 0x81, 0x01,
                0x95, 0x06, 0x75, 0x08, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x05, 0x07, 0x19, 0x00, 0x2A, 0xFF, 0x00, 0x81, 0x00, 0xC0,
                0x05, 0x0C, 0x09, 0x01, 0xA1, 0x01, 0x85, 0x02,
                0x15, 0x00, 0x26, 0xFF, 0x03, 0x19, 0x00, 0x2A, 0xFF, 0x03, 0x75, 0x10, 0x95, 0x01, 0x81, 0x00, 0xC0,
            ).map { it.toByte() }.toByteArray())
    }
}
