import asyncio
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from ingestion import run_ingest as ingest_module
from mcp_server import server as server_module
from watcher import file_watcher


class IngestFailureTest(unittest.TestCase):
    def test_server_survives_ingest_when_ollama_is_offline(self):
        with patch.object(ingest_module, "verify_ollama", return_value=False):
            asyncio.run(server_module._run_ingest_async(False))
        self.assertIn("Ollama", server_module._ingest_last_result["error"])
        self.assertFalse(server_module._ingest_running)


class BulkIngestFreshnessTest(unittest.TestCase):
    def test_note_edited_or_deleted_during_ingest_is_not_overwritten_with_old_text(self):
        def note(body):
            return f"---\ntitle: T\ndate: 2026-01-01\nsource_type: arcos\n---\n{body}\n"

        with tempfile.TemporaryDirectory() as vault:
            edited, deleted = Path(vault) / "edited.md", Path(vault) / "deleted.md"
            edited.write_text(note("old text"))
            deleted.write_text(note("gone"))
            walk_vault = ingest_module.walk_vault

            def walk_then_change(path):
                docs = walk_vault(path)
                edited.write_text(note("new text"))
                deleted.unlink()
                return docs

            stored = []
            with (
                patch.object(ingest_module, "verify_ollama", return_value=True),
                patch.object(ingest_module, "walk_vault", side_effect=walk_then_change),
                patch.object(ingest_module, "get_stored_hash", return_value=None),
                patch.object(ingest_module, "chunk_document",
                             side_effect=lambda doc: [SimpleNamespace(text=doc.body)]),
                patch.object(ingest_module, "embed_batch", return_value=[[0.0]]),
                patch.object(ingest_module, "upsert_chunks",
                             side_effect=lambda chunks, _v: stored.append(chunks[0].text.strip())),
                patch.object(ingest_module, "create_fts_index"),
                patch.object(ingest_module, "_save_manifest"),
            ):
                ingest_module.run_ingest(vault)

        self.assertEqual(stored, ["new text"])


class WatcherLockTest(unittest.TestCase):
    def test_two_notes_saved_together_are_both_indexed(self):
        indexed = []
        writers = []
        overlaps = []
        first_is_writing = threading.Event()

        def slow_upsert(chunks, _vectors):
            writers.append(chunks[0].text)
            overlaps.append(len(writers) > 1)
            first_is_writing.set()
            time.sleep(0.1)
            writers.pop()
            indexed.append(chunks[0].text)

        with (
            patch("ingestion.obsidian_reader.parse_file",
                  side_effect=lambda p: SimpleNamespace(conversation_id=p.name, file_hash="h")),
            patch("ingestion.chunker.chunk_document",
                  side_effect=lambda doc: [SimpleNamespace(text=doc.conversation_id)]),
            patch("ingestion.embedder.embed_batch", return_value=[[0.0]]),
            patch("ingestion.lancedb_writer.get_stored_hash", return_value=None),
            patch("ingestion.lancedb_writer.upsert_chunks", side_effect=slow_upsert),
        ):
            threads = [
                threading.Thread(target=file_watcher._ingest_file, args=(name,))
                for name in ("a.md", "b.md")
            ]
            threads[0].start()
            first_is_writing.wait(timeout=10)
            threads[1].start()
            for thread in threads:
                thread.join()

        self.assertEqual(sorted(indexed), ["a.md", "b.md"])
        self.assertEqual(overlaps, [False, False])


if __name__ == "__main__":
    unittest.main()
