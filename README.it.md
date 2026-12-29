<p align="center">
  <img src="docs/img/banner.png" alt="MouseTroller: tastiera, trackpad, mouse, controller e telecomando per il computer, disegnati a pixel" width="100%">
</p>

# MouseTroller

[![APK per Android](https://img.shields.io/github/v/release/TonyPhini/mousetroller?include_prereleases&label=APK%20Android&color=e3001b)](https://github.com/TonyPhini/mousetroller/releases)
[![Licenza: MIT](https://img.shields.io/badge/licenza-MIT-black.svg)](LICENSE)
![Per Linux e macOS](https://img.shields.io/badge/computer-Linux%20·%20macOS-lightgrey.svg)

*[English](README.md) · Italiano · [Scarica l'app per Android](https://github.com/TonyPhini/mousetroller/releases)*

MouseTroller fa di un tablet o di un telefono la tastiera, il trackpad, il mouse, il controller e il
telecomando del computer. Un piccolo programma in Rust sul computer crea dispositivi virtuali veri: il sistema e i
giochi vedono un touchpad, una tastiera e un controller, non un programma di controllo remoto.

> **A che punto è, dicembre 2026.** Dalla 0.9.0 MouseTroller è un'**app per Android che si collega via Bluetooth**: si
> abbina il tablet al computer una volta, si apre l'app e si scrive. Niente QR e niente rete. L'app comanda i computer
> **Linux** e le TV Samsung. La pagina web delle versioni precedenti c'è ancora, per gli iPhone e per il Mac.

## La tastiera

Tasti tondi, disposizione italiana, una tastiera per ogni tipo di computer: lettere bianche per Linux, nere per il Mac.

<p align="center">
  <img src="docs/img/keyboard-linux.png" alt="Tastiera per Linux: lettere bianche, comandi neri, colonna rossa a destra" width="49%">
  <img src="docs/img/keyboard-mac.png" alt="Tastiera per il Mac: lettere nere, comandi bianchi con fn, ctrl, opt e cmd" width="49%">
</p>

## Tutto il resto

<p align="center">
  <img src="docs/img/gamepad-1.png" alt="Controller con le due levette sfalsate" width="32%">
  <img src="docs/img/gamepad-2.png" alt="Controller con le due levette simmetriche" width="32%">
  <img src="docs/img/gamepad-3.png" alt="Controller senza levette" width="32%">
</p>
<p align="center">
  <img src="docs/img/portrait.png" alt="In piedi: trackpad sopra e tastiera stretta sotto" width="23%">
  &nbsp;
  <img src="docs/img/remote.png" alt="Telecomando con frecce, OK, zona per puntare e volume" width="23%">
  &nbsp;
  <img src="docs/img/remote-night.png" alt="Il telecomando in modo notte, a colori invertiti" width="23%">
  &nbsp;
  <img src="docs/img/tv.png" alt="Telecomando della TV: accensione, ingresso, frecce, zona per puntare, volume, canali e tasti colorati" width="23%">
</p>

| | Che cosa fa |
|---|---|
| **Trackpad** | Tutto lo schermo è vetro. Manda la posizione vera di ogni dito; su Linux ai gesti pensa il desktop |
| **Tastiera** | Modificatori che restano premuti o si bloccano, F1–F12, tasti multimediali, lettere accentate |
| **Mouse** | Due tasti e una rotella che scorre con l'inerzia |
| **Controller** | Otto disposizioni. Linux vede un controller Xbox 360, con la vibrazione; sul Mac i tasti diventano tasti della tastiera |
| **Telecomando** | Frecce, OK, volume e un puntatore che si può muovere col giroscopio |
| **Telecomando della TV** | Solo nell'app. Trova una TV Samsung sul Wi-Fi e la comanda direttamente, senza il computer: tasti, numeri, app della TV, testo, puntatore |
| **Due computer** | Solo nella pagina web. Due tasti sopra la tastiera passano dall'uno all'altro |

## Che cosa funziona e che cosa no, per ora

| | Stato |
|---|---|
| App per Android via Bluetooth, con un computer Linux (0.9.0) | Nuova. Provata nell'emulatore su un collegamento simulato, lento come quello vero, e con BlueZ su Pop!_OS; non ancora usata su un tablet vero |
| Ritardo | Su un Galaxy Tab Active3 un tasto ci mette 55 ms fra andata e ritorno (misurato con la 0.7.0). Il Bluetooth porta solo 35 messaggi al secondo circa, quindi l'app raggruppa le posizioni delle dita e il computer le esegue al loro passo |
| App per Android con un Mac o con Windows | Non ancora. Per il Mac c'è la pagina web |
| Pagina web | Funziona con Linux (Pop!_OS, COSMIC) e macOS. Controllata con prove automatiche e dita simulate; non ancora usata tutti i giorni su un telefono vero |
| Telecomando della TV nell'app | Provato nell'emulatore di Android con una TV simulata, non ancora con una vera. Per le TV Samsung che si comandano in rete, all'incirca dal 2016 in poi |

## Per provarlo

### App per Android con un computer Linux

Servono Android 12 o successivo, un computer Linux col Bluetooth e [Rust](https://rustup.rs) per compilare il programma.

1. Sul computer: `ricevitore/installa_linux.sh`. Senza permessi di amministratore; parte da solo a ogni accesso. `/dev/uinput` dev'essere scrivibile: la regola la installano Steam e Sunshine.
2. Abbinare il tablet al computer dalle normali impostazioni del Bluetooth.
3. Installare l'APK dalla pagina delle [versioni](https://github.com/TonyPhini/mousetroller/releases), aprirlo e permettere **Dispositivi nelle vicinanze**. Compare la tastiera; tutto il resto è nel menu, toccando **MouseTroller** in alto a sinistra.

Anche il programma sul computer dev'essere la versione 0.9.0 o più nuova.

### App per Android: telecomando della TV

Accendere la TV, collegare il tablet alla stessa rete Wi-Fi e scegliere **TV** dal menu. La prima volta la TV chiede il permesso: scegliere **Consenti**.
L'app ricorda il certificato della TV e, se cambia, non si collega.

### La pagina web, senza l'app

Servono [Rust](https://rustup.rs) e il telefono sulla stessa rete del computer.

- **Linux:** `ricevitore/installa_linux.sh`, poi `mousetroller codice` per vedere il codice QR.
- **macOS:** doppio clic su `Avvia_MouseTroller.command`, poi permettere Terminale in Privacy e sicurezza → Accessibilità.

Si inquadra il codice QR con la fotocamera del telefono. La guida completa è in [ricevitore/LEGGIMI.md](ricevitore/LEGGIMI.md).

## Sicurezza

Chi comanda la tastiera comanda il computer. Via Bluetooth si collegano solo i dispositivi abbinati e il canale è cifrato:
si abbinano solo dispositivi di cui ci si fida, e quelli che non si usano più si tolgono. Nella pagina web ogni messaggio è cifrato e
autenticato con la chiave contenuta nel codice QR: quel link vale come una password. La cifratura della pagina è scritta a mano
e nessun altro l'ha controllata, quindi va usata su reti di cui ci si fida.

## Compilare l'app

JDK 17 e SDK di Android 36, nessuna libreria esterna:

```sh
cd android
./gradlew assembleDebug
```

| Cartella | Contenuto |
|---|---|
| `ricevitore/` | Il programma per il computer, in Rust, con dentro la pagina web |
| `android/` | L'app per Android, in Kotlin |
| `android/prove/` | Prove nell'emulatore, con un collegamento al computer e una TV Samsung simulati |

Segnalazioni e contributi sono benvenuti, in italiano o in inglese.

## Licenza

[MIT](LICENSE). I caratteri Jersey 10 e VT323 hanno la licenza SIL Open Font License 1.1, inclusa accanto ai file.

I nomi di console, TV e prodotti sono dei rispettivi proprietari e servono solo a descrivere la disposizione dei tasti e la compatibilità.
MouseTroller non è collegato a nessuno di loro né approvato da loro.
