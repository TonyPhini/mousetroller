#!/usr/bin/env python3
"""TV finta via Bluetooth, per l'emulatore: cerca il tablet come fa «Aggiungi tastiera Bluetooth», si abbina, legge che tastiera è e scrive i tasti
che riceve. Passa dal Bluetooth simulato di Android Studio (netsim). Serve `pip install bumble`.

Uso: tv_finta_blu.py <nome del tablet> [nome della TV] [classe] [indirizzo]. Ogni riga di stdin è un ordine: «via» = la TV si spegne, «torna» = si
riaccende, «dimentica» = toglie il tablet dal suo elenco, «cerca» = lo cerca e si abbina.
"""
import asyncio, os, sys
from bumble import hid
from bumble.core import PhysicalTransport, UUID
from bumble.device import Device, DeviceConfiguration
from bumble.hci import Address
from bumble.pairing import PairingConfig, PairingDelegate
from bumble.sdp import Client as Sdp
from bumble.transport import open_transport

TABLET, NOME, CLASSE, INDIRIZZO = [*sys.argv[1:], *["", "[TV] Samsung 6 Series (49)", "08043C", "F0:F0:F0:49:64:70"][len(sys.argv) - 1:]]
def di(*x): print(*x, flush=True)


async def main():
    async with await open_transport("android-netsim") as radio:
        tv = Device.from_config_with_hci(DeviceConfiguration(name=NOME, address=Address(INDIRIZZO), class_of_device=int(CLASSE, 16), classic_enabled=True, le_enabled=False,
            keystore="JsonKeyStore:" + os.environ["CHIAVI"]), radio.source, radio.sink)
        tv.pairing_config_factory = lambda c: PairingConfig(sc=True, mitm=False, bonding=True, delegate=PairingDelegate(PairingDelegate.IoCapability.NO_OUTPUT_NO_INPUT))
        ospite = hid.Host(tv)
        ospite.on(ospite.EVENT_INTERRUPT_DATA, lambda p: di("TASTO", p[1], p[2:].hex()))
        ospite.on(ospite.EVENT_VIRTUAL_CABLE_UNPLUG, lambda: di("DIMENTICATA"))
        tv.on(tv.EVENT_CONNECTION, lambda c: (di("COLLEGATO", c.peer_address), c.on(c.EVENT_DISCONNECTION, lambda r: di("SCOLLEGATO", r))))
        await tv.power_on()
        await tv.set_discoverable(True); await tv.set_connectable(True)
        di("ACCESA")

        trovato = asyncio.get_running_loop().create_future()
        def visto(indirizzo, classe, dati, rssi):
            nome = dati.get(9) or dati.get(8) or b""
            nome = nome.decode() if isinstance(nome, bytes) else str(nome)
            di("VISTO", indirizzo, hex(classe), nome)
            if nome == TABLET and not trovato.done(): trovato.set_result(indirizzo)
        async def cerca():
            tv.on(tv.EVENT_INQUIRY_RESULT, visto)
            await tv.start_discovery()
            chi = await trovato
            await tv.stop_discovery()
            c = await tv.connect(chi, transport=PhysicalTransport.BR_EDR)
            await c.authenticate(); await c.encrypt()
            di("ABBINATO")
            s = Sdp(c); await s.connect()
            r = await s.search_attributes([UUID.from_16_bits(0x1124)], [(0, 0xFFFF)]); await s.disconnect()
            for a in (r[0] if r else []): 
                if a.id in (0x100, 0x202, 0x204, 0x206): di("SDP", hex(a.id), str(a.value).replace("\n", " ")[:400])
            await ospite.connect_control_channel(); await ospite.connect_interrupt_channel()
            di("TASTIERA PRONTA")
        ordini = asyncio.StreamReader()
        await asyncio.get_running_loop().connect_read_pipe(lambda: asyncio.StreamReaderProtocol(ordini), sys.stdin)
        while riga := (await ordini.readline()).decode().strip():
            if riga == "via":
                await tv.set_connectable(False); await tv.set_discoverable(False)
                if ospite.connection: await ospite.connection.disconnect()
            if riga == "torna": await tv.set_connectable(True)
            if riga == "cerca": compito = asyncio.create_task(cerca()); compito.add_done_callback(lambda t: t.exception() and di("ERRORE", repr(t.exception())))
            if riga == "dimentica": ospite.virtual_cable_unplug()
            di("FATTO", riga)

asyncio.run(main())
