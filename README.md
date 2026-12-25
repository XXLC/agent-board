English | [Tiếng Việt](README.vi.md)

# Agent Board

A local dashboard for AI coding sessions running on your machine: **Claude Code**, **Codex**, **Antigravity Claude** (Claude running via agy), **Gemini** (Gemini running via agy), and **DeepSeek** (Codewhale CLI). It answers three questions: who is working on what right now, whom Claude has delegated tasks to and how they turned out, and the history of delegations over time and across projects.

The web page runs at `http://127.0.0.1:8090`, only reads data already on the machine, makes no external network calls, and installs no packages (Node 24 or later, using the built-in `node:sqlite`). The web interface is in Vietnamese; documentation defaults to English in `docs/` (with a Vietnamese version in `docs/vi/`).

## What is on the page

- **Status cards and counters** for each lane: running or idle, model and reasoning effort, current task, project, duration, and 24-hour total tokens (along with a 24-hour chip strip and a chip strip for the selected range/filters). The Codex card also includes a "Cấu hình hiện tại" (Current configuration) line.
- **Timeline** ("Dòng thời gian"): one row per lane, one bar per delegation (success, error, out of quota, running, and unknown are distinguished by patterns rather than color alone). Time ranges of 6 hours ("6 giờ"), 24 hours ("24 giờ"), 7 days ("7 ngày"), and 30 days ("30 ngày"); filters by lane ("Làn"), model ("Model"), project ("Dự án"), and cross-project ("Giao chéo").
- **Diagram** ("Sơ đồ"), a radial mindmap: Claude at the center, four branches for Codex, Antigravity Claude, Gemini, and DeepSeek, then projects, then individual delegations; node sizes follow the hierarchy `root > lane > project > leaf` with time/token counters and zoom-compensated font sizes. Includes "Căn giữa" (Center, fits the core), "Xem tất cả" (Show all, fits all leaves), and a **diagram-only fullscreen** mode ("Toàn màn hình" / `F11`, exit with `Esc`, keeps the screen awake via Screen Wake Lock).
- **Cross-project delegation**: when Claude in project A delegates a task to a model working in project B, the card shows "A → B", the bar and leaf carry a small arrow, the diagram draws a dashed curved line to the target project (shown automatically while running or when clicking the leaf), the detail panel states both projects, and there is a dedicated filter ("Giao chéo").
- Live updates over SSE, light/dark theme, reduced-motion and keyboard support, usable on narrow screens.

Details for each part are in [docs/USER-INTERFACE.md](docs/USER-INTERFACE.md).

## Running

Requires Windows (process scanning uses PowerShell), Node 24+, and at least one of the sources: Claude Code, Codex CLI, Antigravity CLI (`agy`), Codewhale CLI.

```powershell
node --version                # 24 or later
node server.mjs               # run in foreground, Ctrl+C to stop
```

Background `agent-board` command (add the `bin` directory to your user `PATH` once, then open a new command-line window):

```powershell
agent-board start      # run in background, log at .cache\server.log
agent-board stop       # stop
agent-board restart
agent-board status     # exit code 0 = running, 3 = not running
```

Change the port with the `AGENT_BOARD_PORT` environment variable (default 8090). The initial scan takes a few seconds (around 480 MB of logs); the page shows progress while scanning.

## Data and privacy

Read-only, from the running user's home directory:

| Source | Location | Used for |
| --- | --- | --- |
| Claude Code | `~/.claude/projects/*/*.jsonl` | Claude activity segments, per-message tokens, delegation commands (`codex exec`, `agy --model`, `codewhale exec` / `codew` alias, `node deepseek-exec.mjs` wrapper) and their results |
| Codex | `~/.codex/sessions/**/rollout-*.jsonl`, two keys in `~/.codex/config.toml` | timestamps, model, effort, prompt, cumulative tokens, and result of each Codex run |
| Antigravity (`agy`) | `~/.gemini/antigravity-cli/conversations/*.db`, `%APPDATA%\orca\agy-sessions\<session>\conversations\*.db` | model, timestamps, working directory, and tokens (`gen_metadata`) of each conversation |
| Codewhale | `~/.codewhale/sessions/*.json` | session ID, model, working directory, timestamps, first prompt, and tokens (`usage` / `metadata.total_tokens`) of each session |
| Processes | PowerShell `Get-CimInstance Win32_Process` every 3 seconds | live "running" signal |

Agents running inside **Orca** are recognized automatically: the board also reads Orca's read-only agy conversation databases and groups Orca worktrees (`~/orca/workspaces/<repo>/<worktree>`) back into their root repository project (without touching any other Orca files).

Safety principles (details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)): listens only on `127.0.0.1` and rejects unfamiliar `Host` headers; prompts have secret patterns redacted and are truncated, and no conversation content is written to disk; source data is inserted into the DOM via `textContent`; file paths taken from untrusted data are read only within an allowlist; no key-based decryption, no keyring reads, and no calls to the agy daemon.

## Known limitations

- Several conclusions are **inferred** from data structures without an official schema (agy conversations and token counts, end times of background commands, matching Claude commands to Codex rollouts). The confidence level of each inference is documented in [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md).
- The final status code of an agy conversation does not distinguish success from error, so standalone agy conversations keep the "chưa rõ" (unknown) status; Claude Code delegations matched to an agy conversation keep the status recorded by Claude Code.
- Lanes are tied to the provider rather than a single model: all `gemini-*` models belong to the Gemini lane (the list is only an example: Flash by default under the model selection policy, Argon, Carbon, Neon, Hydrogen, Pro, Orchestrator) and the Antigravity Claude lane runs all Claude models (Sonnet by default, Opus, Haiku); each run always records its actual model, and only a model from a different provider than the lane is marked "model khác tên làn" (model differs from lane).
- DeepSeek lane: delegations are detected from `codewhale exec` commands (including `codewhale.cmd` and the `codew` alias) in Claude Code logs; executions are read from Codewhale sessions in `~/.codewhale/sessions`. For session files, the scanner derives the time span from `metadata.created_at`, `metadata.updated_at`, and `journal.entries[].created_at`, and shifts the start back by `metadata.cumulative_turn_secs` when positive; however, in measured real data (2026-11-12), `created_at` equals `updated_at` and `cumulative_turn_secs > 0` has not yet been observed in practice (so its semantics remain unverified), leaving standalone sessions without distinct `journal.entries` timestamps with a duration of 0 (when merged with a Claude command, the time span combines both sources). Standalone sessions keep a final status of `unknown`; tokens are read from a detailed `usage` block if present (not yet observed in practice), and otherwise taken from `metadata.total_tokens` as a "total-only" figure (shown as "Tổng: N token (số liệu gộp của phiên, chưa tách vào/ra)", meaning "Total: N tokens (combined session figure, input/output not split)"; likely cumulative across turns, though not yet reconciled against DeepSeek billing). Delegations via the `node deepseek-exec.mjs` wrapper (project from `--cwd`) are also detected; for background tasks, a session is matched to the delegation when it falls within the run window even if the completion notification arrives late. Toolless `exec` runs (plain replies) are not saved as sessions by Codewhale, so they are only visible through the Claude command.
- Windows only; some timestamps are displayed in Vietnam time (UTC+7).

## Development

```powershell
npm test                                  # or: node --test
node scripts/fingerprint.mjs <out.json> <cutoff_epoch_ms>   # regression gate
```

The test suite uses synthetic data and never touches real logs. Before modifying scanning or merging logic, capture a result "fingerprint" and compare it afterwards; see [docs/TESTING.md](docs/TESTING.md). Rules for people and agents working in this repo are in [AGENTS.md](AGENTS.md) (in Vietnamese). Common issues are in [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Documentation

English documentation (default) is in `docs/` (Vietnamese version in `docs/vi/`):

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): data flow, processes and worker threads, API, security, performance.
- [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md): each source, matching rules, projects, prompts, models, confidence levels.
- [docs/USER-INTERFACE.md](docs/USER-INTERFACE.md): cards, timeline, diagram, delegating/working states, accessibility.
- [docs/TESTING.md](docs/TESTING.md): test suite, hash-based regression gate, performance profiling, browser UI checks.
- [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md): pitfalls encountered and how to handle them.

## License

MIT. See the [LICENSE](LICENSE) file.
