#!/usr/bin/env zsh
set -euo pipefail

LOKI_URL="${LOKI_URL:-https://loki-beetrap.interplaylab.io}"
LOKI_USER="${LOKI_USER:-beetrap}"
LOKI_PASSWORD="${LOKI_PASSWORD:-}"

LIMIT="${1:-100}"
HOURS_BACK="${2:-24}"
QUERY="${3:-{app=\"beetrap\"}}"
FORMAT="${FORMAT:-table}"

GAME_SESSION_ID="${GAME_SESSION_ID:-}"
AGENT_SESSION_ID="${AGENT_SESSION_ID:-}"
INTERACTION_ID="${INTERACTION_ID:-}"
PARTICIPANT_ID="${PARTICIPANT_ID:-}"
SOURCE="${SOURCE:-}"
EVENT_TYPE="${EVENT_TYPE:-}"

if [[ -z "$LOKI_PASSWORD" ]]; then
  echo "Error: LOKI_PASSWORD is not set"
  echo "Set it with: export LOKI_PASSWORD='your_password'"
  exit 1
fi

START_NS=$(( $(date -u -v-${HOURS_BACK}H +%s) * 1000000000 ))
END_NS=$(( $(date -u +%s) * 1000000000 ))

if ! command -v jq >/dev/null 2>&1; then
  echo "Error: jq is required to parse structured BeeTrap logs"
  exit 1
fi

response="$(
  curl -sS -u "$LOKI_USER:$LOKI_PASSWORD" "$LOKI_URL/loki/api/v1/query_range" \
    --get \
    --data-urlencode "query=$QUERY" \
    --data-urlencode "start=$START_NS" \
    --data-urlencode "end=$END_NS" \
    --data-urlencode "limit=$LIMIT" \
    --data-urlencode "direction=backward"
)"

jq_filter='
  [
    .data.result[]
    | .stream as $stream
    | .values[]
    | .[0] as $timestamp_ns
    | .[1] as $line
    | (try ($line | fromjson) catch {"message": $line}) as $record
    | {
        timestamp_ns: ($timestamp_ns | tonumber),
        timestamp: (
          (($timestamp_ns | tonumber) / 1000000000)
          | strftime("%Y-%m-%d %H:%M:%S UTC")
        ),
        app: ($record.app // $stream.app // "-"),
        source: ($record.source // $stream.source // "-"),
        event_type: ($record.event_type // "-"),
        game_session_id: (
          $record.game_session_id // $stream.game_session_id // $stream.session_id // "-"
        ),
        agent_session_id: ($record.agent_session_id // "-"),
        interaction_id: ($record.interaction_id // "-"),
        participant_id: ($record.participant_id // $stream.user // "-"),
        message: ($record.message // ""),
        data: ($record.data // null)
      }
    | select($game_session_id == "" or .game_session_id == $game_session_id)
    | select($agent_session_id == "" or .agent_session_id == $agent_session_id)
    | select($interaction_id == "" or .interaction_id == $interaction_id)
    | select($participant_id == "" or .participant_id == $participant_id)
    | select($source == "" or .source == $source)
    | select($event_type == "" or .event_type == $event_type)
  ]
  | sort_by(.timestamp_ns)
'

records="$(
  print -r -- "$response" | jq \
    --arg game_session_id "$GAME_SESSION_ID" \
    --arg agent_session_id "$AGENT_SESSION_ID" \
    --arg interaction_id "$INTERACTION_ID" \
    --arg participant_id "$PARTICIPANT_ID" \
    --arg source "$SOURCE" \
    --arg event_type "$EVENT_TYPE" \
    "$jq_filter"
)"

if [[ "$FORMAT" == "jsonl" ]]; then
  print -r -- "$records" | jq -c '.[] | del(.timestamp_ns)'
elif [[ "$FORMAT" == "json" ]]; then
  print -r -- "$records" | jq 'map(del(.timestamp_ns))'
elif [[ "$FORMAT" == "table" ]]; then
  print -r -- "$records" | jq -r '
    .[]
    | [
        .timestamp,
        .source,
        .event_type,
        .game_session_id,
        .agent_session_id,
        .interaction_id,
        .participant_id,
        (if .message != "" then .message else (.data | tojson) end)
      ]
    | @tsv
  ' | column -t -s $'\t'
else
  echo "Error: FORMAT must be table, json, or jsonl"
  exit 1
fi
