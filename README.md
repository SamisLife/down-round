# Down Round

**Do things that don't brake.**

Ride a bike down a real San Francisco street, from your YC application to your IPO. It opens in the browser: no install, no sign-up, on a computer or a phone.

### [Play it: downround.samimaghnaoui.com](https://downround.samimaghnaoui.com)

[![Riding down 20th Street towards the bay](public/share-20th.jpg)](https://downround.samimaghnaoui.com)

You start with $500K and a hill. Everything you jump, flip over and narrowly miss makes your startup worth more. Fall off once and a partner emails you about it.

## Five levels, one hill

|     |                     |                                                                                                                        |
| --- | ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | **The Application** | Your startup is a Reddit post. Get upvoted, jump Dropbox, Airbnb and Coinbase, and mind the Dashers.                   |
| 2   | **The Interview**   | Seven questions, two or three doors each. Ride through the right answer.                                               |
| 3   | **The Batch**       | Runaway Instacart carts, Docker whales, and a Twitch chat that covers the road.                                        |
| 4   | **Series A**        | Thick fog, and investors who chase you with term sheets. Sign the green ones. The third red one costs you the company. |
| 5   | **IPO**             | The same street at night, as a stock chart. Jump the bears and go out through the opening bell.                        |

| ![Two doors with answers across the road](docs/level-2.jpg)      | ![Chat messages all over the screen](docs/level-3.jpg)     |
| ---------------------------------------------------------------- | ---------------------------------------------------------- |
| ![An investor on a bike holds up a term sheet](docs/level-4.jpg) | ![Flying through the open bell at night](docs/level-5.jpg) |

Most rides also come with a headline: crypto winter covers the street in snow, lunch rush doubles the Dashers, and in an AI boom you are worth ten times as much until the bubble pops.

## Then do it on Hard

Finish level 5 and you get to pick your difficulty. Hard is a down market: rain, asteroids that aim at you, earthquakes that split the road, crosswinds, and liquidity events with rubber ducks. It pays 1.5 times as much, and all five levels on Hard earn you a gold bike.

| ![An asteroid falls towards a red ring on the road](docs/hard-asteroid.jpg) | ![Riding through a flood with rubber ducks](docs/hard-flood.jpg) |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------- |

## Race a friend

Press "Race a friend", on the title or after a ride, and send the link. It takes up to 8 riders. A match is all five levels in a row, and the highest valuation at the IPO wins and rings the bell. Friends are solid, so yes, you can push them into things. A fall costs money, but you get up and ride on.

No friends online? The clip of your ride comes with a link to your ghost, with your time and valuation on the picture.

## Controls

|                      | Keyboard                   | Phone                       |
| -------------------- | -------------------------- | --------------------------- |
| Steer                | A / D or left / right      | hold the left or right side |
| Go faster            | W or up                    | let go                      |
| Brake                | S or down                  | swipe down and hold         |
| Jump                 | space                      | swipe up                    |
| Backflip off a ramp  | hold S or down             | swipe down                  |
| 360 in the air       | hold A / D or left / right | hold a side                 |
| Superman off a ramp  | hold W or up               |                             |
| Look behind you      | hold Q or C                | hold the eye (in matches)   |
| Menu, restart, sound | Esc, R, M                  | the cross, top left         |

## Run it yourself

Needs Node 24 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173. For the production version: `npm run build`, then `npm start` (http://localhost:8787).

## How it is made

- [three.js](https://threejs.org) and TypeScript, with no game engine and no physics library. The bike, the falls and the weather are all worked out in code.
- The street is the real 20th Street: its course, slopes and building footprints come from OpenStreetMap and USGS data.
- One small Node server does the leaderboards, the live matches and the pictures for challenge links.
- It starts with what your graphics chip can handle, and adjusts the detail as you ride to stay smooth.

[docs/notes.md](docs/notes.md) has the details: how each part works, where to change what, and how to host it.

## Credits

A fan-made parody, not affiliated with Y Combinator or the companies shown. The emails are jokes that nobody at YC wrote, and the investors on level 4 are invented. Company logos are paths from [Simple Icons](https://simpleicons.org) (CC0 files; the trademarks belong to the companies).

Map © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright): keep the on-screen credit. `public/data/20th.bin` is derived from it and stays under the ODbL. Elevation: USGS 3D Elevation Program, public domain. Surfaces and leaves: [Poly Haven](https://polyhaven.com), CC0. The sky is simulated by `tools/bake-sky.mjs`. Human body: [MakeHuman](https://github.com/makehumancommunity/makehuman), CC0. Overpass typeface: SIL Open Font License.

The street, heights and buildings are real. Invented: the inside of the office and its place across the end of the ride (the real one stands beside the street), colours, window styles, parked cars and the ramps.
