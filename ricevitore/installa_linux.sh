#!/bin/bash
# Linux (Pop!_OS): compila MouseTroller, lo mette in ~/.local/bin e lo fa partire con la sessione grafica. Senza sudo.
# Per toglierlo: systemctl --user disable --now mousetroller
set -euo pipefail
cd "$(dirname "$0")"
[ -w /dev/uinput ] || { echo "/dev/uinput non è scrivibile: installa Sunshine o Steam (portano la regola udev) e rientra nella sessione."; exit 1; }
"$(command -v cargo || echo ~/.cargo/bin/cargo)" build --release
mkdir -p ~/.local/bin ~/.config/systemd/user
install -m 755 target/release/mousetroller ~/.local/bin/mousetroller
cat > ~/.config/systemd/user/mousetroller.service <<'U'
[Unit]
Description=MouseTroller, il tablet o il telefono come tastiera, touchpad, controller e telecomando
PartOf=graphical-session.target

[Service]
ExecStart=%h/.local/bin/mousetroller --servizio
Restart=on-failure
RestartSec=2

[Install]
WantedBy=graphical-session.target
U
systemctl --user daemon-reload
systemctl --user enable --now mousetroller
systemctl --user restart mousetroller
echo "Acceso e pronto ad ogni avvio. Ora abbina il tablet o il telefono a questo computer nelle impostazioni del Bluetooth e apri l'app."
echo "Senza app, dal browser: mousetroller codice mostra il QR da inquadrare."
