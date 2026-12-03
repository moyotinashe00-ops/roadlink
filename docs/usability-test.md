# RoadLink ZW usability test

A test you can run in one afternoon with the people who would really use RoadLink: dispatchers, ambulance crews and
emergency-department desk staff. It measures whether they can do the core jobs unaided, how long the jobs take, and how
usable they find the system (the System Usability Scale, SUS). The results go in the evaluation chapter of the
project report.

## Set-up

- **Server:** a RoadLink Core with `TRAINING_MODE=true`, filled with `npm run training:seed`. On a training server no
  push alert or SMS goes out and every screen shows a training banner.
- **Devices:** the dispatch console on a laptop, the hospital board on a second laptop, the police and ambulance apps
  on Android phones signed in to the seeded accounts, and the Reporter app on a third phone.
- **Participants:** five per role are enough to find most problems (Nielsen and Landauer, 1993). Note each person's role,
  years in the job, and whether they use a smartphone daily. Do not record names on the data sheets.
- **Consent:** explain that the system is being tested, not the participant; that they may stop at any time; and that
  only anonymous timings, errors and questionnaire answers are kept. Get written consent before starting.
- **You need:** a stopwatch or screen recorder, a printed data sheet per participant (below) and a printed SUS form.

## Script

Read this to each participant:

> "Thank you for helping. We are testing RoadLink, a system for reporting road accidents and sending help. We are testing
> the system, not you: if something is hard, that is the system's fault and exactly what we need to find. Please think
> aloud as you work. I will not help during a task unless you are stuck for two minutes. Everything here is practice
> data; nobody is really hurt and nobody is really sent."

Give each task on a card, start timing when the participant has read it, and stop when the task is done or abandoned.

## Tasks

### Dispatcher (dispatch console)

| # | Task card | Success when |
|---|---|---|
| D1 | "A new crash has just been reported. Find it and say how serious it is and how many people are hurt." | Names the incident, the severity and the number of patients |
| D2 | "Send the nearest available ambulance to it." | An ambulance is assigned |
| D3 | "Choose a hospital that has a free trauma bay for this patient." | A hospital with free bays is assigned |
| D4 | "A caller phones in a crash on Chiremba Road in Hatfield, by the Hatfield shops. Enter it." | A phoned-in report is created at roughly the right place with the caller's number |
| D5 | "The bus crash in Southerton has four patients. Send a second ambulance, and send its patient to a different hospital." | A second crew is added and given its own hospital |
| D6 | "Leave a note for the next shift to phone the family at two o'clock." | A note marked for follow-up is saved |
| D7 | "Your shift is ending. Show the incoming dispatcher what is still open." | The handover screen is opened |
| D8 | "The patient from the first crash has been admitted. Close the incident." | Closed as completed |

### Ambulance crew (ambulance app)

| # | Task card | Success when |
|---|---|---|
| A1 | "Go on duty." | The crew is shown as available |
| A2 | "You have been sent to a crash. Say where it is and start driving." | Reads the location and marks en route |
| A3 | "You have reached the scene. Record the patient's pulse 110, blood pressure 90 over 60, and that they are conscious." | Status on scene, vitals saved |
| A4 | "You are leaving for hospital. Which hospital, and is a bay held for you?" | Marks transporting and names the hospital and bay status |

### Hospital desk (hospital board)

| # | Task card | Success when |
|---|---|---|
| H1 | "Set your free trauma bays to two." | Free count is 2 |
| H2 | "A patient is coming in. Say how long until they arrive, and acknowledge them with a bay held." | Reads the ETA, acknowledges with a bay |
| H3 | "Your theatre has just flooded. Tell dispatch you cannot take the next patient." | The patient is turned away with a reason |
| H4 | "The first patient has arrived. Record that they have been received." | Admitted (two-step confirm) |

### Citizen (Reporter app)

| # | Task card | Success when |
|---|---|---|
| C1 | "You have just seen a crash with two people hurt. Report it." | A report is sent with location, severity and number hurt |
| C2 | "Is help on the way?" | Reads the status from the tracking screen |

## What to record

For each task: **success** (done unaided / done with help / not done), **time** in seconds, **errors** (wrong button,
wrong record, backtracking), and anything the participant says that shows confusion. After all tasks, the participant
fills in the SUS form, then answer two open questions: "What was the hardest part?" and "What would you change first?"

### Data sheet

| Task | Success (U / H / N) | Time (s) | Errors | Notes |
|---|---|---|---|---|
| | | | | |

## System Usability Scale

Participants answer each statement from 1 (strongly disagree) to 5 (strongly agree), going on their first reaction.

1. I think that I would like to use this system frequently.
2. I found the system unnecessarily complex.
3. I thought the system was easy to use.
4. I think that I would need the support of a technical person to be able to use this system.
5. I found the various functions in this system were well integrated.
6. I thought there was too much inconsistency in this system.
7. I would imagine that most people would learn to use this system very quickly.
8. I found the system very cumbersome to use.
9. I felt very confident using the system.
10. I needed to learn a lot of things before I could get going with this system.

**Scoring** (Brooke, 1996): for odd-numbered items subtract 1 from the answer; for even-numbered items subtract the
answer from 5. Add the ten results and multiply by 2.5. The score runs from 0 to 100. It is not a percentage. A score
around 68 is average, and above 80 is good (Bangor, Kortum and Miller, 2009).

## Reporting the results

- Task success rate per task and per role, as a table.
- Median and longest time per task. Times vary widely between people, so give the median, not the mean.
- Mean SUS score per role with its range, and the overall mean.
- The problems found, each with how many participants hit it and how badly it held them up (blocked, slowed, cosmetic),
  and the change made or proposed.
- Compare the dispatcher times for D1 to D3 with the latency trial (`docs/evaluation/`): the system's own delay is
  milliseconds, so almost all of the time to dispatch is human reading and deciding, which is what the design has to
  shorten.

## References

- Bangor, A., Kortum, P. and Miller, J. (2009) 'Determining what individual SUS scores mean: adding an adjective rating
  scale', *Journal of Usability Studies*, 4(3), pp. 114–123.
- Brooke, J. (1996) 'SUS: a "quick and dirty" usability scale', in Jordan, P. W. et al. (eds) *Usability Evaluation in
  Industry*. London: Taylor & Francis, pp. 189–194.
- Nielsen, J. and Landauer, T. K. (1993) 'A mathematical model of the finding of usability problems', *Proceedings of
  INTERCHI '93*, pp. 206–213.
