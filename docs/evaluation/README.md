# Evaluation results

## Latency trial, local server (3 December 2026)

`latency-local-2026-12-03.json` holds the raw figures. It was produced by `npm run trial:latency` in `roadlink-core`,
run 50 times with one warm-up round that was not counted. The server ran in training mode on the same machine as the trial (2 vCPU
Intel Xeon at 2.3 GHz, Node 22, PostgreSQL 16 with PostGIS, straight-line ETAs, no OSRM). There is no network between
client and server, so these figures measure the server's own processing and real-time delivery, not mobile-network
delay.

| Step | p50 | p90 | Worst |
|---|---|---|---|
| Citizen report accepted (HTTP) | 6.1 ms | 8.7 ms | 11.8 ms |
| Report reaches the dispatch console's live feed | 5.8 ms | 8.5 ms | 11.6 ms |
| Dispatcher assigns an ambulance (HTTP) | 5.7 ms | 8.6 ms | 11.5 ms |
| Assignment reaches the crew's live feed | 5.4 ms | 8.3 ms | 10.7 ms |
| Console reloads the open-incident list | 3.7 ms | 5.4 ms | 6.3 ms |

The live feed reaches the console slightly before the reporter's HTTP response returns, because the server sends the
event before it finishes the reply.

Repeat the trial on the deployed server, from a phone hotspot, for figures that include real network delay:

```bash
ROADLINK_URL=https://<your server> TRIAL_ROUNDS=50 npm run trial:latency -- --out latency-deployed.json
```

Use a server with `TRAINING_MODE=true`: the trial creates real incidents and assigns the seeded ambulance.
