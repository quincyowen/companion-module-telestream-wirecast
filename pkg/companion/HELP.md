## Wirecast (Telestream)

Controls Wirecast on a Mac. Wirecast has no network API, so this module talks to a small **Wirecast Bridge** app that runs on the Mac where Wirecast is installed and drives Wirecast through its built-in AppleScript support.

### Set up the bridge (once, on the Wirecast Mac)

1. Open **Wirecast-Bridge.dmg** and drag **Wirecast Bridge** into **Applications** (the window shows these steps too). It needs macOS 14.2 or newer; Node.js is built in.
2. Open it from Applications. If macOS won't open it, go to **System Settings > Privacy & Security**, scroll down and click **Open Anyway** (once). Its icon appears in the menu bar (no Dock icon). Choose **Start at Login** when it asks.
3. Open Wirecast with your document. The menu-bar menu lists each macOS permission and marks any that are missing; choose a missing one to allow it:
   - **Control Wirecast** and **System Events** (macOS asks the first time; click OK)
   - **Accessibility**, for the NDI and transition buttons
   - **System Audio Recording Only** (under Screen & System Audio Recording), for the audio meter
4. To use Companion on another computer, choose **Allow Other Computers…**, keep or type a token, and enter that token in the module settings.

The menu also has **Open Log** and **Restart Bridge**. The command-line setup (`bridge/` folder with `install-launchd.sh`) still works; the app offers to replace it if it finds it.

### Module settings

- **Bridge address / port**: `127.0.0.1` and `7390` if Companion runs on the Wirecast Mac; otherwise the Mac's IP address.
- **Token**: the same token you gave the installer (leave blank if none).
- **Wait between refreshes**: 250 ms by default. Buttons you press change at once; this sets how quickly changes made inside Wirecast itself show up. Each refresh takes about 0.3 s.

### Actions

Take shot live, set shot to preview, Go (whole document or one layer), Auto Live, select transition (Cut, Smooth, ... as listed in your Wirecast), toggle between two transitions (e.g. Cut / Smooth), transition speed, streaming and recording start/stop/toggle, NDI output start/stop/toggle, save snapshot, playlist next/previous, mute monitor audio to speaker.

Shots can be picked from a list or addressed by layer and name (name mode accepts variables).

### Audio meter

Feedback **Program audio meter** draws a level bar on the button edge you choose (same look as the Mackie DL32R module: green up to -18 dB, yellow up to -6 dB, red above, white peak-hold mark), in stereo or as one bar. Presets: **Audio > Program meter** and **Monitor mute toggle with program meter**. Variables `meter_program`, `meter_program_l`, `meter_program_r` hold whole dB (`-inf` for silence, `muted`, or `-` when unavailable); `meter_device` names the output being measured.

It measures the audio Wirecast plays to the Mac's **default output device**, whatever that is, and follows it if the default changes. Nothing is routed or muted. Because this is Wirecast's monitor feed, it stops while monitor audio is muted to the speaker; the bar then shows an amber track and the variables say `muted`. Turn meters off with the **Audio meters** checkbox in the connection settings.

### Feedbacks and variables

Shot is live / in preview, Auto Live, monitor muted, NDI output on, transition selected, connected. Variables: document name, `layerN_live`, `layerN_preview`, `layerN_name`, auto live, `transition`, transition speed, `ndi_output` (yes/no/unknown).

### Good to know

- **Streaming and recording state is assumed.** Wirecast does not report these to scripts, so the buttons follow the last start/stop sent through the bridge. If you start streaming inside Wirecast itself, the button will not know.
- **NDI output state is real**, not assumed. It is read from Wirecast's Output > NDI™ Output menu, so it also follows changes made inside Wirecast. It works by menu scripting, so a Wirecast update that renames that menu could break it.
- **Transitions and speed are read from Wirecast's Switch menu** (menu scripting, same Accessibility permission as NDI). The checkmark there can lag a moment after a change, so the buttons catch up on the next poll.
- Keep one Wirecast document open. With several, the bridge uses the first unless you start it with `DOCUMENT="Name"`.
- Not an official Telestream integration.
