# VUTTA RADIO — RJ / Presenter Broadcasting Manual

## 1. How live works

VUTTA RADIO uses Icecast's automatic fallback:

- You connect your encoder to the **live** mount. The instant you connect,
  every listener is moved from the AutoDJ rotation to your show.
- The instant you disconnect, every listener is moved back to AutoDJ.
  **No one has to touch anything.** If you drop for a moment, AutoDJ covers
  you and listeners return to your stream when you reconnect.

## 2. Connection settings

| Setting | Value |
|---|---|
| Server / Host | ask the administrator (the streaming server's hostname/IP) |
| Port | `8000` |
| Mount / Endpoint | `/live` |
| Protocol | Icecast (HTTP source) — **not** Shoutcast v1 |
| Username | `source` |
| Password | the **live broadcast password** (get it from the administrator; never share it) |
| Format | MP3, 128 kbps, 44.1 kHz, stereo (recommended) |
| Public | set "make public / yp listing" **off** |

## 3. Encoder setup — Butt (recommended, free)

1. Download Butt: https://danielnoethen.de/butt/
2. Settings → **Server**: Add → type `Icecast`, address + port + mount `/live`,
   user `source`, password (live password).
3. Settings → **Audio**: codec `MP3`, bitrate `128`, samplerate `44100`,
   channels `2`.
4. Settings → **Stream**: metadata — you can update title on connect (e.g.
   "Live with RJ …"). Tick "update song title from tag"? Leave off for speech.
5. Select your input device (microphone/mixer), set the mic gain so the meter
   peaks around −6 dB, then press **▶ (play)**. Status must turn green /
   show "connected".
6. Test: open the station website — the player should show your show as
   **LIVE** within ~20 seconds.

## 4. Encoder setup — Mixxx (if you mix music)

Options → Preferences → Live Broadcasting → type `Icecast 2`, host, port
`8000`, mount `/live`, username `source`, password, bitrate 128, format MP3.
Enable via Options → Live Broadcasting (or the mic/air button).

## 5. Studio checklist

- Wired internet or strong Wi-Fi; mobile hotspots drop the stream.
- Close heavy uploads/streaming on the same connection.
- Use headphones to avoid speaker feedback.
- Announce a fallback: if your connection dies mid-show, AutoDJ continues
  seamlessly — listeners hear music, not silence.
- End the show by stopping the encoder (not by pausing) so AutoDJ resumes
  immediately.

## 6. Metadata

Your encoder's "now playing" title appears in the website player. Set it to
your show name. Song titles during music segments can be typed in Butt's
metadata box (Settings → Stream → song).

## 7. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| "Authentication failed" | Wrong password or wrong username (must be `source`) |
| Connects but no audio | Wrong sample rate — set 44100 Hz; check input device |
| Stutters | Upload bandwidth too low — drop to 96 kbps; use wired internet |
| Listeners still hear AutoDJ | You connected to the wrong mount (must be `/live`) |
| "Mount busy" | Another source is connected — coordinate with the admin |

Never broadcast passwords in screenshots or chats with listeners.
