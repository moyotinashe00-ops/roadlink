# Dispatch console: design

Vantage, from the Hallmark design skill, with a light and a dark colourway and an Auto / Light / Dark switch.
Geologica at light weights, hairline frames, rounded controls, large light figures for the minutes since each report, and lime for what needs action. Amber
marks warnings only. The mark in the top bar is `../../brand/dispatch.svg`.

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

Taken on a training server, which is why the amber training banner shows. The map is blank in these captures because they were taken without internet access to the OpenStreetMap tiles.
