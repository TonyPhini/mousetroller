# Il programma per il computer, versione 0.10.0

> **Con l'app per Android** (solo Linux) non serve il QR: si lancia una volta `./installa_linux.sh`, si abbina il tablet nelle impostazioni del Bluetooth e si apre l'app. Quello che segue vale per la pagina web, che dà gli stessi comandi a iPhone e Mac.

Il telefono (iPhone o Android) diventa touchpad, controller e telecomando del computer. **Niente app da installare:** sul computer gira un solo programma, che mostra un codice QR. Il telefono lo inquadra e apre la pagina nel browser. È lo stesso programma sul Legion (Pop!_OS) e sul MacBook Air.

## Accensione
- **Mac:** doppio clic su `Avvia_MouseTroller.command`, nella cartella principale. La prima volta macOS chiede il permesso: Impostazioni di Sistema → Privacy e sicurezza → Accessibilità → accendere **Terminale**. Finché manca, il programma lo scrive in rosso e il telefono mostra «manca il permesso» accanto al nome del computer; appena lo concedi, il programma si riaccende da solo (macOS applica il permesso solo ai programmi accesi dopo). Si spegne chiudendo la finestra.
- **Legion:** una volta sola `./installa_linux.sh` (senza sudo); da lì parte da solo a ogni accesso. Per rivedere il codice: `mousetroller codice`.
- **Mac e Legion insieme:** quando si conoscono basta inquadrare il QR di uno dei due: i tasti **MAC** e **LEGION** passano dall'uno all'altro. Il programma deve essere acceso su tutti e due: sul Legion parte da solo, sul Mac va aperto. Per aggiungere un altro computer: `mousetroller scheda` su uno, incollare la riga in `mousetroller aggiungi` sull'altro, e viceversa.
- Telefono e computer devono stare **sulla stessa rete** (stesso Wi-Fi, oppure il computer collegato all'hotspot del telefono). Si inquadra il codice con la Fotocamera.
- Per averla a tutto schermo come un'app (iPhone): Condividi → Aggiungi alla schermata Home.

**iPhone, schermo intero:** dentro Safari le barre restano sempre e col telefono sdraiato tolgono metà dello schermo. Meglio Condividi → «Aggiungi alla schermata Home» e aprirla dall'icona (la pagina lo ricorda una volta, al primo collegamento). Quando il programma sul PC viene aggiornato, la pagina rimasta aperta sul telefono si ricarica da sola.

## Cosa fa
- **Due computer, due tasti:** MAC e LEGION stanno sopra la tastiera, nel Mouse sopra il tasto sinistro, nella barra in alto se lo schermo è basso (Safari sdraiato), e sempre nel menu. Pieno = quello che stai comandando; il puntino è rosso finché lo cerca. Quello che lasci rilascia tutti i tasti. Se uno è spento lo cerca e si collega appena torna; intanto non scrive sull'altro. La pagina, una volta aperta, comanda il Legion anche se il Mac si spegne, e viceversa.
- **Trackpad**: tutto lo schermo è vetro, senza tasti; il telefono manda la posizione vera delle dita.
  - Tocco = clic; doppio tocco = doppio clic; tocco con due dita = tasto destro; con tre = clic centrale.
  - Doppio tocco e tieni = trascina; se il dito resta fermo un attimo diventa **Force Touch** (lo schermo si fa nero, «CERCA»). L'iPhone 14 Pro Max non sente la pressione: dove il telefono la sente basta premere forte.
  - Due dita: scorrimento con l'inerzia, pizzico, rotazione; doppio tocco con due dita = zoom intelligente.
  - Mac: tutto questo arriva come dal trackpad vero (provato sul Mac il 18/12 con una finestrella che registra i gesti); Force Touch = «Cerca» (Ctrl-Cmd-D). Tre o quattro dita = Mission Control e cambio di spazio con i tasti, perché i gesti del Dock su macOS 27 non si possono imitare.
  - Linux: il computer crea un touchpad vero e i gesti sono quelli di COSMIC. Senza tasti, **il clic col tocco va acceso in COSMIC** (Impostazioni → Touchpad → tocca per fare clic), se non lo è già. Il Force Touch su Linux non fa niente.
- **Tastiera** a tasti tondi, disegnata a pixel. Ce n'è **una per computer** e cambia da sola: il **Mac** ha le lettere nere e `fn ctrl opt cmd`; il **Legion** ha le lettere bianche e `Ctrl fn super Alt … AltGr Ctrl`, coi tasti del volume su F1–F3 e `stamp` (con `fn`: ins). La barra spaziatrice porta il nome del computer. Si apre da «Tastiera» nella barra in alto (Trackpad e Mouse), dal tasto sopra il destro nel Mouse, o dal menu.
  - Telefono sdraiato: tastiera intera a tutto schermo, disposizione italiana. Telefono in piedi: tastiera stretta in basso, col trackpad (o il mouse) che resta sopra.
  - `shift`, `ctrl`, `opt`/`Alt`, `cmd`/`super`, `AltGr` e `fn`: un tocco vale per il tasto dopo; tenuti premuti valgono finché li tieni; due tocchi rapidi li bloccano (puntino rosso) e un altro tocco li sblocca. Due tocchi su `shift` = tutte maiuscole; sul Legion due tocchi su `super` aprono il lanciatore.
  - `opt` sul Mac e `AltGr` sul Legion scrivono i segni in più: `ò` = @, `à` = #, `è` e `+` = [ ], `7 8 9 0` = { [ ] }, `e` e `5` = €. Con gli altri parte invece la scorciatoia (Cmd+C, Alt+Tab, Super+L…).
  - Tasti rossi: inizio, fine, pagina su, pagina giù. Cancella, frecce, spazio e pagina si ripetono se li tieni.
  - Fila in alto (sul Legion in un altro ordine, senza notte, che resta nel menu): trackpad, mouse, ultimo controller, finestre, cerca, tastiera del telefono, copia, incolla, play, muto, volume − e +, notte, chiudi. Con `fn` diventano F1–F12 (in piedi: `fn` e i numeri; F11 e F12 su `'` e `ì`).
  - La **faccina** apre la tastiera del telefono, per emoji, dettatura vocale e incolla dal telefono, con sopra la barra `ESC` `TAB` `CMD` `CTRL` `ALT` e frecce. `FINE` torna ai tasti tondi.
  - Linux: il programma legge la disposizione scelta in COSMIC. Con quella italiana escono tutti i caratteri della tastiera, accentate maiuscole, €, £, § e ° compresi; con le altre vale quella americana. Le emoji non passano.
- **Mouse**: superficie di scorrimento sopra e il mouse in basso, visto da sopra: **Sinistro** (da tenere premuto anche per trascinare), **Destro** e in mezzo la **rotella**, che si striscia per scorrere (con l'inerzia) e si tocca per il clic centrale.
- **Controller:** PS1, PS2, Xbox 360, NES, SNES, Nintendo 64, GameCube, Switch Pro. I tasti corrispondono per posizione (la ✕ della PS2 è la A dell'Xbox).
  - La levetta nasce dove poggi il pollice; due tocchi rapidi e tieni premuto = L3/R3. Senza levette (PS1, NES, SNES) tutta la metà sinistra fa da croce.
  - Linux: il computer vede un controller Xbox 360, che Steam, Proton ed emulatori conoscono già, con la vibrazione dei giochi.
  - Mac: macOS non permette di creare controller finti, quindi i tasti diventano tasti della tastiera, come li aspetta RetroArch: A, B, X, Y = Z, X, A, S; LB, RB = Q, W; grilletti = E, R; Select = Maiusc destro; Start = Invio; Guide = F1; L3, R3 = D, F; croce e levetta sinistra = frecce.
- **Telecomando** (si tiene in piedi): croce e OK, A = clic, B = tasto destro, Indietro, Home, Play, volume e muto. Nella zona **PUNTA** si striscia il dito, oppure, col giroscopio acceso, si tiene premuto e si muove il telefono come il telecomando della Wii.
- **Vibrazione:** su Android vera. Sull'iPhone Safari non vibra a comando: la pagina prova lo scatto dell'interruttore di iOS (un tocco leggero a ogni clic e al Force Touch); è da vedere sul telefono vero se si sente.

## Giroscopio
I browser lo danno solo alle pagine https. «Accendi giroscopio» → «Apri in https». Safari avvisa che il certificato non è verificato: l'ha fatto il computer stesso, va bene così. Si tocca «Mostra dettagli», poi in fondo «consultare il sito web» e «Vai al sito web». **Se l'avviso resta, si ricarica la pagina una volta.** Poi «Consenti». Nel simulatore Safari se lo ricordava anche dopo averlo chiuso; sul telefono vero è da vedere.

## Se va a scatti
Il programma da solo ci mette circa 5 ms: il resto è la rete, e il ritardo si legge in alto a destra. Il 26/12 nella rete di casa a 2,4 GHz anche il router rispondeva in 80–100 ms. Aiutano la rete a 5 GHz, se il router ce l'ha, o l'hotspot del telefono.

## Sicurezza
Chi comanda il puntatore comanda il computer. Per questo ogni pacchetto è cifrato e firmato con la chiave del codice QR. La chiave sta dopo il `#` del link e non viaggia mai in rete. Il link vale come una password: se finisce in giro, `mousetroller nuova-chiave`, poi si inquadra il codice nuovo. I due computer hanno ciascuno la chiave dell'altro (`~/.config/mousetroller/computer`, leggibile solo dal proprio utente): chi ha il link di uno comanda anche l'altro. Dopo `nuova-chiave` si rifà `scheda` e `aggiungi`.

## Cartelle e prove
- Questa cartella: il programma, in Rust; `pagina/` è la pagina del telefono, già dentro il programma.
  - `./prove.sh`: tutte le prove insieme, in meno di un minuto; `./prove.sh debug` usa la compilazione veloce mentre si lavora. Dentro ci sono `cargo test` (protocollo e gesti) e la pagina vera in Chrome con dita finte, contro il programma in modalità di prova: `prova_pagina.mjs` (trackpad, menu, telecomando, https), `prova_tastiera.mjs` (tastiera e mouse), `prova_controller.mjs`, `prova_computer.mjs` (due computer finti e il passaggio dall'uno all'altro). Il banco comune è `banco.mjs`; figure in `prove/`.
  - `node prova_mac.mjs`: un dito finto sul trackpad, poi il puntatore del telecomando spostato di 60 punti e riportato indietro (niente clic). `MT_PORTA=47830` per provarlo su una seconda copia senza disturbare quella accesa.
  - `python3 prova_legion.py`: prova completa su Linux con un telefono finto; touchpad e telecomando vengono catturati, quindi sul desktop non si muove niente.
  - `prova_app.mjs`: la pagina come sta nell'app, su un canale lento come il Bluetooth misurato sul Tab Active3. L'app vera si prova nell'emulatore con `android/prove/prova_pc.py`.
  - `dbus-run-session -- python3 prova_bluez.py`: su Linux, la consegna del canale Bluetooth con un BlueZ finto.
  - `python3 prova_tastiera_legion.py`: sul Legion, scrive tutti i caratteri sulla tastiera virtuale (catturata) e controlla con la libreria del desktop che escano uguali.

Caratteri Jersey 10 e VT323: licenza SIL OFL 1.1, testi in `pagina/`. I nomi delle console sono marchi dei rispettivi proprietari e indicano soltanto la disposizione dei tasti.
