# RoadLink marks

![Every RoadLink mark on dark and on light ground](overview.png)

One family for the whole system. Every mark is a rounded tile with a route line that rises from the bottom edge,
bends, and ends in a round station. The tile colour and the small glyph in the station tell the parts apart, so they
can be told apart without relying on colour.

| Part | Tile | Glyph | Files |
|---|---|---|---|
| RoadLink (the system) | ink `#0E131B` | none, amber station | `roadlink.svg`, `roadlink-lockup-*.svg` |
| Core (the server) | ink `#0E131B` | a hub in the amber station | `core.svg`, `core-lockup-*.svg` |
| Dispatch console | cobalt `#2055E1` | an arrow going out | `dispatch.svg`, `dispatch-lockup-*.svg` |
| Hospital board | amber `#F4B522` | H | `hospital.svg`, `hospital-lockup-*.svg` |
| Reporter (citizens) | red `#E5483A` | ! | `reporter.svg`, `reporter-lockup-*.svg` |
| Police app | navy `#1A2C5B` | a chevron | `police.svg`, `police-lockup-*.svg` |
| Ambulance app | white `#EEF1F5`, ink edge | + in an ink station | `ambulance.svg`, `ambulance-lockup-*.svg` |

Each part also has a 512 px PNG (`<part>-512.png`). The lockups set the name in Geologica, drawn as outlines so they
need no font; use `-light.svg` on light backgrounds and `-dark.svg` on dark ones.

## Where they are used

- **Web apps:** `public/favicon.svg`, `favicon-32.png` and `apple-touch-icon.png`, and the `Logo` component in the
  top bar and on the sign-in screen.
- **Phone apps:** Android launcher icons (`mipmap-*`, with an adaptive icon on Android 8 and later), the iOS app
  icon set, the web icons and manifest, and the `RoadLinkMark` widget on the sign-in and home screens.
- **READMEs:** each app's README opens with its lockup.

## Rules

- Keep the colours. The marks do not change between light and dark mode. The ink tiles get a thin steel rim on dark
  ground so they keep their edge.
- Never draw the ambulance plus in red on white: that is the protected Red Cross emblem. Its plus is white in an ink
  station.
- Leave clear space of a quarter of the tile around a mark, and do not show one smaller than 16 px.

The marks are generated from one script, so a change is made once and every size follows.
