package io.github.tonyphini.mousetroller

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URL
import java.util.concurrent.Callable
import java.util.concurrent.Executors

class TvTrovata(val ip: String, val id: String, val nome: String, val modello: String, val mac: String) {
    fun json(): JSONObject = JSONObject().put("ip", ip).put("id", id).put("nome", nome).put("modello", modello)
}

/** La rete di casa. Se il Wi-Fi non porta a Internet Android usa la rete mobile: per questo ogni collegamento passa dal Wi-Fi in modo esplicito. */
class Rete(c: Context) {
    private val reti = c.getSystemService(ConnectivityManager::class.java)

    @Suppress("DEPRECATION")   // l'alternativa è tenere un ascoltatore sempre acceso, per la stessa risposta
    fun casa(): Network? = reti.allNetworks.firstOrNull { n ->
        reti.getNetworkCapabilities(n)?.let { it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || it.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) } == true
    }

    /** Chi è a quell'indirizzo, se è una TV Samsung accesa. */
    fun tv(ip: String): TvTrovata? {
        val rete = casa() ?: return null
        return try {
            val h = rete.openConnection(URL("http://$ip:8001/api/v2/")) as HttpURLConnection
            h.connectTimeout = 1500; h.readTimeout = 2500
            try {
                val d = JSONObject(h.inputStream.bufferedReader().use { it.readText() }).getJSONObject("device")
                if (d.optString("type") != "Samsung SmartTV") null
                else TvTrovata(ip, d.optString("id"), d.optString("name").removePrefix("[TV] ").ifEmpty { "TV" }, d.optString("modelName"), d.optString("wifiMac"))
            } finally { h.disconnect() }
        } catch (_: IOException) { null } catch (_: JSONException) { null }
    }

    /** Bussa a tutti gli indirizzi della rete: gli annunci automatici non passano da ogni router, e mai dall'hotspot di un telefono. */
    fun cerca(): List<TvTrovata> {
        val rete = casa() ?: return emptyList()
        val mio = reti.getLinkProperties(rete)?.linkAddresses?.firstOrNull { it.address is Inet4Address } ?: return emptyList()
        val io = numero(mio.address.address)
        val quanti = 1 shl (32 - mio.prefixLength.coerceIn(24, 30))
        val base = io and (quanti - 1).inv()
        val fili = Executors.newFixedThreadPool(64)
        try {
            return fili.invokeAll((1 until quanti - 1).map { base + it }.filter { it != io }.map { n ->
                Callable {
                    val ip = testo(n)
                    val aperta = try {
                        rete.socketFactory.createSocket().use { it.connect(InetSocketAddress(ip, 8001), 700) }
                        true
                    } catch (_: IOException) { false }
                    if (aperta) tv(ip) else null
                }
            }).mapNotNull { it.get() }
        } finally { fili.shutdown() }
    }

    /** «Pacchetto magico»: sveglia la TV in attesa, se la sua scheda di rete resta accesa. */
    fun sveglia(mac: String) {
        val m = mac.split(":", "-").mapNotNull { it.toIntOrNull(16)?.toByte() }
        val rete = casa()
        if (m.size != 6 || rete == null) return
        val b = ByteArray(6) { 0xFF.toByte() } + ByteArray(96) { m[it % 6] }
        val tutti = reti.getLinkProperties(rete)?.linkAddresses?.firstOrNull { it.address is Inet4Address }?.let {
            testo(numero(it.address.address) or ((1L shl (32 - it.prefixLength)) - 1).toInt())
        }
        DatagramSocket().use { s ->
            rete.bindSocket(s)
            s.broadcast = true
            for (a in listOfNotNull("255.255.255.255", tutti)) for (porta in intArrayOf(9, 7)) {
                try { s.send(DatagramPacket(b, b.size, InetAddress.getByName(a), porta)) } catch (_: IOException) { }
            }
        }
    }

    private fun numero(b: ByteArray) = b.fold(0) { n, x -> (n shl 8) or (x.toInt() and 0xFF) }
    private fun testo(n: Int) = listOf(24, 16, 8, 0).joinToString(".") { ((n shr it) and 0xFF).toString() }
}
