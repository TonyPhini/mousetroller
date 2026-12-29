package io.github.tonyphini.mousetroller

/** Un tasto come lo manda una tastiera: codice HID della pagina «tastiera», con i modificatori, oppure della pagina multimediale. */
class Tasto(val codice: Int, val modi: Int = 0, val media: Boolean = false)

/**
 * Che cosa mandare a ogni marca di TV per ogni tasto del telecomando (i nomi sono quelli delle TV Samsung in rete). Fonti: per Samsung la
 * tabella «Hidden key mapping» di developer.samsung.com; per le altre, e per l'accensione, le prove su apparecchi veri pubblicate da
 * Unfolded Circle (unfoldedcircle.github.io/core-api, «BT Device Test Reports»).
 */
object TastiTv {
    private fun t(codice: Int, modi: Int = 0) = Tasto(codice, modi)
    private fun m(codice: Int) = Tasto(codice, media = true)

    private val base = mapOf("KEY_UP" to t(0x52), "KEY_DOWN" to t(0x51), "KEY_LEFT" to t(0x50), "KEY_RIGHT" to t(0x4F), "KEY_ENTER" to t(0x28), "KEY_PLUS100" to t(0x2D),
        "KEY_0" to t(0x27)) + (1..9).associate { "KEY_$it" to t(0x1D + it) }
    private val media = mapOf("KEY_POWER" to m(0x30), "KEY_PLAY" to m(0xB0), "KEY_PAUSE" to m(0xB1), "KEY_FF" to m(0xB3), "KEY_REWIND" to m(0xB4), "KEY_INFO" to m(0x60), "KEY_PRECH" to m(0x83))

    private val samsung = base + media + mapOf("KEY_RETURN" to t(0x29), "KEY_EXIT" to m(0x94), "KEY_MENU" to t(0, 8),
        "KEY_RED" to t(0x3A), "KEY_GREEN" to t(0x3B), "KEY_YELLOW" to t(0x3C), "KEY_CYAN" to t(0x3D), "KEY_HOME" to t(0x3E), "KEY_SOURCE" to t(0x3F), "KEY_GUIDE" to t(0x40),
        "KEY_MUTE" to t(0x41), "KEY_VOLDOWN" to t(0x42), "KEY_VOLUP" to t(0x43), "KEY_CHDOWN" to t(0x44), "KEY_CHUP" to t(0x45))
    /** Google TV, Android TV, Fire TV: i codici multimediali standard. È anche il tentativo per le marche che non conosciamo. */
    private val google = base + media + mapOf("KEY_RETURN" to m(0x224), "KEY_EXIT" to m(0x46), "KEY_MENU" to m(0x40), "KEY_HOME" to m(0x223), "KEY_SOURCE" to m(0x89), "KEY_GUIDE" to m(0x8D),
        "KEY_RED" to m(0x69), "KEY_GREEN" to m(0x6A), "KEY_YELLOW" to m(0x6C), "KEY_CYAN" to m(0x6B),
        "KEY_MUTE" to m(0xE2), "KEY_VOLDOWN" to m(0xEA), "KEY_VOLUP" to m(0xE9), "KEY_CHDOWN" to m(0x9D), "KEY_CHUP" to m(0x9C))
    /** Le LG non leggono i codici multimediali: solo tasti di tastiera, quindi qualcuno manca. */
    private val lg = base + mapOf("KEY_POWER" to t(0x66), "KEY_RETURN" to t(0x29), "KEY_HOME" to t(0, 8), "KEY_PAUSE" to t(0x48),
        "KEY_MUTE" to t(0x7F), "KEY_VOLUP" to t(0x80), "KEY_VOLDOWN" to t(0x81), "KEY_CHUP" to t(0x4B), "KEY_CHDOWN" to t(0x4E))
    private val apple = google + mapOf("KEY_RETURN" to m(0x46), "KEY_HOME" to m(0x40), "KEY_EXIT" to m(0x40))

    fun di(marca: String, tasto: String) = when (marca) { "samsung" -> samsung; "lg" -> lg; "apple" -> apple; else -> google }[tasto]

    // ------------------------------------------------------------ scrivere

    /** A coppie, senza e con Maiusc, come su una tastiera inglese (US). */
    private const val SEGNI = "-_=+[{]}\\|;:'\"`~,<.>/?  "
    private val CODICI = intArrayOf(0x2D, 0x2E, 0x2F, 0x30, 0x31, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x2C)
    private const val SOPRA_LE_CIFRE = "!@#$%^&*()"

    fun lettera(x: Char): Tasto? = when (x) {
        in 'a'..'z' -> t(4 + (x - 'a'))
        in 'A'..'Z' -> t(4 + (x - 'A'), 2)
        in '1'..'9' -> t(0x1E + (x - '1'))
        '0' -> t(0x27)
        else -> SEGNI.indexOf(x).takeIf { it >= 0 }?.let { t(CODICI[it / 2], if (it % 2 == 1) 2 else 0) } ?: SOPRA_LE_CIFRE.indexOf(x).takeIf { it >= 0 }?.let { t(0x1E + it, 2) }
    }
}
