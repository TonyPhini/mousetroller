#!/bin/bash
# Mac: doppio clic per accendere MouseTroller in una finestra di Terminale (si spegne chiudendola).
# La prima volta macOS chiede il permesso di Accessibilità per Terminale: senza, il puntatore non si muove.
cd "$(dirname "$0")/ricevitore" || exit 1
"$(command -v cargo || echo ~/.cargo/bin/cargo)" build --release --quiet || { read -rp "Compilazione non riuscita. Invio per chiudere."; exit 1; }
exec ./target/release/mousetroller
