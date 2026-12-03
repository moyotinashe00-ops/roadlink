# Hospital board design

Wayfind, "platform" colourway, the same system as the dispatch console. The board reads as arrivals: each incoming
patient's ETA is a large amber countdown on an ink plate (an amber block once the ambulance is late, cobalt "AT DOOR"
when it arrives), and free trauma bays are one large figure with square steppers.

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
