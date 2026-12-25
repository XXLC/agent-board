# Testing, performance, and UI verification

English | [Tiếng Việt](vi/KIEM-THU.md)

## Test suite

```powershell
npm test                      # equivalent to: node --test
node --disable-warning=ExperimentalWarning --test    # suppress experimental node:sqlite warning
```

Tests use synthetic data (temporary JSONL and SQLite files created inside `.cache`), never touch real logs, and contain no real secrets or names. Currently the test suite has **284 passing tests, 0 failures** when running `node --test`. Every fixed bug has a regression test; when fixing a bug, verify by mutation that the new test actually fails against the old code (restore the old logic, run the test, then put the fix back).

Test files in `test/`:

- Scanning, parsing, merging, and performance: `board.test.mjs` (scanning, API, Host), `agy.test.mjs` (SQLite, timestamps, merging, cache), `agy-tokens.test.mjs` (`gen_metadata` protobuf decoding, 2,000,000 ceiling check, accumulating and merging agy tokens), `tokens.test.mjs` (Claude `message.id` deduplication, final Codex cumulative usage, `tokens24h`, `busyMs24h`, `tokensRunning`, `totalOnly`/`unsplit`), `codewhale.test.mjs` (`codewhale exec` commands, `deepseek-exec.mjs` wrapper and child process trees, Codewhale sessions, total-only tokens, background merging), `codex-prompts.test.mjs` (prompts), `projects.test.mjs` (project grouping, cross-project detection), `performance.test.mjs` (event-loop yielding).
- Orca integration (synthetic temp fixtures, e.g. `DuAnA/nhanh-1`): secondary Orca agy source scanning (dual-root reading, missing secondary root without errors, cross-root ID deduplication, ignoring stray files and deeper folders) and Orca worktree grouping (on-disk `.git` allowlist, deleted-worktree unique-basename fallback, Claude worktree slugs, suppressing `crossProject` for a repo's own worktree, rejecting symlink/directory/oversized/outside-root `.git` paths and self-referential relative `gitdir`).
- UI, diagram, and counters: `model-labels.test.mjs`, `activity.test.mjs`, `counters.test.mjs` (duration formatting, million/billion token units, coverage, interval union), `wake-lock.test.mjs` (Screen Wake Lock lifecycle, tab hide/show, up to 3 retries), `mindmap.test.mjs` and `mindmap-ui.test.mjs` (geometry, SSE, phase transitions), `node-text.test.mjs` (text rows inside nodes, elapsed-slot reservation, phase-text removal, project-node counters), `mindmap-sizing.test.mjs` (radius hierarchy root > lane > project > leaf, project radius ceiling, zoom-compensated font sizes, hiding secondary rows below 8 px, mutation checks), `fullscreen.test.mjs` (diagram-only `map-only` mode, F11 / two-step Esc keys, browser fullscreen detection, cross-project connector lines), `ui.test.mjs` (simulated DOM for timeline, cards, chips, and live tick).

UI tests run inside `node:vm` with a minimal DOM, so they **do not replace** checking in a real browser (fonts, animations, touch).

## Hash-based regression gate

Before modifying scanning, merging, or parsing logic, capture a result "fingerprint" and compare it again after making changes:

```powershell
$cut = [DateTimeOffset]::UtcNow.AddMinutes(-30).ToUnixTimeMilliseconds()
node --disable-warning=ExperimentalWarning scripts/fingerprint.mjs .cache/truoc.json $cut
# ... edit code ...
node --disable-warning=ExperimentalWarning scripts/fingerprint.mjs .cache/sau.json $cut   # same cutoff
```

The `sha256` hash covers id, lane, source, status, `projectKey`, `promptSource`, `start`, `end`, and `model` of **completed** runs that started before the cutoff. Matching hashes mean behavior is unchanged; differing hashes mean behavior changed (revert or explain—never update the baseline just to make it match). Two consecutive runs must produce the same hash. Choose a cutoff a few dozen minutes in the past because active sessions are still appending data. The output file contains no prompts or conversation content.

Pure UI changes must not alter the hash; adding new fields to a run (such as `tokens`, `tokenSource`, `crossProject`) does not alter the hash, whereas changing the value of any field already included in the hash does. Verified reference checkpoint on the current development dataset: cutoff `1794071641107` yields `869` completed runs with `sha256` hash `77813dd587d0b03f...` (re-measured on 2026-12-21; the code before and after the Orca changes gives the same value, and the earlier checkpoint of `2358` runs no longer reproduces even on the commit before those changes, because older session data has since disappeared).

## Performance profiling

`scripts/perf.mjs` measures against real sources plus synthetic appended data (initial scan duration, event-loop delay via `monitorEventLoopDelay`, incremental scan pass, RSS); `AGENT_BOARD_PERF_API=1` additionally measures HTTP on port 8091. Run each measurement at least twice because machine load fluctuates. Target thresholds used: initial scan around 10 seconds or less, event-loop p99 delay under 100 ms, unchanged incremental pass under 50 ms.

When a change slows down scanning, capture a CPU profile (`node --cpu-prof`) and summarize self-time by function instead of guessing; two culprits previously encountered were running `JSON.parse` with secret redaction on every line and repeatedly normalizing path strings inside matching loops.

## Other tools

- `scripts/smoke.mjs`: starts `node server.mjs`, uses `curl.exe` to check the index page, both APIs, an invalid `Host` header, and one incremental scan pass, then stops the server. Requires a free port.
- `scripts/survey.mjs`: surveys real data sources and prints only aggregate counts, field names, and model names—never log records or prompts.

When testing the server during development, set `AGENT_BOARD_PORT=8091` so you do not disturb the instance running on 8090.

## Verifying the UI in a real browser

1. Launch headless Edge or Chrome with a loopback debugging port (`--headless=new --remote-debugging-port=<port> --remote-debugging-address=127.0.0.1 --user-data-dir=<temp dir>`) and open the page via `PUT /json/new?<url>`. Anything after `#` is stripped when passed over HTTP; to open the Diagram tab, navigate via CDP `Page.navigate` to a URL ending in `#so-do`.
2. **Bring the tab to the foreground** (`Page.bringToFront` plus `Emulation.setFocusEmulationEnabled`) before measuring motion; background tabs have `document.hidden = true`, causing the page to pause animations and stop rebuilding the timeline.
3. Measure animations through `getAnimations()` using linear time `(localTime - delay) mod duration`, rather than `progress` (which has easing applied) or in-page timers in background tabs (which are throttled). Correct phase alignment tracks `Date.now() mod period` within a few dozen ms.
4. Capture screenshots via `Page.captureScreenshot`; the base64 payload is in the response. Scroll the page via `Runtime.evaluate`.
5. Close the temporary browser and delete the temporary profile directory when finished.
