#!/bin/sh
# Tutte le prove insieme, ognuna con la sua porta. `./prove.sh debug` usa la compilazione veloce, mentre si lavora.
cd "$(dirname "$0")" || exit 1
if [ "$1" = debug ]; then cargo build -q || exit 1; export MT_BIN=target/debug/mousetroller; else cargo build -q --release || exit 1; fi
cargo test -q --no-run || exit 1   # prima si compila tutto: sotto carico il collegamento cade e le prove mentono
T=$(mktemp -d)
cargo test -q > "$T/1_rust" 2>&1 & A=$!
node prova_pagina.mjs > "$T/2_pagina" 2>&1 & B=$!
node prova_tastiera.mjs > "$T/3_tastiera" 2>&1 & C=$!
node prova_controller.mjs > "$T/4_controller" 2>&1 & D=$!
node prova_computer.mjs > "$T/5_computer" 2>&1 & E=$!
node prova_app.mjs > "$T/6_app" 2>&1 & G=$!
bad=0
wait $A || bad=1; wait $B || bad=1; wait $C || bad=1; wait $D || bad=1; wait $E || bad=1; wait $G || bad=1
# da sola: apre quattro browser, e la prova dell'app misura i ritardi
node prova_tutti_i_tasti.mjs > "$T/7_tutti_i_tasti" 2>&1 || bad=1
for f in "$T"/*; do echo "== ${f##*_}"; grep -v '^ok ' "$f" | cut -c1-900; done
exit $bad
