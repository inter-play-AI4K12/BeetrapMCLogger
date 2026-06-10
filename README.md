# BeeTrap Loki retrieval

Set the credential in your environment; it is intentionally not stored in this directory:

```bash
export LOKI_PASSWORD='...'
```

Query the most recent 100 BeeTrap records from the last 24 hours:

```bash
./query_loki_recent.sh
```

The positional arguments remain `LIMIT`, `HOURS_BACK`, and an optional LogQL stream selector.
Structured records can be filtered with environment variables:

```bash
GAME_SESSION_ID='...' SOURCE='beecurious-service' ./query_loki_recent.sh
AGENT_SESSION_ID='...' EVENT_TYPE='agent_commands_generated' ./query_loki_recent.sh
INTERACTION_ID='...' FORMAT=jsonl ./query_loki_recent.sh
```

Available filters are `GAME_SESSION_ID`, `AGENT_SESSION_ID`, `INTERACTION_ID`,
`PARTICIPANT_ID`, `SOURCE`, and `EVENT_TYPE`. `FORMAT` may be `table`, `json`, or `jsonl`.

## Browser viewer

Build and run the local browser viewer:

```bash
./start_viewer.sh
```

The launcher installs the declared Python dependency and frontend packages when they are
missing, then creates a production build before starting the server.

Open [http://127.0.0.1:4310](http://127.0.0.1:4310). The server reads Loki credentials from
the process environment, `BeetrapMCLogger/.env`, or `BeeCuriousService/.env`. Credentials remain
on the Python side and are never sent to the browser.

Use `python3 server.py --env-file /path/to/.env` to choose an explicit configuration file.
The same arguments can be passed through `start_viewer.sh`.
