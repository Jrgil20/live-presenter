#!/usr/bin/env python3
"""Validate Live Presenter schemas, examples, links and agent-guide symlinks.

Zero external dependencies (Python 3.9+ stdlib). Implements the JSON Schema
subset used by schemas/*.schema.json. Exit code 0 means every check passed.
"""

from __future__ import annotations

import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
ERRORS: list[str] = []
CHECKS = 0

MVP_VOICE_TRIGGERS = {
    "veamos los números": ("GOTO_NODE", "node_metrics"),
    "siguiente punto": ("REVEAL_STEP", None),
    "volver atrás": ("UNDO_LAST_TRANSITION", None),
}
SYMLINKS = ["CLAUDE.md", "GEMINI.md", ".cursorrules", ".windsurfrules", ".clinerules"]


def fail(message: str) -> None:
    ERRORS.append(message)


def rel(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def load_json(path: Path):
    global CHECKS
    CHECKS += 1
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001 - report any parse failure
        fail(f"{rel(path)}: invalid JSON: {exc}")
        return None


def type_ok(value, expected: str) -> bool:
    if expected == "object":
        return isinstance(value, dict)
    if expected == "array":
        return isinstance(value, list)
    if expected == "string":
        return isinstance(value, str)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected == "boolean":
        return isinstance(value, bool)
    if expected == "null":
        return value is None
    return True


def resolve_ref(ref: str, root_schema: dict):
    if not ref.startswith("#/"):
        raise ValueError(f"unsupported $ref {ref!r}")
    node = root_schema
    for part in ref[2:].split("/"):
        part = part.replace("~1", "/").replace("~0", "~")
        node = node[part]
    return node


def validate(instance, schema: dict, root_schema: dict, path: str = "$") -> list[str]:
    """Return validation errors for a JSON Schema subset."""
    if "$ref" in schema:
        return validate(instance, resolve_ref(schema["$ref"], root_schema), root_schema, path)

    if "oneOf" in schema:
        branches = schema["oneOf"]
        matches = [b for b in branches if not validate(instance, b, root_schema, path)]
        if len(matches) != 1:
            details: list[str] = []
            for branch in branches:
                details.extend(validate(instance, branch, root_schema, path))
            hint = "; ".join(dict.fromkeys(details[:5])) or "ambiguous match"
            return [f"{path}: must match exactly one oneOf branch (matched {len(matches)}): {hint}"]
        return []

    errors: list[str] = []
    expected_type = schema.get("type")
    if expected_type and not type_ok(instance, expected_type):
        return [f"{path}: expected {expected_type}, got {type(instance).__name__}"]

    if "const" in schema and instance != schema["const"]:
        errors.append(f"{path}: must equal {schema['const']!r}")
    if "enum" in schema and instance not in schema["enum"]:
        errors.append(f"{path}: {instance!r} not in {schema['enum']!r}")

    if isinstance(instance, dict):
        for required in schema.get("required", []):
            if required not in instance:
                errors.append(f"{path}: missing required property {required!r}")
        properties = schema.get("properties", {})
        additional = schema.get("additionalProperties", True)
        for key, value in instance.items():
            if key in properties:
                errors.extend(validate(value, properties[key], root_schema, f"{path}.{key}"))
            elif additional is False:
                errors.append(f"{path}: unexpected property {key!r}")
            elif isinstance(additional, dict):
                errors.extend(validate(value, additional, root_schema, f"{path}.{key}"))

    if isinstance(instance, list):
        if "minItems" in schema and len(instance) < schema["minItems"]:
            errors.append(f"{path}: expected at least {schema['minItems']} items")
        if "items" in schema:
            for index, item in enumerate(instance):
                errors.extend(validate(item, schema["items"], root_schema, f"{path}[{index}]"))

    if isinstance(instance, str):
        if "minLength" in schema and len(instance) < schema["minLength"]:
            errors.append(f"{path}: shorter than {schema['minLength']} characters")
        if "pattern" in schema and not re.search(schema["pattern"], instance):
            errors.append(f"{path}: does not match pattern {schema['pattern']!r}")
        if schema.get("format") == "date-time":
            try:
                datetime.fromisoformat(instance.replace("Z", "+00:00"))
            except ValueError:
                errors.append(f"{path}: not a valid ISO-8601 date-time")

    if isinstance(instance, (int, float)) and not isinstance(instance, bool):
        if "minimum" in schema and instance < schema["minimum"]:
            errors.append(f"{path}: below minimum {schema['minimum']}")
        if "maximum" in schema and instance > schema["maximum"]:
            errors.append(f"{path}: above maximum {schema['maximum']}")

    return errors


def check_schema(path: Path, instance, label: str) -> None:
    global CHECKS
    schema = load_json(path)
    if schema is None:
        return
    CHECKS += 1
    for error in validate(instance, schema, schema):
        fail(f"{label}: {error}")


def check_manifest_semantics(manifest: dict, label: str) -> None:
    global CHECKS
    CHECKS += 1
    nodes = manifest.get("nodes", [])
    qa_bank = manifest.get("qa_bank", [])
    meta = manifest.get("meta", {})

    if meta.get("approved") is not True:
        fail(f"{label}: meta.approved must be true for a live-loadable manifest (R-CI-02)")

    node_ids = [node.get("topic_id") for node in nodes]
    if len(node_ids) != len(set(node_ids)):
        fail(f"{label}: duplicate topic_id values")
    node_id_set = set(node_ids)

    qa_ids = [card.get("qa_id") for card in qa_bank]
    if len(qa_ids) != len(set(qa_ids)):
        fail(f"{label}: duplicate qa_id values")

    for node in nodes:
        node_id = node.get("topic_id")
        step_ids = [step.get("step_id") for step in node.get("steps", [])]
        if len(step_ids) != len(set(step_ids)):
            fail(f"{label}: node {node_id!r} has duplicate step_id values")
        for target in node.get("connected_to", []):
            if target not in node_id_set:
                fail(f"{label}: node {node_id!r}.connected_to references unknown node {target!r}")

    seen_phrases: set[str] = set()
    triggers_by_phrase: dict[str, tuple[str, str | None]] = {}
    for trigger in meta.get("voice_triggers", []):
        phrase = trigger.get("phrase", "")
        key = phrase.casefold()
        if key in seen_phrases:
            fail(f"{label}: duplicate voice trigger phrase {phrase!r}")
        seen_phrases.add(key)
        action = trigger.get("action")
        target_id = trigger.get("target_id")
        triggers_by_phrase[phrase] = (action, target_id)
        if action == "GOTO_NODE":
            if not target_id:
                fail(f"{label}: voice trigger {phrase!r} with GOTO_NODE requires target_id")
            elif target_id not in node_id_set:
                fail(f"{label}: voice trigger {phrase!r} targets unknown node {target_id!r}")
        elif action == "REVEAL_STEP" and target_id and target_id not in node_id_set:
            fail(f"{label}: voice trigger {phrase!r} targets unknown step {target_id!r}")

    for phrase, (expected_action, expected_target) in MVP_VOICE_TRIGGERS.items():
        if phrase not in triggers_by_phrase:
            fail(f"{label}: missing MVP voice trigger {phrase!r} (proposal §11.3)")
            continue
        action, target_id = triggers_by_phrase[phrase]
        if action != expected_action:
            fail(f"{label}: trigger {phrase!r} must use action {expected_action}, got {action!r}")
        if expected_target is not None and target_id != expected_target:
            fail(f"{label}: trigger {phrase!r} must target {expected_target}, got {target_id!r}")


def check_event_semantics(events: list, manifest: dict, label: str) -> None:
    global CHECKS
    CHECKS += 1
    node_ids = {node.get("topic_id") for node in manifest.get("nodes", [])}
    qa_ids = {card.get("qa_id") for card in manifest.get("qa_bank", [])}
    last_state_version = -1
    for index, event in enumerate(events):
        if not isinstance(event, dict):
            continue
        event_type = event.get("type")
        target_id = event.get("target_id")
        if event_type in {"GOTO_NODE", "REVEAL_STEP", "PIN_NODE", "FORCE_GOTO"} and target_id not in node_ids:
            fail(f"{label}[{index}]: {event_type} targets non-whitelisted node {target_id!r}")
        if event_type == "SHOW_QA_CARD" and target_id not in qa_ids:
            fail(f"{label}[{index}]: SHOW_QA_CARD targets unknown qa_id {target_id!r}")
        if event_type == "ANTICIPATING":
            candidate_action = event.get("candidate_action")
            if candidate_action == "SHOW_QA_CARD":
                if event.get("candidate_qa_id") not in qa_ids:
                    fail(
                        f"{label}[{index}]: ANTICIPATING SHOW_QA_CARD candidate_qa_id "
                        f"{event.get('candidate_qa_id')!r} is not a manifest qa_id"
                    )
            else:
                candidate_id = event.get("candidate_node_id")
                if candidate_id not in node_ids:
                    fail(
                        f"{label}[{index}]: ANTICIPATING candidate_node_id {candidate_id!r} is not a manifest node"
                    )
                if candidate_action == "REVEAL_STEP":
                    step_index = event.get("step_index")
                    node = next(
                        (n for n in manifest.get("nodes", []) if n.get("topic_id") == candidate_id),
                        None,
                    )
                    if node is not None and isinstance(step_index, int) and step_index >= len(node.get("steps", [])):
                        fail(
                            f"{label}[{index}]: ANTICIPATING REVEAL_STEP step_index {step_index} "
                            f"out of range for {candidate_id!r}"
                        )
        if event_type == "REVEAL_STEP":
            step_index = event.get("step_index")
            node = next((n for n in manifest.get("nodes", []) if n.get("topic_id") == target_id), None)
            if node is not None and isinstance(step_index, int) and step_index >= len(node.get("steps", [])):
                fail(f"{label}[{index}]: REVEAL_STEP step_index {step_index} out of range for {target_id!r}")
        if event_type == "ACTIVE_STATE_SYNC":
            if event.get("active_node_id") not in node_ids:
                fail(f"{label}[{index}]: ACTIVE_STATE_SYNC active_node_id {event.get('active_node_id')!r} is not a manifest node")
            active_qa_id = event.get("active_qa_id")
            if active_qa_id is not None and active_qa_id not in qa_ids:
                fail(f"{label}[{index}]: ACTIVE_STATE_SYNC active_qa_id {active_qa_id!r} is not a manifest qa_id")
            undo_node_id = event.get("undo_node_id")
            if undo_node_id is not None and undo_node_id not in node_ids:
                fail(f"{label}[{index}]: ACTIVE_STATE_SYNC undo_node_id {undo_node_id!r} is not a manifest node")
            version = event.get("state_version")
            if isinstance(version, int) and version <= last_state_version:
                fail(f"{label}[{index}]: ACTIVE_STATE_SYNC state_version {version} is not strictly increasing")
            if isinstance(version, int):
                last_state_version = version


def check_markdown_links() -> None:
    global CHECKS
    link_pattern = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
    fence_pattern = re.compile(r"```.*?```", re.DOTALL)
    for path in sorted(ROOT.rglob("*.md")):
        if any(part in {".git", "node_modules"} for part in path.parts):
            continue
        text = fence_pattern.sub("", path.read_text(encoding="utf-8"))
        for match in link_pattern.finditer(text):
            target = match.group(1).strip("<>")
            if target.startswith(("http://", "https://", "mailto:")):
                continue
            target_path = unquote(target.split("#", 1)[0])
            if not target_path:
                continue
            CHECKS += 1
            resolved = (ROOT / target_path.lstrip("/")) if target_path.startswith("/") else (path.parent / target_path)
            if not resolved.exists():
                fail(f"{rel(path)}: broken local link {target!r}")


def check_symlinks() -> None:
    global CHECKS
    for name in SYMLINKS:
        CHECKS += 1
        link = ROOT / name
        if not link.is_symlink():
            fail(f"{name}: expected symlink to AGENTS.md")
        elif os.readlink(link) != "AGENTS.md":
            fail(f"{name}: symlink points to {os.readlink(link)!r}, expected 'AGENTS.md'")


def main() -> int:
    manifest_schema = ROOT / "schemas" / "manifest.schema.json"
    events_schema = ROOT / "schemas" / "ws-events.schema.json"
    manifest_example_path = ROOT / "examples" / "manifest.example.json"
    events_example_path = ROOT / "examples" / "ws-events.example.json"

    # Schema files must exist and be valid JSON.
    for schema_path in (manifest_schema, events_schema):
        load_json(schema_path)

    manifest = load_json(manifest_example_path)
    events = load_json(events_example_path)

    if isinstance(manifest, dict):
        check_schema(manifest_schema, manifest, rel(manifest_example_path))
        check_manifest_semantics(manifest, rel(manifest_example_path))
    else:
        fail(f"{rel(manifest_example_path)}: expected a JSON object")

    if isinstance(events, list):
        for index, event in enumerate(events):
            check_schema(events_schema, event, f"{rel(events_example_path)}[{index}]")
        if isinstance(manifest, dict):
            check_event_semantics(events, manifest, rel(events_example_path))
    else:
        fail(f"{rel(events_example_path)}: expected a JSON array")

    check_markdown_links()
    check_symlinks()

    if ERRORS:
        print(f"FAILED ({len(ERRORS)} error(s), {CHECKS} checks):")
        for error in ERRORS:
            print(f"  - {error}")
        return 1

    print(f"OK: {CHECKS} checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
