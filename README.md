# Caddy

A personal golf caddy that runs in the phone's browser and installs to the home
screen (PWA). Phase 1: GPS yardages to the front, middle and back of the green,
a scorecard, and your club distances.

## What's in phase 1

- **Welcome**: a phone with no golf on it yet opens on a short tour of what the app
  does (`src/ui/Tour.tsx`), then four optional steps (`src/ui/Setup.tsx`): make it
  yours, your clubs, your past rounds and your course. Anyone with saved data never
  sees it. *Take the Tour* at the bottom of Courses & Settings shows the pages again.
- **Play**: start a round (pick the nines and tees), see live GPS distances to
  the back, middle and front of the green, tap anywhere on the satellite map for
  distance to that spot and from there to the green, and get a club suggestion
  from your bag. Enter score, putts, fairway and penalties per hole.
- **Map a hole**: OpenStreetMap only has the outline of Star Hill, so each hole is
  mapped in the app. Press ✎, pick Tee / Front / Middle / Back, then tap the photo
  or stand on the spot and press *Use GPS*. Middle is optional.
- **Practice spot (📍)**: drop a pretend position on the map to try the app at home.
- **Scorecard**: front/back nine card with score symbols, totals, to par, putts,
  fairways and greens in regulation. Past rounds are kept.
- **Bag**: carry distance per club, used for club advice.
- **Quick scoring**: on the green, or at the next tee, tap your score and then your
  putts and the app moves on by itself (with Undo). When every shot was tracked it
  only asks for the putts. A tee shot you forgot to track can be added from your next
  ball, and holes with no score are offered before you finish the round.
- **Big Numbers**: the *150* button in the map's menu swaps the map for the yardage,
  as large as the screen allows.
- **Penalties, tees and daylight**: *+ Penalty* beside the putts adds a stroke your
  tracked shots can't show. Standing on another hole's tee offers to go there. New
  Round shows sunset, and a round that looks like running out of light says so once
  on the tee (an estimate from your pace, worked out on the phone).
- **Caddy Log**: tap **Log** under the score on the map (or on the Caddy and
  Card tabs) to note what a shot really did next to what the caddy planned:
  one tap for Topped, Fat, Left, Short, Water and so on, plus how far it went
  and a note. A bad strike tied to a logged GPS shot keeps it out of that
  club's distance. The caddy reads the log back: habits with each club on the
  Caddy tab, "last time here" on each hole and in the Game Plan, and "What
  does my Caddy Log say?" in Ask your caddy.
- **Your group**: add the people you play with on New Round (or on the Card
  tab) and keep their scores hole by hole. Their scores never count in your
  stats or handicap.
- **Recap card**: a finished round's scorecard has *Share Recap Card*, a
  picture of your score, a dot per hole, stats, best shot and the group's
  scores, made on the phone to share or save.
- **Edit Round**: correct a finished round's scores, stats, group scores, logged
  shots, course, nines or tees (`src/state/roundEdit.ts`). Changes go to a draft
  first, a save can be undone, and the round as it was finished is always kept.
- **Safe restores**: a backup is checked before it's used, compared with what's
  on the phone, and a copy of the phone's data is kept so a restore can be undone.
  Damaged saved items are set aside, not erased (`src/platform/safetyCopy.ts`).
  *Share Course Maps Only* makes a file with maps and scorecards and nothing personal.
- **Courses**: edit pars and handicaps, rename nines, check OpenStreetMap for
  hole data (fills only holes you haven't mapped), units, imagery, and
  backup/restore to a file.

Your rounds, maps, bag, Caddy Log notes and your group's names and scores are
stored only on the phone (IndexedDB), and your
live position is never saved. The one exception is shot logging: when you tap
Log This Shot or Ball's Here, the spot you hit from, where the ball finished
and where you aimed are kept on the phone (and in backups you save), so the
caddy can learn your distances and misses. Rounds imported from 18Birdies, or from
any other .json file with golf rounds in it, keep only scores, round stats, course names and tracked shot positions; nothing
else in that file is read, and the file never leaves the phone. The app fetches satellite photos from Esri or USGS
(which see the map area you're viewing, not your GPS fix), and contacts
OpenStreetMap's servers only when you ask: finding a course's holes, a course
search (which sends your words and a box several hundred miles across around
where you are, or your home course when location is off), or Courses Near Me (which sends the area around you).

For plays-like distances (each can be switched off in Settings):

- **Open-Meteo** gets the course's location rounded to about 1 km, every 10
  minutes during a round, for wind and temperature.
- **USGS elevation** gets the tee, green and target spots it looks up (cached on
  the phone), and your own position rounded to about 10 m for the slope of the
  shot (kept in memory only).

Like any website, these services also see your IP address and that the request
comes from the app's web address.

## Develop

```sh
npm install
npm run dev      # local dev server
npm test         # unit tests
npm run build    # production build in dist/
```

## Hosting

Every push to `main` publishes to GitHub Pages at
https://jbatchelor38-ops.github.io/caddy-app/ (Settings > Pages > Source must be
"GitHub Actions").

## Structure

- `src/platform/` adapters for GPS, storage and screen wake lock. A Capacitor
  build swaps these for native plugins without touching the rest of the app.
- `src/geo/` distance and green front/back math (Turf).
- `src/domain/` types, scoring and club advice.
- `src/data/` the Star Hill scorecard and the OpenStreetMap importer.
- `src/ui/` screens.

## Talking back and forth

A question asked out loud starts a conversation: the answer is read out, then the app listens for a
follow-up. `domain/conversation.ts` decides whose turn it is, and `state/followUp.ts` works out what
"what if I lay up?" or "why?" means from the last answer. Every answer is worked out again by the same
rules as any other question, so Tournament Mode's limits hold and no old number is repeated. Listening
ends when you say so, go quiet, or aren't understood twice in a row.

### The natural voice

iPhones only share their older voices with web apps, so the caddy has its own:
Supertonic 3, run on the phone with ONNX Runtime Web. It's a one-time 160 MB
download in Courses & Settings, Caddy voice, kept in its own cache, and works
without signal. There are ten voices to pick from.

- `src/platform/natural/`: `pack.ts` (the download, each file checked),
  `natural.worker.ts` (words to sound), `natural.ts` (plays each sentence as
  soon as it's ready).
- It speaks words, not digits: `src/domain/spokenNumbers.ts` turns 178 into
  "one seventy-eight".
- If it's slow, can't play, or closed the app last time, the iPhone's own voice
  takes over, from the sentence it had reached.
- The model is under the Open RAIL-M license, whose use restrictions pass on to
  everyone who gets it: `public/voice/natural/NOTICE.txt`.

## Tournament Mode

`domain/tournament.ts` lists what a round marked `tournament` turns off (Rule 4.3a: club picks, lines
of play, slope, tips from today's round) and what stays on. `state/useCaddy.ts` strips the advice at
the source, so a new screen that reads from it can't show any. The app never says it's legal for a
competition, because a committee can ban distance devices altogether.

## Data sources

Before a public or paid release, three of these need settling: Esri World Imagery needs an ArcGIS
license or key; Open-Meteo's free service is for non-commercial use only; and Nominatim allows one
search a second across everyone using the app.

- Satellite photos: Esri World Imagery (default) or USGS imagery (public domain,
  US only). Esri's terms call for an ArcGIS account key for production use; to
  be settled before release.
- Course data: OpenStreetMap (ODbL) via the Overpass API, when available.
- Star Hill scorecard: public Lakes/Pines listing; check against the club card.
