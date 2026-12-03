# Dispatch console design

Wayfind, "platform" colourway: cool grey paper, blue-black ink, Chivo Mono throughout, square 2px ink borders,
cobalt for what is live or selected, amber for figures. The incident queue is set as a departures board on an ink
band: each open incident is a row, the minutes since the report are in amber, and a missing police unit, ambulance or
hospital is an amber cell. Triage colours appear only as small squares beside the severity word.

Every colour, size and space is a token in [`../src/tokens.css`](../src/tokens.css); shared element rules are in
[`../src/base.css`](../src/base.css) and the screens in [`../src/styles.css`](../src/styles.css).

| Screen | File |
|---|---|
| Sign in | `dispatch-sign-in.png` |
| Console: board, map, incident panel | `dispatch-console.png` |
| Phoned-in report | `dispatch-new-report.png` |
| Admin summary: response times | `dispatch-admin-summary.png` |
| Extra crews, each with its own hospital | `dispatch-crew-hospitals.png` |
| Dispatcher notes and the report button | `dispatch-notes.png` |
| Shift handover | `dispatch-handover.png` |
| Wall view for a control-room TV | `dispatch-wall-view.png` |
| Night colours | `dispatch-console-night.png` |

These were taken on a training server, which is why the amber training banner shows. The map is blank in these captures because they were taken without internet access to the OpenStreetMap tiles.
