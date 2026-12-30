# Lights: WLED's page inside the app

Rewritten 2026-12-30. It describes what is built. Statements about the app were checked
against the code that day; what was not verified is listed in section 9.

## 1. Purpose

The lights are an ESP32 running WLED, a firmware that drives addressable LED strips and serves
its own web page to control them: colours, effects, presets, settings. The app shows that page
in place of the sample pads, so the operator sets the light from the screen that already plays
the music, without a browser beside it.

The app does not command the light. It displays WLED's interface and says whether the device
answers. Everything the light does is decided in WLED's page.

## 2. Hardware

What exists:

- a TP-Link TL-WR841N router (N300, 2.4 GHz), reserved for the lights and without internet;
- one ESP32 running WLED.

Not known: whether an LED strip is wired to the ESP32, and which WLED version it runs. Nothing
else is bought or planned.

## 3. The network

The laptop and the ESP32 are on the router's network, the ESP32 at an address the router
reserves for it, so that the app can be told one address that never changes. The procedure,
the addressing plan (`192.168.77.x`, WLED at `192.168.77.10`) and the case of a laptop that is
on the internet at the same time are in `docs/network-setup.md`.

## 4. What the app does

**Where.** The header has a control with four positions: Pads, Vote, Lights, Off. Lights
replaces the pads and only them; the playlists, the gauges and the mixer stay under it.

**Address.** A field takes the address of the ESP32 and a Connect button saves it. It accepts
an IPv4 address in numbers, with `:port` after it when the port is not 80, or a whole URL
pasted from a browser, from which the address is kept. A name such as `wled.local` is refused
with a message. An empty field removes the address.

**Status.** Once an address is saved, the app asks the device whether it is there, at once and
then every 3 seconds, for as long as the Lights screen is shown. The line next to the field
shows a green dot with the device's name, WLED's version and its Wi-Fi signal quality in
percent, or a red dot with the reason: no connection, no answer within 2 seconds, an HTTP
error, or "answers, but not as WLED" when another machine is at that address (the router's own
page, for instance).

**The page.** WLED's page appears as soon as the device has answered once. From then on it
stays, whatever the link does: WLED's interface reconnects by itself, and loading it again at
each short drop would throw away what the operator was doing in it. A reload button starts the
page again from nothing. Changing the address does the same. Leaving the Lights screen removes
the page; coming back loads it again.

**When the device is off.** Before it has ever answered, the screen shows a line of text in
place of the page: "Looking for WLED at ...", then "No WLED at ..." with the reason, and the
page comes by itself when the device answers. A lights failure is never a dialog and never
blocks the rest of the app.

**Height.** A bar under the lights is dragged to make them taller or smaller; with the bar
focused, the arrow keys do it in steps of 24 pixels. The lights are never smaller than 160
pixels, and never so tall that less than 320 pixels are left for what is under them. The
height is saved when the drag ends and is there at the next start (420 pixels the first time).

**Settings.** The address and the height are kept in `lights-settings.json` in the app's data
folder (`~/.config/bbf-sound-lights`). A missing or damaged file gives the defaults; a file
edited by hand is brought back to valid values when read.

## 5. Why it is built this way

**WLED's own page, not a remake of its controls.** WLED already has an interface for
everything it can do, kept up to date by its authors with each firmware release. Rebuilding
even a part of it in the app would be work to redo at each of those releases, for a worse
result. Showing the page costs one frame and follows WLED by itself.

**A frame with a short list of rights.** A page shown in a frame is another document, from
another machine. The frame's `sandbox` attribute lists what it may do, and the list is what
WLED's page needs: run its scripts, keep its own origin (without it WLED refuses to save
settings), submit forms, ask "are you sure?", download a backup file, open its help links.
What is withheld is navigating the window that holds it: nothing shown in the frame can
replace the app. Two more facts close the picture. The bridge to the main process
(`window.api`) exists in the app's own page only, not in the frame, which an end-to-end test
checks. A link the page opens in a new window is handed to the system browser. The app's
security policy allows frames from plain `http` addresses and nothing else from outside.

**The status is asked by the main process.** That same security policy lets the app's page
talk to the app itself and to nothing on the network. The page therefore asks the main
process, which makes the HTTP request (`GET /json/info`) and returns the answer or the reason
there is none. Two questions asked at the same moment share one request: an ESP32 serves
requests in parallel badly.

**An address, not a name.** A name has to be looked up before each connection by a service
(mDNS) that is not present on every machine. A show should not depend on it, so the app takes
the address reserved on the router.

## 6. Where the code is

- `src/renderer/src/ui/LightsScreen.tsx`: the address field, the status line, the frame.
- `src/renderer/src/ui/ResizablePane.tsx`: the height and its bar, shared with the vote.
- `src/main/lightsService.ts`: the settings file and the status question.
- `src/main/wledStatus.ts`: the HTTP request to WLED and the wording of its failures.
- `src/shared/lights/`: reading an address, validating the settings, recognising WLED's
  answer. Pure functions.
- `src/main/index.ts`, `src/preload/index.ts`: the three calls the page can make
  (`lights:getSettings`, `lights:setSettings`, `lights:getStatus`).

## 7. Tests

- Unit tests on the pure functions: addresses accepted and refused, settings brought back to
  valid values, an answer recognised as WLED's or not.
- `src/main/test/fakeWled.ts` is a stand-in for the device: an HTTP server on localhost that
  answers like WLED, or stays silent, or answers as something else. The status question and
  the service are tested against it with real connections.
- `LightsScreen.test.tsx` covers the screen's states with a simulated main process.
- `e2e/lights.spec.ts` runs the built app against the fake device: the page really appears in
  the frame, the frame cannot reach the app, the height is dragged and saved, a device that is
  off is a message. Only the built app can show whether the security policy and the sandbox
  let the page through, which is why this file exists.

None of these involves a real ESP32.

## 8. Safety

These two points depend on what is wired to the ESP32 and on what is chosen in WLED's page.
The app enforces neither.

- **Power of an LED strip.** On a 5 V strip each LED can draw about 60 mA at full white, so
  300 LEDs can ask for 18 A. The supply must be sized for the strip, WLED's current limiter
  set to the supply's rating, power injected at both ends of a long strip, and a fuse put on
  the 5 V line. The figure is the usual one for this kind of strip, not a measurement of
  yours: check the strip's data sheet before wiring.
- **Flashing light.** WLED has strobe and fast-flashing effects. Flashing light can trigger
  seizures in people with photosensitive epilepsy; the range usually given as most dangerous
  is roughly 3 to 30 flashes per second. This is general guidance, not legal advice for a
  venue. Keep such effects out of the presets used in a show, or announce them.

## 9. Not built, not decided, not verified

Not built and not decided: the app triggering the light by itself, for instance a preset
recalled when a vote opens, or a level shown on the strip. If it is wanted one day, WLED's
JSON API is the entry point (`POST /json/state` with `{"ps": n}` recalls preset `n`). Nothing
is designed for it.

Not verified:

- Nothing was run against the real ESP32. The behaviour of WLED's actual page inside the frame
  (saving settings, downloading a backup, opening help links) is the reason for each right in
  the sandbox list, and has only been exercised with the fake device's one-line page.
- WLED's version on the ESP32. The release list read on 2026-12-26 gave 16.1.0, dated
  2026-12-24, as the latest, with security fixes.
- WLED's page has no login by default: whoever is on the lights network can open it. The
  Wi-Fi password of that network is what protects it. WLED also offers a settings PIN and an
  update lock; neither has been looked at on this device.

## 10. Sources

- WLED JSON API (`/json/info`, `/json/state`): https://kno.wled.ge/interfaces/json-api/ (read
  2026-12-28)
- WLED releases: https://github.com/wled/WLED/releases (read 2026-12-26)
- Network procedure and its own sources: `docs/network-setup.md`
