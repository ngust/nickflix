# NickFlix

A Netflix-style front end for Samsung Tizen TVs. It sits on top of **your**
Xtream Codes-compatible IPTV account (live TV, movies, series) and, optionally,
a home NAS (Twonky/DLNA) or a small buffering proxy. Plain ES5 JavaScript, no
framework, no build step beyond copying files.

NickFlix does **not** include, sell, or point to any streams or provider
logins. You must use your own **legal** IPTV subscription (and/or your own
NAS media). Using this app with an unauthorized service is not allowed.

## Demo

[![Watch the NickFlix demo video](docs/media/nickflix-demo-poster.png)](docs/media/nickflix-demo.mp4)

**[▶ Watch the demo video](docs/media/nickflix-demo.mp4)** (MP4, 1080p, 1 min 4 s, captions and music).
Click the thumbnail or the link to open it in GitHub's video player, or [download it](docs/media/nickflix-demo.mp4?raw=true).
The demo was recorded from app 4.16, so a few newer features (subtitles, the 300 themes, Re-curate and Settings › Curation) are not in it.

**Current versions:** TV app **4.22.0** · home buffering proxy nfproxy **4.19.4**. See [CHANGELOG.md](CHANGELOG.md).

## Screenshots

![Live TV guide](screenshots/live-guide.png)

| Channel list and now/next preview | In-player channel list |
|---|---|
| ![](screenshots/live-guide-channels.png) | ![](screenshots/player-list.png) |

![Player info banner](screenshots/player-banner.png)

| Pause bar with time left | Hold-to-seek, accelerating the longer you hold |
|---|---|
| ![](screenshots/pause-bar.png) | ![](screenshots/hold-seek.png) |

| Subtitles: CC button on the pause bar | Subtitles on (downloaded) |
|---|---|
| ![](screenshots/pause-cc-button.png) | ![](screenshots/pause-subtitles.png) |

![Movies](screenshots/movies.png)

![Title details](screenshots/details.png)

![Search, with the voice key](screenshots/search.png)

| Intro (neon) | Intro (stripes) |
|---|---|
| ![](screenshots/intro-neon.png) | ![](screenshots/intro-stripes.png) |

![Settings](screenshots/settings.png)

| Avatar picker | Scrubbing | Reconnecting |
|---|---|---|
| ![](screenshots/avatar-picker.png) | ![](screenshots/scrubbing.png) | ![](screenshots/reconnecting.png) |

![Avatar catalogue](screenshots/avatars-all.png)

## Features

- Profiles, avatars, My List, Continue Watching, and per-profile filters and taste
- **Movies and Shows curation:** 300 themes (including AI documentaries, AI fiction, world cinema and highly rated outliers), ranked per profile for what you are most likely to enjoy, rotated daily, plus the **Re-curate** button (also the BLUE remote key) for a completely new set of themes
- **Settings › Curation** (per profile): pin rows to the top for Movies and Shows separately, hide rows, choose the quick-filter buttons (Documentaries is optional), an **AI spotlight** switch for AI fiction and AI documentaries, and a typo-tolerant search with autocomplete and title counts
- **Live TV guide:** an **Upcoming** section first (7 days of events, major events on top, with a details pane and one-press tune), then Hockey, News, Sports and the rest; channel list and now/next/later preview, plus a simple in-player channel list
- **Subtitles:** tracks inside the video (and live captions), sidecar `.srt` files, and optional OpenSubtitles.com downloads through the home proxy; CC button on the pause bar, language choice and 8 text styles with a live preview
- Sports (NHL + live events), News, and a NAS "My Media" library
- Netflix-style pause bar (time left and end time) and hold-to-seek that speeds up the longer you hold
- Dead live channels hidden automatically (the home proxy checks them one at a time while nothing plays and re-checks at night)
- Terminal-style loading animation with the real buffer percent and the MB waiting at the home proxy
- Resilient playback: buffers, reconnect, optional home buffering proxy on a NAS (nfproxy 4.19.4 keeps the last title's header copies so pressing play again after a pause re-opens with one provider connection)
- Typo-tolerant search, recent searches, and TV voice input (Samsung IME / Voice Interaction)
- Several shuffled intro styles, plus an optional mini intro before a title
- Profile backup to the TV and, if you run the proxy, to the NAS

See [CHANGELOG.md](CHANGELOG.md) for the full version history (v1 through v4.22.0).

## Requirements

- A Samsung Tizen TV and [Tizen Studio](https://developer.tizen.org/) with the TV extensions
- **Your own** Samsung certificate profile (author + distributor) in Certificate Manager. Keep the `.p12` files and passwords out of this repo.
- **Your own legal IPTV subscription** on an Xtream Codes-compatible service. NickFlix will not work without credentials you provide, and it ships with none.

## Configure

```bash
mkdir -p private
cp app/js/config.example.js private/config.js
# Edit private/config.js: set server, username and password for your IPTV account.
# Optional: nasBase (Twonky/DLNA) and proxyUrls (home buffering proxy).
```

`private/` and `app/js/config.js` are gitignored. Never commit real credentials.
`tools/build.py` copies `private/config.js` into the package as `js/config.js`.

## Optional home buffering proxy

The TV can stream through `proxy/nfproxy.py` on a NAS on your LAN. The NAS is
then the only client of the IPTV provider, which helps with 1-connection
accounts and shaky providers. See [`proxy/README.md`](proxy/README.md) and
[`proxy/INSTALL.md`](proxy/INSTALL.md). In-place updates: [`proxy/DEPLOY.md`](proxy/DEPLOY.md).
Keeping it running across crashes and reboots: [`proxy/AUTOSTART.md`](proxy/AUTOSTART.md).

Turn it on later in the app under Settings › Playback › Home buffering proxy.

Subtitle downloads (optional): get a free API key at opensubtitles.com (API consumers page) and put it on the
NAS in `<proxy dir>/private/opensubtitles.key` (one line, `chmod 600`), or set `NF_OS_KEY`. The key stays on the NAS;
the TV only talks to the proxy. Details: [`proxy/README.md`](proxy/README.md#subtitles-419).
Do not port-forward the proxy off your LAN.

## Build

```bash
python3 tools/build.py            # -> dist/app/ and dist/nickflix.zip
                                  # (config.js and <access> origins injected)
```

## Sign and deploy (Windows, Tizen Studio CLI)

1. Install Tizen Studio + the TV extensions, then create a **Samsung** certificate
   profile in Certificate Manager (author + distributor).
2. Put the TV in Developer Mode (Apps → type 12345 → enter your PC's IP), then
   `sdb connect <tv-ip>`.
3. Package, install and launch:

```powershell
$env:NF_CERT_PROFILE = "my-samsung-profile"   # name of your certificate profile
$env:NF_TV_TARGET    = "QN65XXXXXX"           # as listed by `sdb devices`
powershell -ExecutionPolicy Bypass -File tools\deploy.ps1 -Zip dist\nickflix.zip
```

Reinstalling over the same Tizen application id keeps profiles (localStorage).
Uninstalling wipes them. Do not change the widget id in `app/config.xml` if you
are upgrading an existing install.

## Test locally

```bash
pip install playwright && python -m playwright install chromium   # or set CHROME=/path/to/chrome
python3 tools/build.py --config tests/config.test.js --out dist
python3 tools/mock.py &          # serves dist/app on http://127.0.0.1:8099 with a fake provider + NAS
python3 tests/tpb.py             # playback / reconnect / scrubbing (fake AVPlay)
python3 tests/tav.py             # avatar picker
tests/run_all.sh /tmp/nf_runall  # everything (builds, starts the mock + nfproxy, runs the suite)
```

## Architecture

`app/` is the Tizen web app (load order is the `<script>` order in `index.html`):

| File | Role |
|---|---|
| `js/config.js` | **Your** provider login + NAS address (not in git; copy `config.example.js`) |
| `js/core.js` | localStorage helpers, account, Xtream API (`player_api.php`), category loading |
| `js/intro.js` | Intro animation (6 shuffled styles, 4.17) + generated sound |
| `js/mini.js` | Mini intro before shows |
| `js/motor.js` | Motorsports rows, rally row, significance-ranked Live Events |
| `js/logos_idx.js`, `js/logos.js` | Channel-logo index and logo plates |
| `js/learn.js`, `js/wh.js` | Per-profile learning and watch history |
| `js/profiles.js`, `js/avatars.js` | Profiles; avatar catalogue (generated) |
| `js/ui.js` | DOM helpers, cards, toasts |
| `js/curated.js` | Curated rows (trending, new, top rated, for you) |
| `js/live.js`, `js/tvx.js`, `js/tvc.js` | TV hub, country pages, EPG, channel picker |
| `js/livetv418.js` | 4.18 Live TV guide (categories, channels, preview) and player list |
| `js/events420.js` | 4.20 Live TV "Upcoming" section: 7 days of sports, awards and news events from free public schedules + the guide, details pane, tune |
| `js/rank420.js` | 4.20 per-profile ranking of Movies / Shows rows and the Re-curate button |
| `js/curate300.js`, `js/themes300_data.js` | 4.19.1+ 300 curation themes (strict matcher, outliers, daily rotation) |
| `js/fav.js`, `js/coll.js` | Favourite categories and curated collections |
| `js/app.js` | Views, rows, focus/navigation, details page, base player |
| `js/sportslive.js` | Live now / Coming up sports rows (NHL + ESPN) |
| `js/nas_seed.js`, `js/nas.js` | My Media (Twonky JSON feed, title cleaning, Cinemeta matching) |
| `js/screens.js` | Settings, profile picker/editor, avatar picker, keys, boot |
| `js/player.js` | Playback: buffer profiles, pause-and-refill, step-down, reconnect, watchdog, format learning, home-proxy routing, diagnostics, Settings › Playback |
| `proxy/` | `nfproxy.py` home buffering proxy for a NAS (Docker / Container Station or native) |
| `js/scrub.js` | Netflix-style scrubbing and media-key registration; 4.17 timer-driven hold-to-seek ramp + pause bar |
| `js/livetv417.js` | 4.17 Live TV "Now on" dock, player info card, in-player channel list |
| `js/search417.js` | Typo-tolerant search ranking, recents, voice key (Samsung IME) + Voice Interaction hook |
| `js/picks.js` | Today's picks rows and the Surprise me slot machine |
| `js/taste.js` | Taste seed (default profile), people (cast/director) affinity, ratings store |
| `js/rate.js` | Rating buttons on the details page and the player Rate panel (▼ / GREEN) |
| `js/themes.js` | Rotating themed rows, Because you loved, More with a person, daily row shuffle |
| `js/quality.js` | Quality floor, dedupe, Indian / kids filters, Everything mode, category trim, vibe rows |
| `js/news.js` | News tiles + Live news now on the TV hub, Canada / US / World news pages |

Tools: `tools/build.py` (package), `tools/deploy.ps1` (sign + install with Tizen CLI), `tools/mock.py`
(local IPTV/NAS mock), `tools/mkav.py` / `tools/mkav2.py` / `tools/mkav3.py` (avatars), `tools/mkart.py` (logo/icon).
Tests (`tests/`) are Playwright scripts that drive the app in desktop Chrome against the mock, with a fake
`webapis.avplay` where needed.

## Notes

- AVPlay can only be exercised on a real TV; the tests use a scripted fake.
- Many IPTV accounts allow a single connection: don't test streams from a PC while the TV is playing.
- Avatar art, logo and intro are original; the font Anton is SIL OFL (see `tools/fonts`).

## License

[MIT](LICENSE) © 2026 Nicholas Gust.
