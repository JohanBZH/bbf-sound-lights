# Lights: specification and decisions

Written 2026-12-26. Status: draft, waiting for the decisions in section 10.

This document specifies how the app drives lights, and lays out every choice that has to be
made before code is written. Where a fact comes from a source, the source is in section 12.
Where it is my inference or opinion, it says so.

How to use it: read sections 1 to 3 (the concepts and the one structural choice), tick one box
per decision in section 10, and tell me. Everything else follows from those ticks.

## 1. What this is for

Goal: the app that already plays the music, the samples, the vote and "Cible" also sets the
light, so that one operator runs the whole show from one screen.

In scope: choosing looks by hand, recalling them on show events (a vote being listened to, a
choice announced, a target reached, a sample fired), and showing a level on light (a gauge or a
pulse driven by the sound meter).

Out of scope for now: moving heads, timeline programming against a track, DMX input from a
console, more than one universe.

## 2. What exists

From `docs/hardware` (I do not know which items are already bought; tell me):

- 4 x Eurolite LED PARty Spot COB (item 42110201): one 15 W RGB COB LED each, 17.5 W, DMX in
  and out on 3-pin XLR, plus a USB port for a QuickDMX receiver.
- Eurolite QuickDMX wireless transmitter and receiver: a radio link that replaces one DMX cable.
- A computer and a remote touch screen.

From your messages: an ESP32 running WLED, on the local network of a TP-Link N300 router, which
is reserved for the lights.

From the project history: an early experiment sent per-pixel colours to WLED over UDP to draw a
VU meter on an LED strip. It was removed when the sound meter was rewritten, with the note that
WLED output would come back "fed from reports, not from the audio callback". The meter now
sends a 300 ms level ten times per second (added for "Cible"), which is exactly that feed.

Open point: the hardware list has DMX spots and no LED strip; the old experiment drove a strip
and no spots. Section 3 exists because these are two different kinds of light.

## 3. The concepts, and the one structural choice

### 3.1 DMX512 in five sentences

DMX512 is the standard that stage lights have spoken since the 1980s. A controller sends, about
40 times per second, a frame of up to 512 numbers from 0 to 255 over one cable; the frame is
called a universe and each number a channel. The cable goes from the controller to the first
fixture, from its output to the next one, and so on (a daisy chain). Each fixture is told a
start address and reads a few consecutive channels from there. What each channel means is fixed
by the fixture and its mode, and is printed in its manual: nothing is negotiated, and a fixture
never answers.

The decision that follows: the app needs a description of each fixture (its mode and start
address), because that is the only way to know which numbers to send.

### 3.2 Your spots

Verified in the manual. The spot has five modes; two are useful here.

| Mode                         | Ch 1   | Ch 2   | Ch 3 | Ch 4   | Ch 5             | Ch 6           | Ch 7              |
| ---------------------------- | ------ | ------ | ---- | ------ | ---------------- | -------------- | ----------------- |
| 5 channels (factory default) | red    | green  | blue | dimmer | strobe and sound |                |                   |
| 7 channels                   | dimmer | strobe | red  | green  | blue             | colour presets | internal programs |
| 3 channels                   | red    | green  | blue |        |                  |                |                   |

In 5-channel mode, channel 5 is: 0 nothing, 1 to 5 sound-controlled colours, 6 to 10 nothing,
11 to 255 strobe, faster as the value rises. In 7-channel mode the strobe (channel 2) is 0 to 9
off, 10 to 255 faster.

Consequences. Four spots in 5-channel mode use addresses 1, 6, 11 and 16: 20 channels of the 512. Channel 5 must be held at 0, or the spots start reacting to their own microphone. The mode
and the address are set on each spot (MENU until "DMX", ENTER, pick the mode, ENTER, pick the
address "d", ENTER); a dot flashes on the display when DMX arrives, which is the first thing to
look at when nothing lights up.

### 3.3 Wireless DMX

QuickDMX replaces one cable by a radio link in the 2.4 GHz band: DMX in at the transmitter, the
same DMX out at the receiver. It is not a network and the app never talks to it. Fact: it uses
the same band as the N300, the ESP32 and every phone in the room. The manufacturer says its
frequency hopping coexists with Wi-Fi; users report dropouts of one to five seconds in rooms
full of phones. I have no measurement for your venue. This is the main technical risk of the
whole lighting chain, and section 9 has the test that settles it.

To check on your side: whether your receiver is the XLR model (it feeds a chain of spots) or
the USB stick (it plugs into one spot; whether that spot then passes DMX on to the others is
not said in the manual).

### 3.4 WLED

WLED is firmware for the ESP32 that drives addressable LED strips: strips where each LED has
its own colour. It has a web interface, stored looks called presets, well over a hundred
built-in effects, and several ways to be controlled over the network. Current release: 16.1.0, dated
2026-12-24, which contains security fixes; whatever is on your ESP32, update it.

WLED thinks in pixels, DMX in fixtures. WLED can also output DMX through a small adapter chip
(MAX485), treating each DMX fixture as one pixel. Facts about that feature: it needs a special
build of the firmware (compiled with a flag, or a binary named with "_dmx" if the release
offers one, which I could not confirm for 16.x), the output pin is fixed to GPIO2, it handles
one universe and up to 15 channels per fixture, and each channel can be set to red, green,
blue, white, dimmer, always 0 or always 255. That is enough for your spots (5-channel mode:
red, green, blue, 255, 0). Opinion: it is a side feature whose documentation still speaks of
version 0.9.2, and reports from ESP32 users are mixed. It may work first time; it has to be
tried before anything is built on it.

### 3.5 The structural choice: what carries the light from the app to the spots

Three serious ways. All three end at the same QuickDMX transmitter (or a cable).

```
A  App --Wi-Fi (N300)--> ESP32 + WLED "DMX build" --MAX485--> QuickDMX --> spots
                                    \--> LED strip (optional, same ESP32)

B  App --USB--> USB-DMX interface --> QuickDMX --> spots
   App --Wi-Fi (N300)--> ESP32 + WLED --> LED strip (optional, separate)

C  App --Wi-Fi (N300), sACN or Art-Net--> ESP32 "DMX node" firmware --> QuickDMX --> spots
   App --same protocol--> ESP32 + WLED --> LED strip (optional; WLED accepts sACN and Art-Net)
```

|                                 | A: WLED does everything                                          | B: USB-DMX for the spots                                          | C: a standard lighting protocol                                                     |
| ------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Extra hardware                  | MAX485 module and an XLR socket, a few euros (not price-checked) | Enttec Open DMX USB, 55 to 70 EUR; FTDI-based clones 27 to 42 EUR | a second ESP32 (7 to 15 EUR) and a MAX485, or a commercial node (not price-checked) |
| Radio hops to the spots         | 2 (Wi-Fi, then QuickDMX)                                         | 1 (QuickDMX)                                                      | 2                                                                                   |
| What must work that is unproven | WLED's DMX build on your board                                   | precise serial timing from the PC                                 | a third-party firmware to pick and flash                                            |
| If the Wi-Fi drops              | spots keep their last look (WLED runs alone)                     | spots unaffected                                                  | spots freeze or go dark, depending on the node                                      |
| What you learn                  | UDP, a JSON API, flashing firmware, wiring a transceiver         | DMX at the wire level: break, start code, frame timing, in Rust   | the protocols real consoles speak; any lighting software could drive your rig       |
| What the app must contain       | one driver (WLED)                                                | two drivers if there is also a strip                              | one driver                                                                          |
| Reversible                      | yes                                                              | yes                                                               | yes                                                                                 |

Recommendation, medium confidence: start with A, because it is what you asked for, costs almost
nothing and is decided by one evening's bench test (section 9, test T2). If the WLED DMX build
misbehaves on your board, fall back to B, which is the most robust chain and the one I would
choose for a paid show: it removes Wi-Fi from the path to the spots. The assumption behind
"start with A" is that you already own the ESP32. C teaches the most about the lighting
industry and is the right destination if the rig grows, but it adds a firmware choice before
the first light turns on.

The design in section 6 keeps this choice reversible: the app computes colours per fixture and
hands them to a driver; A, B and C are three drivers behind the same interface.

## 4. The network on the N300

- The ESP32 joins the N300 over Wi-Fi (the ESP32 only does 2.4 GHz, which is what the N300
  offers). It gets a fixed address through the router's "DHCP > Address Reservation" page,
  keyed on its MAC address. The app is configured with that address. Automatic discovery
  (mDNS, `wled-xxxx.local`) is a convenience for later, not something a show should depend on.
- The computer joins the N300 by cable if it has an Ethernet port: one radio link fewer.
- The N300 has no internet. If the computer also needs internet during the show (for the web
  vote results, over a phone's connection), it will have two networks at once, and the N300
  will still announce itself as the way out to the internet. Symptom: the internet "stops
  working" when the lights network is plugged in. Fix: on the computer, give the lights
  interface a manual address with no gateway. This is worth doing once, calmly, before a show.
- Wi-Fi password on, WPA2, the N300's admin password changed. Nobody in the audience needs this
  network. WLED 16.1 added protection against malicious web pages; a WLED settings PIN and OTA
  lock can be set too.
- Channel: fixed (1, 6 or 11), 20 MHz wide, chosen at the venue after looking at what else is
  on air. It also leaves the rest of the band to QuickDMX.

## 5. Functional requirements

Each line is one requirement. "Later" marks what is not needed for a first working rig.

Setup

- LR1. A settings panel holds the rig: the driver and its address, and for each fixture a name,
  a DMX start address and a mode. Saved in the app's data folder like the other settings.
- LR2. A status readout shows whether the lights answer, and for WLED its version, name and
  signal quality. A lost link shows within 3 seconds and never blocks the rest of the app.
- LR3. A "test" action lights each fixture in turn (red, green, blue), to check addresses.

Manual control

- LR4. Blackout: one always-visible button, and a keyboard key. It wins over everything.
- LR5. Master brightness.
- LR6. A colour for all fixtures, or per fixture.
- LR7. Scenes: named looks (a colour per fixture, a brightness, an optional fade time).
  Create, rename, delete, recall with one click. A fade between two scenes.
- LR8. Later: strobe, with the limits of section 8.

Reacting to the show

- LR9. Cues: a table linking a show event to a scene. Events available from day one, because
  the app already produces them: vote listening, vote heard, choice, shared choice; target
  practice, countdown, recording, passed, missed; a given sample pad fired.
- LR10. Level on light: while "Cible" runs (or on demand), the 300 ms level drives the light.
  On spots: brightness, or a colour that changes when the level is inside the target. On a
  strip: the same gauge as on the screen, band included.
- LR11. Later: cues attached to a playlist track; control from the MIDI controller.

Behaviour when things go wrong

- LR12. The lights never stop the show: every failure is a notice and a status, never a dialog.
- LR13. If the app stops sending, the lights return by themselves to a defined rest look
  within 2 seconds (never stay frozen on a flash, never go black unless the rest look is black).
- LR14. On start, the app does not change the light until the operator does something.

## 6. Design

### 6.1 Two ways of commanding light

Recall: the app says "show look number 3" and the device does the rest. One small message, the
device keeps going alone, a lost packet costs nothing visible. This is right for scenes and cues.

Stream: the app sends every colour, 20 to 40 times per second. Needed when the light follows
something only the app knows (the sound level). The light is only as alive as the link.

The app needs both, and uses the stream only while something is actually moving.

### 6.2 Where the code lives

Same layout as the sound meter, for the same reasons.

- `src/shared/lights/`: pure functions, no I/O. Fixture profiles (the table of 3.2 as data),
  scene to DMX values, level to gauge colours, fades. Unit-tested without any hardware.
- `src/main/lightService.ts`: owns the connection. Network and serial ports are operating
  system resources, which the architecture puts in the main process (AD-1); it also keeps the
  page's security policy untouched, since the page itself never opens a connection.
- A `LightDriver` interface with one implementation per transport: `show(frame)` for a stream
  frame, `recall(look)`, `status()`, `close()`. Options A, B and C of section 3.5 are three
  implementations; the rest of the app cannot tell them apart.
- `src/renderer/src/store/lightsSlice.ts` and a `lightsController`: the controller watches the
  store (vote phase, target phase, pad fired) and turns changes into scene recalls, like
  `voteDisplayController` does for the audience screen.
- A panel next to Notes, Vote and Cible.

### 6.3 Talking to WLED (drivers A and the strip)

Recall and settings: HTTP POST to `http://<address>/json/state` with only the fields to change.
Examples: `{"on":true,"bri":128}`; `{"ps":3}` recalls preset 3; `{"seg":[{"id":0,"col":
[[255,80,0]]}],"tt":7}` sets a colour with a 700 ms fade (`tt` is in tenths of a second, for
this call only). `GET /json/info` gives the version, the LED count, the name and the signal
quality for LR2. Requests are sent one after another, never in parallel (the documentation
asks for it).

Stream: UDP datagrams to port 21324 (WLED's default, changeable in its settings).

```
byte 0   2          protocol "DRGB": colours for LED 0, 1, 2, ... in order
byte 1   2          seconds WLED waits after the last packet before returning to its own look
byte 2.. R G B      one triplet per LED, up to 490 LEDs per packet
```

Four spots are four LEDs: a packet of 14 bytes. Byte 1 is what implements LR13 for free: stop
sending, and two seconds later WLED is back on its preset. WLED applies its own brightness and
gamma to streamed colours. For strips longer than 490 LEDs, protocol 4 (DNRGB) adds a start
index. UDP gives no acknowledgement: the status readout comes from HTTP, not from the stream.

Scenes can be stored in the app (sent as colours) or in WLED (recalled by number). Decision L4.

### 6.4 Talking DMX directly (driver B)

A USB-DMX interface of the "Open DMX" kind is a serial port. A frame is: hold the line low for
at least 88 microseconds (the break), high for at least 8 (mark after break), then a start code
of 0, then the channels, at 250 000 bits per second, 8 data bits, 2 stop bits; repeat 30 to 40
times per second, forever, since fixtures go to their own fallback when frames stop. The timing
is the computer's job with this kind of interface, so the sender belongs in the Rust addon, on
its own thread, like the audio capture. The "Pro" kind of interface (about 170 to 180 EUR) does
the timing itself and takes a simple message; not needed for four spots.

### 6.5 Testing without hardware

- Unit tests on the pure functions (scene to channel values for each mode of the spot, fades,
  gauge mapping).
- A fake WLED inside the test suite: a UDP socket and a small HTTP server on localhost that
  record what they receive. The driver is tested against it, including the lost-link cases.
- The existing end-to-end suite gets one test with the fake WLED: firing a cue sends the
  expected packet.
- With hardware: the bench tests of section 9.

## 7. Data

```ts
interface FixtureProfile {
  id: string
  name: string
  modes: Record<string, ChannelRole[]>
}
type ChannelRole = 'red' | 'green' | 'blue' | 'dimmer' | 'zero' | 'full'

interface Fixture {
  id: string
  name: string
  profileId: string
  mode: string
  address: number
}
interface Rig {
  driver: 'wled' | 'usb-dmx' | 'sacn'
  host: string
  fixtures: Fixture[]
}

interface Scene {
  id: string
  name: string
  fadeMs: number
  brightness: number
  colours: Record<string /* fixture id */, [number, number, number]>
}
interface Cue {
  event: ShowEvent
  sceneId: string
}
```

One profile ships with the app (the PARty Spot COB, both useful modes). Adding another fixture
later means adding data, not code.

## 8. Safety

- Flashing light can trigger seizures in people with photosensitive epilepsy; the range usually
  given as most dangerous is roughly 3 to 30 flashes per second. This is general guidance, not
  legal advice for your venue. Proposal: no strobe in the first version; if added later, capped
  at 3 flashes per second by the app, never triggered by a cue without a deliberate setting,
  and announced to the public.
- Blackout (LR4) is the stop button and must be testable with the lights off-line.
- Mains: the spots are 17.5 W each with fixed Euro plugs; nothing to wire. An LED strip is a
  different matter: at 5 V a strip can draw up to about 60 mA per LED at full white, so 300
  LEDs can ask for 18 A. Use a supply sized for the strip, set WLED's current limiter to the
  supply's rating, inject power at both ends, and put a fuse on the 5 V line. Ask me before
  wiring one; I will go through it step by step.

## 9. Bench tests to run before building on any option

Each test answers one question with the smallest setup.

- T1, WLED reachable (needs the ESP32 and the N300 only). Reserve its address, open its page
  from the computer, run `curl -X POST -d '{"on":true,"bri":64}' http://<address>/json/state`.
  Pass: the built-in test LED or strip reacts and the reply is `{"success":true}`.
- T2, WLED DMX output (needs a MAX485 module and one spot, cabled, no radio). Flash the DMX
  build, wire the MAX485 to GPIO2, set the fixture map to red, green, blue, 255, 0, put the
  spot in 5-channel mode at address 1. Pass: the dot on the spot flashes and a colour chosen in
  WLED shows on the spot. This decides between options A and B.
- T3, the radio link (transmitter, receiver, one spot). Same as T2 through QuickDMX. Pass: no
  visible difference from the cable.
- T4, coexistence. T3 running a slow colour fade, while a phone streams video over the N300 a
  metre away and three or four phones have Wi-Fi and Bluetooth on. Watch for ten minutes. Pass:
  no freeze, no flash of wrong colour. A failure here is the reason to cable the spots or to
  move the transmitter.
- T5, latency. A cue fired from the app, filmed with a phone at 60 frames per second together
  with the screen. Pass: under 150 ms, which reads as "at the same time".

## 10. Decisions

Tick one box per line. My recommendation is first and marked. "Confidence" is mine.

- **L1. What carries the light to the spots** (section 3.5)
  - [ ] A: WLED with DMX output, tried first with test T2 (recommended, medium confidence;
        assumes you own the ESP32)
  - [ ] B: a USB-DMX interface for the spots (55 to 70 EUR, or 27 to 42 EUR for a clone)
  - [ ] C: sACN or Art-Net to a DMX node
- **L2. Is there an LED strip in the first version?**
  - [ ] No, spots only (recommended: nothing to buy, nothing to wire)
  - [ ] Yes, driven by the same WLED (strip, supply and small parts: roughly 50 to 100 EUR,
        from price snapshots, to be re-checked when buying)
- **L3. Spot mode**
  - [ ] 5 channels, the factory default: red, green, blue, dimmer, strobe (recommended: nothing
        to change on the spots but the address)
  - [ ] 7 channels (adds the spots' built-in colour presets and programs, which the app does
        not need)
- **L4. Where scenes live**
  - [ ] In the app, sent as colours (recommended: one place to edit, saved with the rest,
        works with any driver)
  - [ ] In WLED as presets, recalled by number (keeps working with the app closed; ties the
        scenes to WLED and to option A)
- **L5. First version scope**
  - [ ] Setup, status, blackout, brightness, colour, scenes, cues on vote and Cible events
        (recommended)
  - [ ] The above plus the level on light (LR10)
  - [ ] Manual control only, cues later
- **L6. Strobe**
  - [ ] Not in the first version (recommended)
  - [ ] Yes, capped at 3 flashes per second
- **L7. Rest look when the app is silent** (LR13)
  - [ ] A dim warm white (recommended: the stage is never dark by accident)
  - [ ] Black
  - [ ] The last scene recalled

Questions only you can answer:

1. Which of these do you already own: the ESP32, a MAX485 module, an LED strip, the QuickDMX
   pair, the four spots?
2. Is your QuickDMX receiver the XLR box or the USB stick?
3. Does the computer have an Ethernet port, and will it need internet during the show?

## 11. Order of work once decided

1. Bench tests T1 and T2 (you, with me guiding; no app code).
2. Pure functions and the spot profile, with tests.
3. The driver for the chosen option, against the fake device.
4. Settings, status, blackout, brightness and colour.
5. Scenes, then cues.
6. Tests T3 to T5 on the real rig; level on light if chosen.

## 12. Sources

Read on 2026-12-26. Prices are retail snapshots found that day, not quotes.

- Spot manual, Eurolite LED PARty Spot COB, item 42110201, pages 24 and 28 to 31:
  https://r2.gear4music.com/media/90/902814/download_902814.pdf
- WLED releases (16.1.0 marked latest, 2026-12-24): https://github.com/wled/WLED/releases
- WLED JSON API: https://kno.wled.ge/interfaces/json-api/
- WLED realtime UDP: https://kno.wled.ge/interfaces/udp-realtime/
- WLED DMX output: https://kno.wled.ge/interfaces/dmx-output/
- QuickDMX specifications and user reports: https://www.thomann.de/gr/eurolite_quickdmx_wireless_bundle.htm
- TP-Link address reservation: https://tp-link.com/lk/support/faq/182
- Enttec Open DMX USB price: https://musicstore.de/en_DE/EUR/Enttec-Open-DMX-USB-Interface-512-CH-DMX-USB-2-0/art-LIG0011945-000
- ESP32 DevKitC price: https://www.mouser.fr/en/ProductDetail/356-ESP32-DEVKITC32E

Not verified: whether a ready-made DMX build exists for WLED 16.x; the price of MAX485 modules,
XLR parts, commercial Art-Net nodes and the QuickDMX pair; the DMX frame timings of section
6.4, which I give from memory of the standard and will check against it before writing driver B.
