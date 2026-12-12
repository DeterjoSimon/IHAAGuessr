# IHAA Guessr

A tiny GeoGuessr-style game for the IHAA campus, played on phones.
Teams see a picture (on the slideshow), tap where they think it was taken on the campus map,
and get 0–100 points per picture depending on how close they are.

- **Players:** `https://deterjosimon.github.io/IHAAGuessr/`
- **Game master:** `https://deterjosimon.github.io/IHAAGuessr/admin.html` (password in `js/config.js`)


biåp b
## How a game runs

0. Players open the site and wait until the game master presses **Start the game** on the admin page.
1. Players enter a **team name** and start.
2. For each picture they tap the map to drop a pin (tapping again moves it), then press **Confirm**.
   The numbers at the top show which pin they are on; they can go **Back** or tap any number to move an earlier pin.
3. The game master presses **End game & lock answers**. Every team's pins are locked in exactly as they are
   at that moment – also pins that were placed but not confirmed. Missing pins score 0.
4. The game master presses **Reveal answers**. Every phone shows the right answers (green), the team's own pins,
   the score per pin and the leaderboard. On the admin page, **Show → Pin N only** shows all teams' guesses for one
   picture (nice on a projector).
5. **Start a new game…** sends everybody back to the team-name screen and clears the old teams.

## Scoring

Euclidean distance on the map (1 map unit = 1 pixel of `docs/sketch.jpg`; an E-room is ~55 units wide):

- within `perfectRadius` (18) → **100**
- beyond `zeroRadius` (400) → **0**
- linear in between

Both numbers are in `js/config.js`.

## Setup

### 1. GitHub Pages
Repository → **Settings → Pages** → *Source: Deploy from a branch* → branch `main`, folder `/ (root)` → Save.
After a minute the site is live at the address above.

### 2. Shared game server (nothing to set up)
Phones and the admin page talk through HiveMQ's **free public MQTT server** (`broker.hivemq.com`) – no account needed.
Every game document (the game status, each team's pins, the locked results) is stored there as a *retained message*
on a private channel, `mqtt.topic` in `js/config.js`. Each phone also keeps a copy of its own pins and puts them back
if the server ever forgets them.

Good to know:
- It is a shared **test** server with no uptime guarantee. It is normally fine, but open the admin page and one phone
  a few minutes before the event to check that they connect (green dot top-right).
- Anybody who reads the page source can find the channel name, so this is not tamper-proof. For a campus game that's fine.
- To start completely fresh, change `mqtt.topic` to any other random text.
- Add `?demo` to the address (e.g. `admin.html?demo`) to test offline in one browser.

**Optional – Firebase instead:** if you want a server with an uptime guarantee and write rules, create a free
Firebase Realtime Database (Build → Realtime Database, rules from [`database.rules.json`](database.rules.json)),
and paste its web config into `js/config.js` as `firebase: { … }`. It is then used instead of the MQTT server.

### 3. Admin password
Change `adminPassword` in `js/config.js`. It is deliberately simple (visible in the page source).

### 4. Answer key
The 9 true locations are in `js/answers.js` (map coordinates = pixel coordinates in `docs/sketch.jpg`),
registered from [`docs/sketch-pins.jpg`](docs/sketch-pins.jpg). To change them, edit that file
or use the admin page: **Answer key → Edit on map**, tap the spots, **Save**.
The number of pictures is `pinCount` in `js/config.js`.
A key saved from the admin page is stored on the game server and wins over `answers.js`.
Tapping the admin map always shows the coordinates of the tapped spot.

## Files

| Path | What |
|---|---|
| `index.html`, `js/player.js` | Player app |
| `admin.html`, `js/admin.js` | Game master dashboard |
| `assets/campus.svg` | Clean, zoomable redraw of the sketch |
| `docs/sketch.jpg`, `docs/map-analysis.md` | Original drawing and its structural breakdown |
| `js/mapview.js` | Pan / pinch-zoom / tap map component |
| `js/store.js` | Data layer: public MQTT server (default), Firebase, or local demo storage |
| `js/scoring.js` | Distance scoring and leaderboard |
| `js/config.js`, `js/answers.js` | Settings and answer key |
| `database.rules.json` | Only for the optional Firebase setup |

## Run locally

```
python -m http.server 8765
```
Then open <http://localhost:8765/> (player) and <http://localhost:8765/admin.html> (admin) in two tabs.
Note that this uses the same game server as the live site; add `?demo` to both addresses to keep tests local.
