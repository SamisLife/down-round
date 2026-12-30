# Down Round

**Do things that don't brake.**

![Riding down 20th Street towards the bay](public/share-20th.jpg)

Ride a bike down a real San Francisco street in the browser, racing friends' ghosts. three.js, no install, no sign-up.

One hill, a Y Combinator parody on the real 20th Street, in five levels. Finish one and the email at the end opens the next.

```bash
npm install
npm run dev
```

Then open http://localhost:5173. For the production version: `npm run build`, then `npm start` (http://localhost:8787). Needs Node 24 or newer.

## Levels and headlines

1. **The Application**: your startup is a Reddit post. Take the orange arrow and it reaches the front page, the purple one and the comments turn on you. Posts and comments are in `src/world/reddit.ts`. Then jump Dropbox, Airbnb, Coinbase and DoorDash, then ride through the YC office on Demo Day.
2. **The Interview**: seven questions, each with two or three doors across the road. Ride through the right answer. Three wrong ones end the run. The questions are in `shared/questions.ts` (the first answer is the right one; the doors are shuffled each run).
3. **The Batch**: runaway Instacart carts, Docker whales loaded with containers, and a Twitch chat that covers the screen until you ride over MUTE CHAT.
4. **Series A**: thick fog, and two investors who come after you with term sheets. Green ones are good: the investor rides past and holds a line, and you go and get it. Red ones are bad: the investor comes to you, and you steer away, jump, or brake hard so that they overshoot. More sheets hang over the road. Each red signature costs 30% of the company; the third one ends the run, because the board replaces you. The terms are in `shared/terms.ts`, how investors behave (and how pushy they are, `PUSH`) in `shared/investors.ts`. The investors and their funds are invented. In a match everybody has two investors of their own, that nobody else sees, unless they look on after their own ride.
5. **IPO**: the same street at night, as a stock chart. Red candles rise and fall and end the run; green ones are ramps. Bears can be jumped or steered round, bulls charge past and turn off at the corner. Your partners drop back on the approach to the final ramp. You get the first jump over eight bears and through the seven metre opening bell. Miss it and you are public, but nobody heard. The level is `goingPublic` in `shared/course.ts` and `src/world/ipo.ts`; the animal models live in `src/world/animals.ts`; night itself (moonlight, lamps, windows, a bike light) is `src/world/night.ts` and applies to any course with `night` set. The tickers shown are those of real YC companies; no prices are given.

Each run draws a headline: nothing, Crypto winter (snow, less grip, coins stay down), Lunch rush (twice the Dashers), AI boom (worth ten times as much until the bubble pops) or Down round, the headline (start at half). Both are set in `shared/course.ts`: `course(meta, { level, news, seed })` returns what is on the road, and is the same for everyone in a live room. `src/world/startups.ts` builds level 1 and swaps levels in place, `src/world/levels.ts` builds what the others add. `fog` on a course sets how thick the fog is. Every level has its own leaderboard, pace ghost and goals. Progress is kept on the device; a challenge link or a live room opens its level for anyone.

## The hill

Score is a valuation: it starts at $500K and doubles every 600 points up to $10 billion; from there it grows more and more slowly, so that a great ride ends in the hundreds of billions (`src/place.ts`). Ramen Profitable is $10M, Unicorn $1B, Decacorn $10B. The leaderboard still goes by time. Everything on the road is listed in `shared/course.ts`; how it looks is in `src/world/startups.ts`.

Two YC partners ride with you, drawn at random each run from the list in `src/partners.ts`. On the road they use the same animated body and vented helmet as the player, with their own colours and names on the jerseys. The portraits are sculpted in code from descriptions of hair, glasses, facial hair and clothing. They are full riders with the same physics (`shared/pack.ts`), they keep near you and never aim for you. Bump one and you both wobble. If they ride into you, you keep your run. To add or remove someone, edit the list; nothing else refers to them. In live rooms there are no partners.

One fall ends the run: nothing is saved, you start again from the top, and a partner emails you about it. There is a set of letters for each thing you can hit (partner, Dasher, parked car, wall, bridge railing, office wall, pole, tree, desk, coin, investors, cart, whale, bear, bull, red candle), for three wrong answers, for three bad term sheets, and for a bad landing. They are in `FALLS` in `src/place.ts` and always say they are a parody. The notification and the email look like Gmail (`ping`, `inbox` and `letter` in `src/ui.ts`), so that anyone knows at a glance what they are looking at. `Sim.why` says what it was. In a live room a fall puts you out of that race.

Once you are down, your time and valuation stand over the replay, beside the email (`mark` in `src/ui.ts`), with a badge for a new best and the rider just above you on the leaderboard. Best times and valuations are kept on the device. "Challenge a friend" opens a menu with a link to your ghost.

A challenge link has its own picture for chat apps and social networks: a backflip on that level, with the rider's name, time and valuation over it (`server/card.ts`, at `/card/ID.jpg`). The backgrounds and the letters are made by `tools/bake-cards.mjs`, so the server needs no fonts. If the ride is gone, the link shows the picture of the game itself.

### With friends

"Race your friends" on the title opens a room and gives you a link. You can ride about while they arrive, and the one who opened the room starts the match once somebody is there. A match is all five levels in a row, and the highest valuation at the IPO wins. The rules are in `shared/match.ts`, the server side in `server/rooms.ts`:

- You wait at the start line. Your name changes in the list as you type it; the others see it after Enter or a click elsewhere.
- At the end everybody stands on one stage, and the winner rings the opening bell (`src/world/podium.ts`).
- Your valuation carries over from level to level, and the IPO counts double.
- Everything on the road pays by how fast you are going and by who gets there first (`pay`): plain at 34 mph, up to 1.3 times that when faster, and 5% less for every second you come after the first rider at that spot, down to half. Going past somebody who was ahead of you pays too, once per level and friend. Getting down first is worth 1500 points, for the others 1200 less 40 for every second.
- A fall costs a fifth of what you made on that level (at least 400 points) and about three seconds. Then you ride on.
- Time stops for nobody. In a hidden tab, or on a page that hangs, the bike rolls on with nobody at the bars (`unattended` in `src/game.ts`).
- Whoever is down, or comes in half-way, rides along behind a friend who is still on the road (`look` in `src/game.ts`).
- Once the first rider is down, the others have a minute. The next level starts when everybody is ready, or after 17 seconds.
- Whoever loses the connection or loads the page again keeps their seat for 20 seconds. Whoever comes in half-way starts level with the last.
- AI boom and Down round, the headline, are left out: they change what a dollar is worth. So are the two partners. The investors on level 4 do come, but each rider has their own: they are only news to somebody who is watching that rider.
- Friends are solid. Lean on one and you both wobble; do it hard and they go down, or into whatever they were next to, and it says who did it (`brush` and `push` in `shared/physics.ts`). Riding into the back of somebody is your own fall. Nobody can be pushed off in the first four seconds, nor in the first four after getting up. Side by side a friend is drawn where they are now, not where the last news had them (`lead` in `src/rider-view.ts`), so that both of you see the same push.
- In a match the host picks Easy, Medium or Hard for everybody, in the lobby or before a rematch. Alone the street is always Medium. Hard has more traffic, one new trick on every level and a storm: rain, floods, crosswinds, earthquakes and asteroids, in the same places for everybody ([shared/storm.ts](shared/storm.ts)). Finishing all five levels of a Hard match earns a gold bike.
- Hold Q or C to look behind you, on a phone the eye. The countdown says so.
- The room remembers who won, for the rematch. A ride without a fall also counts for your own best time and the leaderboard.

It is a fan-made parody, not affiliated with Y Combinator or the companies shown. Logos are paths from [Simple Icons](https://simpleicons.org) (CC0 files; the trademarks belong to the companies). The street, heights and buildings are real. Invented: the inside of the office, and its place across the end of the ride (the real one stands beside the street). The bridge deck's height is drawn straight between its two ends, because the survey has the freeway below it.

## Controls

|                                   | Keyboard                     | Touch                       |
| --------------------------------- | ---------------------------- | --------------------------- |
| Start                             | WASD, arrows, space or enter | tap the button              |
| Steer                             | arrows or A / D              | hold the left or right side |
| Tuck (faster)                     | up or W                      | let go                      |
| Brake                             | down or S                    | hold both sides             |
| Jump: Dashers, desks, parked cars | space                        | swipe up                    |
| In the air: spin                  | left / right                 | hold a side                 |
| Backflip off a ramp               | hold down or S up it         | hold both sides up it       |
| Superman off a ramp               | hold up or W up it           |                             |
| Back to the menu                  | Esc                          | the cross, top left         |
| Restart, sound, FPS counter       | R, M, F                      |                             |
| After a ride: go again, or go on  | space or enter               | the orange button           |

While the game loads, the "Drop in" button is the progress bar (`src/loading.ts`): first the code, then the files by the byte, the shaders, and the street piece by piece. It opens only when everything on and beside the road is built, lit and drawn once (`boot` in `src/game.ts`); only sharper versions of pictures that are already there come later. If you add or change a file that must load first, a test tells you to update the total.

The title is a full-screen film of the best tricks, with the keys to press shown in time with it. New riders see the basics first (faster, steer); everyone else goes straight to the tricks. It is filmed from the game itself by `tools/bake-intro.mjs`: each scene there says who rides, what is pressed and where the camera is. There is a wide film for computers and a tall one for phones, each as HEVC and as H.264 for browsers without it, and a still for the first moment. The tool also writes the times of the cuts and keys into `index.html` (`REEL`). Each clip melts into the next, and the last into the first trick, where the film starts over. The film waits for the game's own files, and while it covers the street the street is not drawn (`nap` in `src/game.ts`).

On the road one key shows at a time, when it is useful, until you have used it (`coach` in `src/guidance.ts`). The brake is mentioned only once, as most rides do not need it. The first ramps slow time while you read: hold S for a backflip, then A or D for a 360. The clock slows with the world, so it costs no time. In live rooms the keys show but time does not slow. What you have learnt is kept in `hb-known-*`; use a private window to see it as a newcomer. To give everyone a fresh start, raise the `hb-fresh` number in `index.html`: on the live site each browser then forgets its levels, times, scores, hints and name once, and keeps its sound and graphics settings.

## Links

- `/?ghost=<id>`: race that run. The server puts the ghost and the "Beat Casey's 0:42" preview in the page itself.
- `/#g=...`: used when the server is unreachable. The link holds the whole ghost, so it also works on static hosting.
- `/?room=<CODE>`: a match with friends, up to 8 riders.
- `/?ghost=<id>&level=2`: the same on another level.
- Any other address, such as the old `/20th`, leads to `/` and keeps its ghost or room.
- `?level=2` to `5` opens that level once it is unlocked (always with `?debug`). `?news=winter`, `rush`, `ai` or `down` picks the headline, empty for none.
- Add `?q=0`, `1` or `2` to lock the quality tier. Add `?debug` for `window.game`, and `&autopilot` to let the bot ride.

## Deploying

One Node process serves the game, the API and the websockets. It needs a host that runs a container and keeps a small disk (Fly.io, Render, Railway, any VPS):

```bash
docker build -t down-round .
docker run -p 8787:8787 -v down-round:/data down-round
```

| Variable      | Meaning                                                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`        | default 8787                                                                                                                              |
| `DATA_DIR`    | where the SQLite leaderboard lives; back this up                                                                                          |
| `PUBLIC_URL`  | e.g. `https://downround.example`; used for link-preview images                                                                            |
| `TRUST_PROXY` | set to `1` behind a proxy (the Dockerfile does), so rate limits see real addresses. Leave unset if the server faces the internet directly |

Rooms live in memory, so run a single instance.

It runs at https://downround.samimaghnaoui.com on one small server (Amazon Lightsail, Ubuntu, 1 GB). `deploy/` has all of it: `setup.sh` prepares a fresh server, [Caddy](https://caddyserver.com) takes care of HTTPS, and `update.sh` looks at `main` every minute. It builds what is new, gives it a trial run out of sight, and only then swaps it in, so a version that does not start never goes live. After changing anything in `deploy/`, copy the folder over and run `setup.sh` again.

```bash
sudo journalctl -u down-round -n 30                     # what the updates did
cd /srv/down-round && sudo docker compose logs -f game  # what the game says
```

## Working on it

Two numbers place everything on the street: `s` is metres along the route, `d` is metres across it (positive is right). Times are seconds.

| To change                        | Look in                                                               |
| -------------------------------- | --------------------------------------------------------------------- |
| What is on the road, per level   | `shared/course.ts`                                                    |
| How the bike rides               | `shared/physics.ts`                                                   |
| The emails and other jokes       | `src/place.ts`                                                        |
| Interview questions, term sheets | `shared/questions.ts`, `shared/terms.ts`                              |
| The partners                     | `src/partners.ts`                                                     |
| How a level looks                | `src/world/startups.ts` (level 1), `levels.ts` (2 to 4), `ipo.ts` (5) |
| Game loop and session state      | `src/game.ts`                                                         |
| Collision dimensions             | `shared/dimensions.ts`                                                |
| Rider and bike models            | `src/rider.ts`, `src/bike.ts`                                         |
| Rider positioning and suspension | `src/rider-view.ts`, `src/suspension.ts`                              |
| Replay shots and sharing         | `src/replay.ts`, `src/sharing.ts`                                     |
| Tutorials and hints              | `src/guidance.ts`                                                     |
| Words and buttons on screen      | `index.html`, `src/ui.ts`, `src/ui.css`                               |

Before you send a change:

```bash
npm run format
npm run typecheck
npm test
npm run build && npm run test:e2e
```

The last one needs Google Chrome. If it is not in the usual macOS place, set `CHROME` to its path.

Browser storage keys start with `hb-` and the leaderboard file is `data/hillbomb.db`, after the game's first name. Renaming them would lose players' progress and times.

## How it fits together

- `shared/`: track, physics, bot, ghost format, run checks. No rendering, runs in Node and the browser.
- `src/`: the game. `world/` builds the street: `material.ts` is the one physically based surface shader, `film.ts` the camera (exposure, motion blur, glow, sunbeams, contact shadows, grain), `light.ts` the sun shadows and reflections, `houses.ts`, `plants.ts` and `cars.ts` the geometry, `props.ts` the things that can be knocked over. `rider.ts` poses the body, with the fork and the rider's weight moving on springs.
- `server/`: files, API, rooms. The only dependency is `ws`.
- `tools/`: `fetch-hill` and `bake-hill` turn OpenStreetMap and USGS data into `public/data/<hill>.bin` (settings in `hills.mjs`). `fetch-art` downloads the CC0 scans (61 MB, into `data/art`, not shipped); `bake-sky` simulates the sunrise sky and its clouds; `bake-art` and `bake-rider` turn them into `public/art`.

To regenerate just the sky and sunlight without downloading the surface scans, run `node tools/bake-sky.mjs && node tools/bake-art.mjs sky`. The sun direction lives in `tools/sun.mjs`.

## Weather, alarms and Dashers

- Crypto winter is `uSnow` in `src/world/material.ts`: snow cloud for a sky, softer light, haze, and lying snow with ruts, slush and wet asphalt. Things that move and boost pads stay clear of it (`uBare`). Everybody's tyre tracks are `src/tracks.ts`: one line per bike that stays for the whole run. The falling flakes are `src/world/snow.ts`, drawn on the finished picture because the smoothing between frames would wipe them out.
- Ride into a parked car hard enough and its alarm goes off (`src/world/hazards.ts`). `flasher` is the one clock for the lamps and the horn, so they stay together in slow motion too.
- Dashers are `src/world/dasher.ts`: the riders' own body, baked in two poses, upright and flat over the bars. `Startup.ride` bends them when somebody jumps over. The camera smooths the picture over several frames, so it has to know how each Dasher moves (`Startup.carts`), or the logo on the bag smears. The printed cloth also hangs 3 cm clear of the bag behind it (`moped`): at a few millimetres the two show through each other from 20 m on. This is only for show: what you can hit is still the box in `shared/physics.ts`.

## Physics

`shared/physics.ts` is a bicycle at 60 Hz. Steering asks for sideways pull and the bike has to lean over to get it, so quick changes of direction take a moment. Tyres have one grip budget (1.08 g on asphalt, 0.98 g on brick) shared by turning and braking: brake hard in a bend and it runs wide. The road only pushes: over a crest or off a ramp you fly on a true arc, the tyres grip less when the bike is light, and a landing costs whatever speed was going into the ground. Hitting something takes away the speed going into it and leaves the rest, so a graze scrapes and a square hit throws you off. A jump takes three seconds to come back (`JUMP_REST`); the three chevrons beside the rider fly off when you jump and return one a second. S and W can be held on the ramp or pressed in the air: both work. On a ramp S does not brake, and W is a superman unless another trick is under way. A and D steer all the way up the ramp, so for a spin they are pressed in the air. Gravity, air drag (upright or tucked), rolling resistance and a 480 W pair of legs set the speed.

`shared/wreck.ts` is what a fall looks like. The rider (`shared/body.ts`) is thirteen solid parts with a person's weights and lengths, joined at the neck, waist, shoulders, elbows, hips, knees and ankles, each of which bends only as far as a real one. Muscles hold on, reach for the road, cover up, and let go once it is over; flesh hardly bounces, and cloth drags on asphalt. The frame, wheels, helmet and handlebars are real tumbling objects with spin, grip and bounce. A low-side keeps both wheels attached. The approach angle and closing speed determine which axle or bars break, and a helmet can come loose on a hard head strike. `shared/land.ts` is what they can all land on: the road, walls and kerbs, cars, tables, animals, candles, door frames, trees, hydrants, bystanders, and a mattress and an airbag that throw you back up. Bins, cones and crates get swept along (`src/world/props.ts`). The Coinbase coin is a solid disc of its own (`Coin` in `shared/wreck.ts`): ride into it and it rings, tips over, usually onto you, and the email tells you whether it came up heads or tails. Clip it and it spins. Parked cars rock on their springs and their alarm goes off. It is only for show: `physics.ts` decides that you fell. Each fall is taped as it happens, and replays play the tape.

Bins, cones, boxes and barriers work the same way: the whole tumble is worked out at the moment of the hit and stored. They never change speed, times or scores, and they pass through parked cars.

## Style

Tricks, near misses, fast clean bends and car hops score points and give a short sprint, so riding with style is also faster. A trick from a plain jump earns almost nothing unless you clear something. Different moves in a row build a chain (up to ×5); a repeat earns less. Each ride has three optional goals, all tricks that nobody has to do (`src/goals.ts`), at the side of the screen and again in the email. One counts and pays its bonus the moment it is done, even if you fall later; the next ride brings a new one in its place. Once all are done they come round again. They are kept on the device. Matches have none, as they would pay everybody differently.

## Quality levels

The game starts at the level the graphics chip suggests, then adjusts resolution first and detail second to hold 60 fps (`src/quality.ts`). It times the real work in a frame, so a browser that shows only 30 frames a second to save battery costs no detail. Resolution comes back while you ride, detail while nobody rides, and only a setting that ran well is remembered. On levels 1 and 2 the street is drawn with fewer points than the screen has, and earlier frames fill in the rest (`film.ts`). Level 2 has everything; level 1 drops sunbeams and contact shadows and thins the grass; level 0 draws straight to the screen, without motion blur, glow, surface relief, the moving shadow and distant trim. Small textures load first and sharp ones replace them in the background.

After changing physics, traffic or the course, run `node tools/ride.ts <level> --save` to re-record that level's pace ghost, `node tools/human.ts <level> [headline]` to check difficulty, and raise `COURSE` in `shared/physics.ts`: each course version has its own leaderboard. Older runs stay in the database and their links still open.

`npm test` runs the core and server tests. `npm run test:e2e` plays the built game in Chrome (`node tests/e2e.mjs levels rejects` runs only those parts). `node tools/perf.mjs` measures load and frame cost, `node tools/perf.mjs 20th levels` the later levels.

## Known limits

- The server checks that a ghost is a physically plausible run. It does not replay inputs, so a determined cheat could still fake a fast one.
- Heights and footprints are real. Colours, window styles, parked cars and the plywood ramps are invented.
- To do: the partners' tyre tracks in the snow (`src/tracks.ts`) were once reported to vanish. It does not show in our own test pictures, so start by noting the browser, screen and `F` counter where it does.

## Data

Map © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright): keep the on-screen credit. `public/data/20th.bin` is derived from it and stays under the ODbL. Elevation: USGS 3D Elevation Program, public domain. Surfaces and leaves: [Poly Haven](https://polyhaven.com), CC0. The sky is simulated by `tools/bake-sky.mjs`. Human body: [MakeHuman](https://github.com/makehumancommunity/makehuman), CC0. Overpass typeface: SIL Open Font License.
