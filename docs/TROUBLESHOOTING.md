# Troubleshooting

English | [Tiếng Việt](vi/XU-LY-SU-CO.md)

## Server

| Symptom | Common cause | Resolution |
| --- | --- | --- |
| `agent-board start` reports port in use | another process holds port 8090, or multiple Agent Board instances are running | set a different `AGENT_BOARD_PORT`; or manually stop the `node.exe` process with `server.mjs` in its command line |
| Blank page or shows "đang kết nối lại" (reconnecting) | server has not finished its initial scan, or has stopped | `agent-board status`; check `.cache\server.log` |
| Server exits unexpectedly | uncaught error in a data source | `server.mjs` catches process-level errors and logs them; check `.cache\server.log` |
| Initial scan is very slow | machine is busy, or a change increased per-line cost | profile with `scripts/perf.mjs`, compare hashes with `scripts/fingerprint.mjs` (see [TESTING.md](TESTING.md)) |
| `agent-board` is not recognized | updated PATH has not taken effect in the current terminal | open a new command-line window; verify the `bin` directory is in the user PATH |

## System and browser pitfalls on Windows

- **Port 8090 vs. test ports 8091/8092**: port `8090` is reserved for the background `agent-board` instance serving the user. During development, when running `scripts/perf.mjs`, `scripts/smoke.mjs`, or starting a test server manually, always set `AGENT_BOARD_PORT=8091` (or `8092`) so you do not stop, claim, or disrupt the `8090` instance.
- **Do not trust `netstat` or `Get-NetTCPConnection` to conclude a loopback port is free**: on the development machine `netstat` did not print a `LISTENING` line for port 8090 and `Get-NetTCPConnection` did not list all listeners. The `agent-board` command checks port availability by attempting a real bind (`EADDRINUSE`) and identifies processes by command line.
- **Screen Wake Lock requires a visible tab**: the browser only grants a screen wake lock while in diagram-only mode (`F11`) with the tab visible (`!document.hidden`). Switching tabs or minimizing the window automatically releases the lock (status `"đang chờ (tab ẩn)"`, meaning "waiting (tab hidden)") and re-acquires it when the tab becomes visible again. If policy denies acquisition more than 3 times, it stops at `"bị chặn"` (blocked; exit and re-enter `F11` to retry). Wake Lock does not prevent manual lock or lid close; whether OS idle policy can override Wake Lock remains unverified.
- **Background headless Edge/Chrome pauses animations and live counters**: a tab opened in the background has `document.hidden = true`, causing the page to set `data-motion-paused="true"` (pausing all CSS animations), stop the 1-second live counter (`tickCounters`), and fail to acquire Wake Lock. Automated UI checks must call `Page.bringToFront` together with `Emulation.setFocusEmulationEnabled` (see [TESTING.md](TESTING.md)).
- Some shell heredocs swallow `\`: Windows paths in tests turn into `D:Workspace...`. Use `/` in tests or write files via editor tools.

## Data

- **What "Chưa đọc được token" (Tokens unavailable) means**: distinct from `"0 token"` (where the source provided valid metrics totaling 0). `"Chưa đọc được token"` appears when no run in scope has token metrics (`runsWithTokens = 0`, or `run.tokens = null`). In the two `Opus`/`Argon` (`agy`) lanes, the usual cause is that the conversation has no completed model call yet to write a `usage` block into `gen_metadata`; in the `DeepSeek` lane, the usual cause is that there is no Codewhale session file to read tokens from (`codewhale exec` runs without `--auto` are not saved as sessions, and no `usage` block has been observed in command output), the delegation command has not matched a session, or the session file does not have `metadata.total_tokens > 0`; in `Claude`/`Codex`, the usual cause is an unmatched `claude-tool` delegation command, a rollout file without a `token_count` / `token_usage_record` event yet, or a run detected only via a live process.
- **End timestamps in the future, abnormally long bars**: agy timestamps were extracted from the wrong place. Timestamps must only be read from the first field of `steps.metadata` and capped at mtime plus 60 seconds (see [DATA-SOURCES.md](DATA-SOURCES.md)). Never deep-scan raw bytes.
- **Codex prompt shows `2` or `*`**: a redirection operator was mistaken for the prompt. The parser must skip `2>&1`, `*>`, `>`, `|`.
- **Every project appears as a raw slug (`d--...`)**: the project root could not be inferred because logged cwds wander; the resolver must pick the observed cwd whose slug matches the directory name.
- **Gemini lane shows Flash models, Antigravity Claude lane shows Sonnet**: not a bug; lanes are tied to the provider and each run records its own model. Only a model from a different provider than the lane is labeled "model khác tên làn" (model differs from lane).
- **DeepSeek lane shows duration 0, total-only tokens (input/output not split), and project "Không rõ dự án" (Unknown project) on runs read from Codewhale sessions**: not a bug; the code derives the time span from `metadata.created_at`, `metadata.updated_at`, and `journal.entries[].created_at` (plus shifting start back by `metadata.cumulative_turn_secs` when positive, not yet observed in practice), but in measured real data (2026-11-12) `created_at` equals `updated_at` so standalone sessions without distinct `journal.entries[].created_at` timestamps have a duration of 0; `metadata.total_tokens` does not split input/output and has not been reconciled against DeepSeek billing so it is kept only as a combined total (`totalOnly`, without fabricating component splits); and sessions cannot be matched to a Claude delegation when invoked by another session (agy, Codex) or run in a temporary directory.
- **Codex shows "Chưa rõ model" (Unknown model) on some delegations**: the command in Claude logs did not pass `-m` and could not be matched to a rollout; the board does not guess.
- **agy conversations show status "chưa rõ" (unknown)**: the final status code in the DB does not distinguish success from error.
- **Manually started server cannot be stopped with `agent-board stop`**: the command looks up the PID file first and then scans command lines; if multiple overlapping instances cannot be disambiguated, it refuses to stop them.

## Tool quotas

When Codex or agy reports `usage limit`, `RESOURCE_EXHAUSTED`, or 429, the tool itself is out of quota rather than Agent Board failing; the run is displayed as "hết quota" (out of quota, diagonal stripes). Quota is detected via keywords in the result, so false positives can occur when the text is merely discussing quotas.
