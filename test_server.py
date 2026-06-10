import json
import unittest

from server import bounded_int, normalize_record


class NormalizeRecordTest(unittest.TestCase):
    def test_structured_record_keeps_correlation_fields(self) -> None:
        line = json.dumps(
            {
                "app": "beetrap",
                "source": "beecurious-service",
                "event_type": "agent_commands_generated",
                "game_session_id": "game-1",
                "agent_session_id": "agent-2",
                "interaction_id": "interaction-3",
                "participant_id": "participant-4",
                "data": {"commands": [{"type": "say", "args": ["hello"]}]},
            }
        )

        record = normalize_record("1000000000", {}, line)

        self.assertEqual(record["game_session_id"], "game-1")
        self.assertEqual(record["agent_session_id"], "agent-2")
        self.assertEqual(record["interaction_id"], "interaction-3")
        self.assertEqual(record["participant_id"], "participant-4")

    def test_legacy_record_uses_stream_labels(self) -> None:
        record = normalize_record(
            "1000000000",
            {"app": "beetrap", "source": "fabricmc", "session_id": "game-old"},
            "legacy message",
        )

        self.assertEqual(record["source"], "fabricmc")
        self.assertEqual(record["game_session_id"], "game-old")
        self.assertEqual(record["message"], "legacy message")

    def test_bounded_int_clamps_and_handles_invalid_input(self) -> None:
        self.assertEqual(bounded_int("5001", 1, 5000), 5000)
        self.assertEqual(bounded_int("bad", 1, 5000), 1)


if __name__ == "__main__":
    unittest.main()
