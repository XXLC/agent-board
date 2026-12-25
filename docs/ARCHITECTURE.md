# Architecture

English | [Tiếng Việt](vi/KIEN-TRUC.md)

## Data flow

```mermaid
flowchart LR
    CJ["~/.claude/projects<br/>*.jsonl"] --> S
    CX["~/.codex/sessions<br/>rollout-*.jsonl"] --> S
    CW["~/.codewhale/sessions<br/>*.json"] --> S
    AG["~/.gemini/antigravity-cli<br/>conversations/*.db"] --> A["AgySource<br/>worker thread, read-only"]
    AO["%APPDATA%/orca/agy-sessions<br/>*/conversations/*.db"] --> A
    A --> S["Scanner<br/>in-memory index"]
    PR["PowerShell<br/>Win32_Process / 3s"] --> S
    CF["~/.codex/config.toml<br/>2 keys"] --> S
    S --> API["server.mjs<br/>/api/state, /api/runs, /events"]
    API --> UI["public/<br/>cards, timeline, diagram"]
```

Every source is read-only. The index lives in memory; restarting rescans from scratch. `bin/agent-board.mjs` only controls the process (run in background, stop, status) and does not read data.

## Components

| File | Role |
| --- | --- |
| `server.mjs` | GET-only HTTP, SSE, serves `public/`, checks `Host`, catches process-level errors so a faulty source does not crash the board |
| `lib/scanner.mjs` | orchestrates scanning: discovers files, reads appended bytes, builds the run list, emits `change` events |
| `lib/scan-workers.mjs`, `lib/scanner-worker.mjs` | pool of up to 4 worker threads used only for a large initial scan; each file is still processed sequentially |
| `lib/parsers.mjs` | parses delegation commands, extracts Codewhale output, redacts secrets, merges Codex (`mergeCodex`) and Codewhale (`mergeCodewhale`), model-to-lane routing rules, prompts |
| `lib/agy.mjs` | reads agy SQLite from both the standard directory and the optional secondary Orca agy source (read-only, dedicated thread, deduplicating matching conversation IDs), decodes protobuf fields (timestamps, prompt, working directory, tokens), merges with Claude commands |
| `lib/tokens.mjs` | normalizes and accumulates tokens for Claude, Codex, agy, and Codewhale; computes `tokens24h`, `busyMs24h`, `tokensRunning` |
| `lib/projects.mjs` | resolves projects by Claude project directory, projects outside Claude, Orca worktree grouping (via `lib/worktrees.mjs`), cross-project delegations, and "không rõ" (unknown) reasons |
| `lib/worktrees.mjs` | resolves Orca worktree directories under `<home>/orca/workspaces/` back to their root repository by reading only the worktree `.git` pointer file under an allowlist, falling back to a unique matching repository name when the worktree has been deleted |
| `lib/prompt-files.mjs` | reads the first line of prompt files under an allowlist |
| `lib/processes.mjs` | polls processes whose names match `agy`, `codex`, `codewhale`, `codew`, `claude`, `node` and filters command lines invoking active `agy`, `codex`, `codewhale`/`codew` runs (skipping the `deepseek-exec.mjs` wrapper because its spawned `codewhale` child already represents the run, avoiding double-counting) |
| `lib/codex-config.mjs` | reads strictly the two keys `model` and `model_reasoning_effort` |
| `public/` | plain frontend (`app.js`, `mindmap.js`, `mindmap-layout.js`, `counters.js`, `wake-lock.js`, `model-labels.js`, `activity.js`, `styles.css`) |
| `bin/agent-board.mjs`, `bin/agent-board.cmd` | `start`, `stop`, `restart`, `status` commands |
| `scripts/` | development tools: `fingerprint`, `perf`, `smoke`, `survey` (see [TESTING.md](TESTING.md)) |

## Incremental scanning

- JSONL files are streamed, tracking byte offsets and reading only appended data every 5 seconds; new files are discovered every 30 seconds. Incomplete trailing lines are re-read on the next pass; lines exceeding 16 MiB are skipped with a warning.
- Codewhale session files (`~/.codewhale/sessions/*.json`, ignoring `session_boot_owners.json`; new files discovered every 30 seconds) check size, mtime, and inode every 5 seconds; because each file is a single JSON document, when changed its index entry is reset and the whole file is re-read and re-parsed on the main thread (skipping empty files or files exceeding 16 MiB).
- agy conversations check `.db` and `.db-wal` fingerprints (size, mtime) every 5 seconds across both the standard agy directory and the optional secondary Orca agy source (a missing Orca directory or unset `APPDATA` is ignored quietly without raising scan errors), sharing the same parsing and worker pipeline; only changed files are re-parsed. Overlapping `refresh()` calls coalesce into one.
- Windows processes are queried via PowerShell every 3 seconds, never running two polls concurrently.
- During the initial scan, `rebuild()` (rebuilding the run list) runs at most every 5 seconds because its cost scales with the number of runs; scan progress is still published every 400 ms. Long synchronous work is sliced into roughly 15 ms chunks that yield to the event loop.
- Cheap pre-filtering on raw strings before `JSON.parse`, lazy secret redaction (redacting only when producing output), single-pass path normalization per run, and indexed matching instead of nested O(R×C) loops.

## API

`GET` only:

- `/api/state`: state of the five lanes (with `models24h`, `models7d`, `tokens24h`, `busyMs24h`, `tokensRunning`), scan progress (with statistics, including `crossProjects`), current Codex configuration.
- `/api/runs?from=ISO&to=ISO`: delegations and activity segments within the range; prompts already redacted; includes `tokens`, `tokenSource`, the `crossProject` flag, and `workProject*` fields when delegating across projects (details in [DATA-SOURCES.md](DATA-SOURCES.md)).
- `/events`: SSE pushing state whenever it changes, with a 15-second heartbeat.

Internal lane codes are `Claude`, `Codex`, `Opus`, `Argon`, `DeepSeek`; display names ("Claude Code", "Antigravity Claude", "Gemini", "DeepSeek") exist only in the frontend (`public/model-labels.js`). The "giao/làm" (delegating/working) phase (`public/activity.js`) is derived on the frontend and is not stored in scanned data.

## Security and privacy

- Listens only on IPv4 loopback `127.0.0.1`. `Host` must be `127.0.0.1:<port>` or `localhost:<port>`, otherwise returns 403 (DNS rebinding protection). CORS is not enabled. Sets `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and a strict CSP (`default-src 'self'`).
- Log data is untrusted: every string is inserted into the DOM via `textContent`/`setAttribute`, never `innerHTML`.
- Prompts have secret patterns redacted (long tokens, `Bearer`, `sk-`, `token=`...) and are truncated (200 characters in details, 120 on cards) before being kept in the index. Pattern redaction is a simple safeguard, not a complete secret classifier. Raw process command lines and conversation contents are never written to disk or logs.
- Prompt file paths come from logs, so they are read only when located under `<temp dir>/claude` or `~/.claude/projects`, without following symlinks (checking every path component, `O_NOFOLLOW`, matching inode before and after opening), up to 1 MiB, reading the first 8 KiB. Orca worktree `.git` files are read under the same allowlist discipline: only under `<home>/orca/workspaces/<repo>/<worktree>` (at most two levels below the workspaces root), regular files only (no directories or symlinks, `lstat` per component, `O_NOFOLLOW`, matching `ino`/`dev`), capped at 4,096 bytes, reading only the first `gitdir:` line; `.git` paths outside that root are never read.
- agy: opens SQLite with `new DatabaseSync(path, { readOnly: true })` for both the standard directory and the secondary Orca agy source (`%APPDATA%\orca\agy-sessions\<session>\conversations\*.db`, strictly one session level deep). No key-based decryption, no keyring reads, no calls to the Antigravity daemon, no external agy reader tools, and no reads of any other file under the Orca directory (such as `agent-session-domain.db`, `orchestration.db`, `ai-vault`, encrypted/key/token files, `terminal-history`, `brain/`, or `annotations/`). Selects only required columns; step payloads are selected only for step type 14.
- Codex configuration: read line by line to extract only the two keys `model` and `model_reasoning_effort`; the rest of the file is neither parsed nor stored.

## Performance (sample measurements)

On the development machine, the initial scan reads around 480 MB of logs in roughly 6 to 9 seconds when idle; maximum event-loop delay is around 60 to 80 ms; an incremental scan with no changed files takes under 50 ms; RSS is roughly 220 MiB. Actual numbers depend on hardware and log volume; measurement details are in [TESTING.md](TESTING.md).
