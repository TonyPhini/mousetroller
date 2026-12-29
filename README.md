<p align="center">
  <img src="docs/img/banner.png" alt="MouseTroller: keyboard, trackpad, mouse, gamepad and remote for your computer, drawn one pixel at a time" width="100%">
</p>

# MouseTroller

[![Android APK](https://img.shields.io/github/v/release/TonyPhini/mousetroller?include_prereleases&label=Android%20APK&color=e3001b)](https://github.com/TonyPhini/mousetroller/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](LICENSE)
![Works with Linux and macOS](https://img.shields.io/badge/computer-Linux%20·%20macOS-lightgrey.svg)

*English · [Italiano](README.it.md) · [Download the Android app](https://github.com/TonyPhini/mousetroller/releases)*

MouseTroller turns a tablet or a phone into the keyboard, trackpad, mouse, gamepad and remote of your
computer. A small Rust program on the computer creates real virtual devices, so the system and the
games see a touchpad, a keyboard and a controller, not a remote-desktop app.

> **Status, December 2026: changing course.** The version that does everything shown below is 0.6.0: the
> computer shows a QR code and the phone opens a web page. MouseTroller is now becoming a **native Android app
> that connects over Bluetooth**, with no QR code. The APK you can download today is a **remote for Samsung TVs**
> and a **Bluetooth and Wi-Fi delay test**. It does not control the computer yet.

## The keyboard

Round keys, Italian layout, one keyboard for each kind of computer: white letters for Linux, black for the Mac.

<p align="center">
  <img src="docs/img/keyboard-linux.png" alt="Linux keyboard: white letter keys, black modifiers, a red column on the right" width="49%">
  <img src="docs/img/keyboard-mac.png" alt="Mac keyboard: black letter keys, white modifiers with fn, ctrl, opt and cmd" width="49%">
</p>

## Everything else

<p align="center">
  <img src="docs/img/gamepad-1.png" alt="Gamepad with two offset sticks" width="32%">
  <img src="docs/img/gamepad-2.png" alt="Gamepad with two symmetrical sticks" width="32%">
  <img src="docs/img/gamepad-3.png" alt="Gamepad without sticks" width="32%">
</p>
<p align="center">
  <img src="docs/img/portrait.png" alt="Upright: trackpad above, compact keyboard below" width="23%">
  &nbsp;
  <img src="docs/img/remote.png" alt="Remote with arrows, OK, pointer area and volume" width="23%">
  &nbsp;
  <img src="docs/img/remote-night.png" alt="The remote in night mode, with inverted colours" width="23%">
  &nbsp;
  <img src="docs/img/tv.png" alt="TV remote: power, source, arrows, pointer area, volume, channels and coloured keys" width="23%">
</p>

| | What it does |
|---|---|
| **Trackpad** | The whole screen is glass. It sends the real position of every finger; on Linux the desktop's own gestures do the rest |
| **Keyboard** | Sticky and lockable modifiers, F1–F12, media keys, accented letters |
| **Mouse** | Two buttons and a wheel that scrolls with inertia |
| **Gamepad** | Eight layouts. Linux sees an Xbox 360 controller, with rumble; on the Mac the buttons become keys |
| **Remote** | Arrows, OK, volume, and a pointer you can aim with the gyroscope |
| **TV remote** | Android app only. Finds a Samsung TV on the Wi-Fi network and controls it directly, without the computer: keys, numbers, TV apps, text, pointer |
| **Two computers** | Two keys above the keyboard switch from one to the other |

The interface is in Italian for now.

## What works and what does not, yet

| | State |
|---|---|
| Computer program and web page (0.6.0) | Work on Linux (Pop!_OS, COSMIC) and macOS. Checked with automated tests and simulated fingers; not yet used daily on a real phone |
| TV remote in the Android app (0.8.1) | Tested on the Android emulator against a simulated TV; not yet on a real one. For Samsung TVs with network control, roughly 2016 and later |
| Bluetooth connection | Measured on a Galaxy Tab Active3, round trip: 55 ms for a key press. One message per finger movement clogs it (about 35 messages per second get through), so movements will be grouped |
| Keyboard, trackpad and gamepads in the Android app | Next step |

## Try it

### Android app: TV remote

Android 12 or later. Install the APK from the [releases](https://github.com/TonyPhini/mousetroller/releases), turn the TV on, connect the
tablet to the same Wi-Fi network and open the app. The first time, the TV asks for permission: choose **Allow**.
The app remembers the TV's certificate and refuses to connect if it changes.

### Android app: delay test

You also need a Linux computer with Bluetooth, BlueZ, `python3-dbus` and `python3-gi`.

1. On the computer: `python3 android/prova_ritardo/eco.py`
2. Pair the tablet with the computer from the usual Bluetooth settings.
3. In the app, tap the small window at the top, then **Prova del ritardo** and **COMINCIA**. Leave the tablet still for about a minute.

The results appear on the screen and are saved on the computer, in `android/prova_ritardo/risultati/`. Nothing is sent anywhere else.

### The full version, with the web page

You need [Rust](https://rustup.rs), and the phone on the same network as the computer.

- **Linux:** `ricevitore/installa_linux.sh`, no root. `/dev/uinput` must be writable: Steam and Sunshine install the rule for it.
- **macOS:** double-click `Avvia_MouseTroller.command`, then allow Terminal under Privacy & Security → Accessibility.

Scan the QR code with the phone's camera. The full guide, in Italian, is in [ricevitore/LEGGIMI.md](ricevitore/LEGGIMI.md).

## Security

Whoever controls the keyboard controls the computer. In 0.6.0 every message is encrypted and authenticated with
the key contained in the QR code: treat that link like a password. The encryption in the page is
written by hand and has not been reviewed by anyone else, so use it on networks you trust. Over Bluetooth only
paired devices will be able to connect.

## Build the app

JDK 17 and Android SDK 36, no external libraries:

```sh
cd android
./gradlew assembleDebug
```

| Folder | Contents |
|---|---|
| `ricevitore/` | The computer program, in Rust, with the web page inside |
| `android/` | The Android app, in Kotlin |
| `android/prova_ritardo/` | The echo program for the delay test |
| `android/prove/` | Emulator tests, with a simulated Samsung TV |

Issues and pull requests are welcome, in English or Italian.

## License

[MIT](LICENSE). The Jersey 10 and VT323 typefaces are under the SIL Open Font License 1.1, included next to the fonts.

Console, TV and product names belong to their owners and are used only to describe button layouts and compatibility.
MouseTroller is not affiliated with, or endorsed by, any of them.
