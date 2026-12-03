# Hospital board: design

Vantage, from the Hallmark design skill, with a light and a dark colourway and an Auto / Light / Dark switch.
Geologica at light weights, hairline frames, rounded controls, large light figures for each patient's arrival time and the free trauma bays, and lime for what needs action. Amber
marks warnings only. The mark in the top bar is `../../brand/hospital.svg`.

Every colour, size and space is a token in [`../src/tokens.css`](../src/tokens.css); shared element rules are in
[`../src/base.css`](../src/base.css) and the screens in [`../src/styles.css`](../src/styles.css).

| Screen | File |
|---|---|
| Sign in | `hospital-sign-in.png` |
| Board: trauma bays, incoming, preparing, received | `hospital-board.png` |
| Turning a patient away | `hospital-turn-away.png` |
| Board on a phone | `hospital-board-phone.png` |
| A patient from a crash split across hospitals (training server) | `hospital-additional-patient.png` |
| Night colours | `hospital-board-night.png` |
