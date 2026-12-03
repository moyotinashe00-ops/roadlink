# Reporter app design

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
Corners are square everywhere. The SOS control is a still, square red sign (`lib/widgets/pulse_sos_button.dart`). Reports saved without signal show as an amber-framed card on the home screen.

The colours and type live in [`../lib/theme/app_theme.dart`](../lib/theme/app_theme.dart).

Screenshots: run the app with `flutter run -d chrome` and add captures to this folder.
