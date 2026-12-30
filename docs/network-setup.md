# Lights network: setting up the TL-WR841N

For a TP-Link TL-WR841N hardware version 9.3 (read on its label), an ESP32 running WLED 16.x,
and a laptop on Ubuntu.

**Where we are (2026-12-30).** Done on the real hardware, from the dev laptop: the cable
(section 3) and the connection profile (section 4). The router was found in its factory state
at `192.168.0.1`, the laptop received `192.168.0.100`, and the internet kept working over
Wi-Fi with the cable in. Sections 5 to 8 and 12 need only the router and the laptop.
Sections 9 to 11 wait for the ESP32. Menu names
and labels come from TP-Link's guide for hardware version 11, which has the same interface as
version 9, from GNOME's source and from WLED's source (section 14). A label that turns out
different on the real pages is corrected here as we meet it.

## 1. What you are building

A small network of its own, with no internet, that carries nothing but the lights.

```
                      TL-WR841N  192.168.77.1
                      WAN port: empty
                      Wi-Fi "bbf-lights"
                      /                  \
            cable (LAN port)           Wi-Fi 2.4 GHz
                    /                      \
   Laptop  192.168.77.1xx              ESP32 + WLED  192.168.77.10
   (also on the internet through
    another interface)
```

| What                       | Value                                 | Why                                                              |
| -------------------------- | ------------------------------------- | ---------------------------------------------------------------- |
| Router address             | `192.168.77.1`, mask `255.255.255.0`  | see "Why not keep 192.168.0.1" below                             |
| Addresses given out (DHCP) | `192.168.77.100` to `192.168.77.199`  | the router's default range, moved to the new network             |
| ESP32                      | `192.168.77.10`, reserved             | the app is told one address; it must never change                |
| Wi-Fi name                 | `bbf-lights` (your choice)            |                                                                  |
| Wi-Fi security             | WPA2-PSK, AES, a password of your own | nobody in the audience needs this network                        |
| Wi-Fi channel              | 1, 6 or 11, fixed, 20 MHz wide        | the three channels that do not overlap; chosen where it is quiet |

Three ideas carry the whole document. Each step below is one of them applied.

**A router is four machines in one box.** A switch (the four LAN ports), a Wi-Fi access point,
a DHCP server (it hands an address to whatever joins) and a gateway to the internet (the WAN
port). You use the first three. The fourth stays unplugged, and it is the one that causes the
only real difficulty: the router keeps telling every machine "send me your internet traffic"
although it has nowhere to send it (section 4).

**Why not keep 192.168.0.1.** On a show the laptop is on two networks at once: this one for
the lights, another one for the internet (the web vote). The laptop decides where a packet
goes by comparing its destination with the range of each network. If both networks use the
same range, that comparison has two answers and packets for WLED can leave by the wrong door.
Home boxes and phone hotspots nearly all use `192.168.0.x` or `192.168.1.x`. `192.168.77.x` is
a range nobody uses by default, so the question never comes up.

**Why a reserved address.** The app reaches WLED by its address. DHCP gives addresses out in
no fixed order, so without a reservation the ESP32 can get another one after a power cut, and
the Lights screen then says "No WLED at ...". A reservation tells the router: this device (by
its hardware address, the MAC) always gets this address.

## 2. Before you start

You need: the router and its power supply, one Ethernet cable, the laptop. For sections 9 to
11, the ESP32 powered on. Twenty to thirty minutes.

### 2.1 The router's web interface

Hardware version 9.3 has TP-Link's older interface: grey and green, with a menu on the left.
The paths below (**Network > LAN**, **DHCP > DHCP Settings**, and so on) are entries of that
menu. TP-Link publishes an emulator of the same interface, for version 11, to look at the
menus without touching anything:
https://emulator.tp-link.com/WR841N_ND(UN)_11.0_Simulator/Index.htm

### 2.2 Start from a known state

If the router has been used before and you are not sure of its settings or password, reset
it. With the router powered on, press and hold the `WPS/RESET` button on the back for about 8
seconds, until the LEDs all flash, then release and wait a minute for it to restart. A press
of under 5 seconds is WPS, not a reset.

After a reset the router is at its factory address with its factory password (section 5).

## 3. Cable the laptop to the router

1. Plug the router in. Leave the **WAN** port (blue, alone) empty, now and always.
2. Plug the Ethernet cable between the laptop and one of the four **LAN** ports (yellow).
3. Find the name of the laptop's Ethernet port:

   ```
   nmcli device status
   ```

   It is the first column of the line of type `ethernet` (on the dev laptop: `enp5s0`). It is
   called `<device>` below. Lines whose state is `unmanaged` are not it.

If the laptop has no Ethernet port: a USB Ethernet adapter (roughly 10 to 20 EUR, not
price-checked) is the answer for shows, see section 13. Without one, join the router's Wi-Fi
(name and password on its label) and apply the three settings of section 4 to that Wi-Fi
connection with `nmcli connection modify`.

## 4. A connection profile for the lights

**Device and profile.** NetworkManager, which runs the network on Ubuntu, keeps two things
apart. A device is the hardware: the Ethernet port. A connection profile is a named set of
settings: how to get an address, which DNS to use, whether this is a way out to the internet.
A device uses one profile at a time, and can have several to choose from.

That gives the decision of this section: the lights get a profile of their own, called
`lights-cable`, instead of changing the profile the port already has. Whatever the port is
used for otherwise keeps working as before (on the dev laptop the existing wired profile is
set to share a connection, which is not what the lights need), and the settings below stay
together under one name.

**What the profile must prevent.** When a laptop asks the router for an address, the router
answers with two more things: "I am your way out to the internet" (a default route) and "ask
me to resolve names" (a DNS server). Neither is true with an empty WAN port. The laptop would
then have two default routes, one over Wi-Fi and one over the cable, and pick the one with the
lowest number (metric). NetworkManager gives a cable 100 and Wi-Fi 600: the cable wins, and
every web page goes to a router that cannot deliver it. Symptom: the internet stops the moment
the lights cable is plugged in. There is no confirmed way to make this router stop announcing
itself, so the laptop is told not to listen, once per laptop.

Create the profile and switch the port to it:

```
nmcli connection add type ethernet ifname <device> con-name lights-cable \
  connection.autoconnect no \
  ipv4.method auto ipv4.never-default yes ipv4.ignore-auto-dns yes \
  ipv6.method disabled
nmcli connection up lights-cable
```

- `ipv4.method auto`: ask the router for an address (DHCP).
- `ipv4.never-default yes`: never use this connection as the way out to the internet.
- `ipv4.ignore-auto-dns yes`: ignore the DNS server it announces.
- `ipv6.method disabled`: WLED is reached over IPv4; this removes a second, parallel way for
  the same problem to appear.
- `connection.autoconnect no`: the port keeps coming up with its usual profile when a cable
  goes in, and the lights profile is chosen by hand with `nmcli connection up lights-cable`
  (or in **Settings > Network**, where both profiles are listed under the wired port). This is
  right for the dev laptop. On the show laptop, if the port serves nothing but the lights,
  leave this line out: the profile then comes up by itself when the cable is plugged in.

To go back to the port's usual profile: `nmcli connection up "<its name>"`, the name being the
one `nmcli connection show` lists for the Ethernet port. To remove the lights profile:
`nmcli connection delete lights-cable`.

Check:

```
ip -4 addr show dev <device>
ip -4 route
nmcli -f DHCP4.OPTION device show <device> | grep -w routers
```

The first shows the address the router gave: `192.168.0.1xx` on a router in its factory state.
The second must have exactly one line starting with `default`, and it must name your internet
interface (Wi-Fi), not `<device>`. The third gives the router's own address, most often
`192.168.0.1`; some units use `192.168.1.1`.

**If the router is at `192.168.1.1`** and the laptop's Wi-Fi is on a network that is also
`192.168.1.x`, you have right now the collision described in section 1. Turn the laptop's
Wi-Fi off until section 6 is done. The steps up to there need no internet.

One consequence to know: the name `tplinkwifi.net` printed in TP-Link's guides is resolved by
the router's own DNS, which the laptop now ignores. Use the router's address in numbers.

## 5. Log in to the router

1. In a browser, open `http://192.168.0.1` (or the address found in section 4).
2. Log in: the browser shows its own small dialog asking for a user name and a password.
   User name `admin`, password `admin`, both lower case.
3. Change the password now. Anyone who joins this Wi-Fi could otherwise change the router's
   settings with `admin` / `admin`. **System Tools > Password**: fill `Old User Name`
   (`admin`), `Old Password` (`admin`), `New User Name`, `New Password`, `Confirm Password`,
   then **Save**. At most 14 characters, no spaces.
4. Log in again with the new password.

## 6. Move the router to 192.168.77.1

1. Open **Network > LAN**.
2. Set `IP Address` to `192.168.77.1`. Leave `Subnet Mask` at `255.255.255.0`.
3. **Save**. The router warns that it will reboot ("Modification of LAN Settings will result
   in the rebooting of this device, OK?"): accept. Wait about a minute.
4. The laptop still holds an address from the old range, and the reboot made the port lose
   its link for a moment. A profile with `autoconnect no` does not come back by itself after
   that: the port returns to its usual profile. Put it back on the lights profile, which also
   asks for a new address:

   ```
   nmcli connection up lights-cable
   ip -4 addr show dev <device>
   ```

   The address must now start with `192.168.77.`.

5. Open `http://192.168.77.1` and log in. From now on this is the router's address.
6. If you turned the laptop's Wi-Fi off in section 4, turn it back on.

The range of addresses the router gives out follows by itself: the guide says the DHCP pool is
reconfigured when the new address is in another network. Section 7 checks it.

## 7. Check the DHCP server

1. Open **DHCP > DHCP Settings**.
2. Check, and correct if needed:
   - `DHCP Server`: **Enable**.
   - `Start IP Address`: `192.168.77.100`; `End IP Address`: `192.168.77.199`.
   - `Address Lease Time`: leave the default (120 minutes).
   - `Default Gateway`, `Default Domain`, `Primary DNS`, `Secondary DNS`: leave them as they
     are. They are marked optional, and what the router sends when they are emptied is not
     documented, which is why section 4 solves that on the laptop.
3. If you changed something: **Save**. The page then says the change needs a reboot; it can
   wait until section 10, which reboots anyway.

## 8. Set up the Wi-Fi

### 8.1 Pick a channel

2.4 GHz Wi-Fi has 13 channels in Europe, but each transmission is as wide as four of them, so
only 1, 6 and 11 do not overlap. A network on "Auto" can move at any time, and each move is a
short cut for the ESP32. Pick the quietest of the three and fix it. To see what is on air
where you are:

```
nmcli -f SSID,CHAN,SIGNAL device wifi list
```

Only channels 1 to 13 matter here (higher numbers are 5 GHz, which this router and the ESP32
do not use). At home the choice hardly matters. At a venue, run the command there and change
the channel if the one you fixed is crowded.

### 8.2 Name, channel, width

**Wireless > Wireless Settings**:

- `Wireless Network Name`: `bbf-lights`
- `Mode`: `11bgn mixed`
- `Channel Width`: `20MHz`
- `Channel`: the one chosen in 8.1
- `Enable Wireless Router Radio` and `Enable SSID Broadcast`: ticked
- **Save**

Why 20 MHz: the 40 MHz option doubles the speed by taking twice the air, which in a room full
of phones mostly doubles the collisions. The lights need a few kilobits per second.

### 8.3 Password

**Wireless > Wireless Security**. Select `WPA/WPA2 - Personal(Recommended)`, then `Version`:
`WPA2-PSK`, `Encryption`: `AES`, `Wireless Password`: your password (8 characters at least;
make it long, you type it twice in your life). **Save**.

### 8.4 Turn WPS off

WPS lets a device join with an 8-digit PIN instead of the password, and that PIN can be
guessed by trying. Nothing here needs it. Menu **WPS**: disable it (the page shows `WPS
Status`), and use `Disable PIN of this device`. The exact wording of the disable button is not
confirmed.

### 8.5 Check the Wi-Fi without the ESP32

A phone can stand in for the ESP32. Join `bbf-lights` from a phone with the new password (the
phone will say the network has no internet: that is the point). On the router, **DHCP > DHCP
Clients List** must show the phone with an address between `192.168.77.100` and
`192.168.77.199`. From the laptop, `ping -c 3 <that address>` must answer (some phones do not
answer pings; the line in the clients list is the proof that counts). This shows that the
Wi-Fi, the password and the DHCP server work before the ESP32 is there.

## 9. Put the ESP32 on the network

The ESP32 has to be told the name and password of `bbf-lights`. How you reach its settings
depends on where it is now.

**Case 1: it is on another network and you can open its page** (for instance on your home
box, at an address you know). Open that page from a machine on that network.

**Case 2: it is on no network, or on one that no longer exists.** WLED then opens its own
access point. On the laptop or a phone, join the Wi-Fi `WLED-AP`, password `wled1234`, and
open `http://4.3.2.1`. If `WLED-AP` does not appear, power the ESP32 off and on and wait 30
seconds: it normally opens the access point when it finds no network after starting. (Joining `WLED-AP` from the laptop takes its Wi-Fi away from the internet for those
few minutes. A phone is more comfortable.)

Then, in WLED:

1. Open the **Info** panel and write down the line **MAC address**. Step 10 needs it. It
   looks like `A1:B2:C3:D4:E5:F6`.
2. **Config** (the gear), **WiFi Setup**. The page is titled "WiFi & Network Settings".
3. In "Wireless network":
   - `Network name (SSID)`: `bbf-lights` (or press **Scan** and pick it)
   - `Network password`: the password of step 8.3
   - `Static IP (leave at 0.0.0.0 for DHCP)`: leave `0.0.0.0`. The router decides the address
     (step 10). Setting it here too would put the same decision in two places, and a mistake
     in this field makes the device unreachable until it is reset.
4. In "Configure Access Point", leave `AP opens` on "No connection after boot": if the ESP32
   ever fails to find `bbf-lights`, it opens `WLED-AP` again and you can get back in. Consider
   changing `AP password` from the default, since that access point would be open to anyone
   who knows `wled1234`.
5. **Save & Connect**. The ESP32 restarts and joins `bbf-lights`. Its old page stops
   answering: that is expected.

## 10. Give the ESP32 its reserved address

1. On the router (`http://192.168.77.1`), open **DHCP > DHCP Clients List** (**Refresh** if
   needed).
2. Find the line whose `MAC Address` is the one you wrote down. Its `Assigned IP` is where
   WLED is for now (something like `192.168.77.101`). If it is not in the list after a
   minute, the ESP32 did not join: see section 11.
3. Add the reservation: **DHCP > Address Reservation**, **Add New...**. `MAC Address`: the
   ESP32's, written with dashes (`A1-B2-C3-D4-E5-F6`). `Reserved IP Address`:
   `192.168.77.10`. `Status`: `Enabled`. **Save**.

   `192.168.77.10` is outside the range the router gives out by itself (100 to 199), so no
   other device can be handed it. TP-Link's own instructions allow any address of the network
   here. If your router refuses it, use `192.168.77.150` and replace `.10` by `.150` in the
   rest of this document.

4. Reboot the router: reservations only take effect after a reboot. **System Tools >
   Reboot**.
5. Power the ESP32 off and on. A device keeps the address it was given until it asks again,
   and a restart makes it ask.
6. On the laptop, renew its own address too: `nmcli connection up lights-cable`.

## 11. Check everything

From the laptop:

```
ping -c 3 192.168.77.10
```

Three replies: the ESP32 is on the network at its reserved address.

```
curl -s http://192.168.77.10/json/info | head -c 300
```

A line of JSON containing `"ver":"16.`: it is WLED that answers, and you can read its
version.

```
ip -4 route
ping -c 3 1.1.1.1
```

One `default` line, on the internet interface, and replies from the internet: both networks
work side by side.

Then open `http://192.168.77.10` in a browser, and finally the app: **Lights** in the selector at the top
(Pads / Vote / Lights / Off), type `192.168.77.10`, **Connect**. The status line should show the device's name, version and
signal quality, and WLED's page should appear under it.

If something fails:

| What you see                                            | Likely cause                                               | What to do                                                                                           |
| ------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Internet stops when the cable goes in                   | the port is not on the `lights-cable` profile              | `ip -4 route`: two `default` lines. `nmcli connection up lights-cable`                               |
| Router page does not open at `192.168.77.1`             | the laptop still has an old address                        | `nmcli connection up lights-cable`, then `ip -4 addr show dev <device>`                              |
| `tplinkwifi.net` does not open                          | expected after section 4                                   | use the address in numbers                                                                           |
| ESP32 absent from the clients list                      | wrong Wi-Fi name or password typed in WLED                 | it reopens `WLED-AP` after a failed start: redo section 9, case 2                                    |
| ESP32 in the list, but not at `.10`                     | reservation not active yet, or MAC mistyped                | compare the MAC character by character; reboot the router, then power-cycle the ESP32                |
| `ping` works, the page does not                         | another device has that address, or WLED is still starting | wait 20 seconds; check the clients list for two lines with the same address                          |
| App says "No WLED at 192.168.77.10 (no connection ...)" | the laptop is not on the lights network                    | `ping 192.168.77.10` from a terminal; if it fails, the problem is the network, not the app           |
| WLED's page opens but drops every few minutes           | weak signal or a crowded channel                           | the status line in the app shows the signal quality; move the router closer, or change channel (8.1) |

To start the ESP32 over when it is stuck on a network that no longer exists and shows no
`WLED-AP`: a button wired to GPIO 0, held more than 5 seconds, opens `WLED-AP`; held more than
10 seconds, it erases everything. Whether the BOOT button of your board counts as that button
is not confirmed.

## 12. Save the router's settings

Once it all works, keep a copy: a factory reset then costs two minutes instead of this whole
document.

**System Tools > Backup & Restore**, **Backup**. A `.bin` file is downloaded.

Keep the file out of the repository: it contains the Wi-Fi password.

## 13. On a show: the lights and the internet at the same time

The laptop needs two network interfaces, one per network. One Wi-Fi card can normally join
only one network at a time, so the two cannot both be Wi-Fi.

| Lights network      | Internet                             | Needs                                                                | Notes                                                               |
| ------------------- | ------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| cable to the router | Wi-Fi (phone hotspot or the venue's) | an Ethernet port, or a USB adapter (10 to 20 EUR, not price-checked) | recommended: one radio link fewer between the laptop and the lights |
| Wi-Fi `bbf-lights`  | phone by USB cable ("USB tethering") | a USB cable; an iPhone also needs extra packages                     | the phone then appears as a wired connection                        |

Section 4 is what makes either row work, and its settings belong to a connection profile, not
to the laptop as a whole. In the first row that profile is `lights-cable`. In the second it is
the Wi-Fi profile created when the laptop joined `bbf-lights`, to which the same three
settings are applied (`nmcli connection modify bbf-lights ipv4.never-default yes
ipv4.ignore-auto-dns yes ipv6.method disabled`). It has to be done on each laptop that will
run the lights, the show laptop included.

The order of checks before a show, from the laptop:

```
ip -4 route                    # one default line, on the internet interface
ping -c 3 192.168.77.10        # the lights
ping -c 3 1.1.1.1              # the internet
resolvectl status              # the DNS servers listed are the internet connection's
```

## 14. Sources, and what is not verified

Read on 2026-12-28.

- TL-WR841N V11 user guide (same interface as V9): https://static.tp-link.com/res/down/doc/TL-WR841N_V11_UG.pdf
- Where the hardware version is printed: https://www.tp-link.com/us/support/faq/46/
- Address reservation: https://www.tp-link.com/us/support/faq/182/
- GNOME Settings, manual network settings: https://help.gnome.org/users/gnome-help/stable/net-manual.html.en
- GNOME Settings 50, connection editor (labels): https://gitlab.gnome.org/GNOME/gnome-control-center/-/tree/gnome-50/panels/network/connection-editor
- NetworkManager settings: https://networkmanager.dev/docs/api/latest/nm-settings-nmcli.html
- NetworkManager default route metrics (Ethernet 100, Wi-Fi 600): https://github.com/NetworkManager/NetworkManager/blob/main/src/core/devices/nm-device.c
- WLED, getting started: https://kno.wled.ge/basics/getting-started/
- WLED 16.1.0 Wi-Fi settings page: https://github.com/wled/WLED/blob/v16.1.0/wled00/data/settings_wifi.htm
- WLED buttons: https://kno.wled.ge/features/macros/
- Android and iPhone USB tethering on Linux: https://wiki.archlinux.org/title/Android_tethering and https://wiki.archlinux.org/title/IPhone_tethering

Not verified:

- Nothing was run against the real ESP32 or the show laptop. What has been done on the real
  router is listed at the top of this document.
- The labels were read in the guide for hardware version 11, not in one for version 9.
- What the router's DHCP sends when "Default Gateway" is emptied or set to `0.0.0.0`, and
  whether any setting stops it from announcing itself. Section 4 does not depend on it.
- That a reserved address may sit outside the DHCP range: implied by TP-Link's instructions
  (they give `.2` to `.254` as valid), not stated.
- The exact text of the WPS disable button.
- The Settings labels were read in GNOME 50's source; Ubuntu's own help pages were
  unreachable, and Ubuntu sometimes changes a label.
- WLED's documentation gives two addresses for its access point page, `4.3.2.1` (getting
  started) and `192.168.4.1` (settings reference). `4.3.2.1` is the one in the firmware source
  read today; if it does not answer, try the other.
- That USB tethering shows up under "Wired" in Settings, and the package names an iPhone needs
  on Ubuntu 26.04.
