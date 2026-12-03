# Police and Ambulance app design

Wayfind, "night" colourway: the same system as the dispatch console and hospital board, kept dark because these
screens are read in vehicles and at night.

| Role | Colour | Used for |
|---|---|---|
| Paper | `#080B10` | screen background |
| Surface | `#13161D` | wells and cards |
| Ink | `#EFF2F5` | text and 2px borders |
| Muted | `#A6ABB2` | labels and secondary text |
| Cobalt | `#2055E1` | the primary button (white text, 6:1) |
| Cobalt, lifted | `#6193FF` | what is live, selected or current |
| Amber | `#F4B522` | figures, and a fill under dark text for anything late or missing |
| Red / green | `#ED4C3D` / `#54C57A` | triage colours, as small squares beside the severity word |

Type is Chivo Mono throughout (800 for heads and buttons, 400 and 500 for text and labels), sentence case, untracked.
Corners are square everywhere. A new alert is an amber-framed row; problems (lost connection, GPS, a hazard, a hospital that cannot take the patient) are solid amber or red bars under dark text.

The colours and type live in [`../packages/roadlink_shared/lib/src/theme.dart`](../packages/roadlink_shared/lib/src/theme.dart).

Screenshots: run the app with `flutter run -d chrome` and add captures to this folder.

## Vantage, light and dark

`phones-vantage-mockup.png` shows the Reporter, Police and Ambulance home and job screens in both colourways. It is a drawn mockup built from the values in `RoadLinkPalette`, not a capture: the apps were not run where this was made. Replace it with real screenshots after the first build.
