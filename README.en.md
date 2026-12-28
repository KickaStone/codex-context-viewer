# Codex Context

[简体中文](README.md) · English

Codex Context is a local viewer for inspecting what went into each Codex request, how context usage changed, and how agents worked together. It is an independent Codex port of [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context).

This project started with a debugging need. When Codex seems to lose track of earlier instructions, a tool result takes up more space than expected, or a session is compacted, you can go back to the relevant request and inspect the inputs, tool results, and changes in window usage.

The project includes an installable Codex plugin, a command-line tool, and a browser viewer. The prebuilt package runs on **Node.js 22.15 or later**. It requires neither an API key nor an `npm install`.

## Quick start with Codex

In a Codex chat running on the machine with your session logs, attach this README or share its [GitHub link](https://github.com/KickaStone/codex-context-viewer/blob/main/README.en.md). This request can be copied into the chat.

```text
Follow this README to install Codex Context Viewer on this machine. Verify the installation, open the context viewer for this chat, and give me the clickable local link.
```

Codex can download the prebuilt ZIP from [GitHub Releases](https://github.com/KickaStone/codex-context-viewer/releases/latest), extract it to a directory you plan to keep, run `npm run plugin:install` there, and get the local link with `npm run open -- --no-open`. Plugin installation requires a version of Codex CLI that supports `codex plugin`.

![Codex Context session statistics, request timeline, and context browser shown with synthetic demo data](docs/context.png)

## Open the viewer from a terminal

Run one of these commands from the repository root or the extracted release directory.

```bash
# Try the viewer with synthetic demo data
node plugins/codex-context/dist/context.cjs open --demo

# Browse all local sessions
npm run open -- --overview

# Open the current Codex session, or the overview from a regular terminal
npm run open
```

Use a browser on the same machine. To open the viewer in a different browser on that machine, copy the full link printed by the command. The link contains a local access key. Keep it private. The viewer removes the key from the address bar after loading and stores it for that browser tab.

## Install and use the Codex plugin

Run the installation command from the repository root or extracted release directory.

```bash
npm run plugin:install
```

In a new Codex chat, type `$` and look for **Codex Context**. The registered skill name tested with Codex CLI 0.180.0 is `$codex-context:context`. If the desktop app has yet to refresh its plugin list, restart it and open a new chat.

| Task | Example Codex request |
| --- | --- |
| Open the current session | `$codex-context:context Open the context viewer for this chat` |
| Keep context details beside the chat | `$codex-context:context Open the quick panel` |
| Investigate usage across sessions | `$codex-context:context Open Context insights` |
| Inspect subagent activity | `$codex-context:context Open Fleet for this chat` |
| Get a summary in chat | `$codex-context:context Summarize the current window, cumulative usage, and changes across the last six steps` |

The skill opens a local web viewer with a full dashboard and a quick panel. The **Codex ↗** link can open the original chat when the desktop app handles `codex://` links. Session details also offer a `codex resume` command. The terminal commands work independently for clients without plugin support. [Codex plugin documentation](https://learn.chatgpt.com/docs/plugins) · [Desktop commands and links](https://learn.chatgpt.com/docs/app/commands)

### Update or uninstall

Keep the installation directory because the local marketplace points to it. To update, stop the running viewer, update the files in that directory, and run `npm run plugin:install` again. If you edit the source, run `npm run build` before reinstalling.

```bash
node plugins/codex-context/dist/context.cjs stop
node plugins/codex-context/dist/context.cjs stop --demo
npm run plugin:remove
```

The uninstall script removes `codex-context@codex-context-local` and its local marketplace registration. Use **Reset defaults** in the viewer settings to revert browser preferences.

## What you can inspect

| View | Use it to inspect |
| --- | --- |
| [Context insights](docs/overview.png) | Seven-day usage, activity heatmap, cache hit rate, active time, estimated cost, and tool or skill rankings. Filter by date, workspace, archive status, or session type. |
| [Context](docs/context.png) | Cumulative token usage, current window occupancy, timing, tool calls, skill loads, and sampled rate-limit data. |
| Request timeline | Input by step or turn, total size or change from the previous point, and overlays for duration, cache, or output speed. Zoom or jump to the largest increase, largest drop, or slowest request. |
| [Context browser](docs/browser.png) | System prompts, tool definitions, user messages, injected context, skills, assistant messages, and tool results. Search full text, compare steps or turns, inspect tool arguments and outputs, and view inline images. |
| [Events, files, and commands](docs/activity.png) | Compaction, rollback, model changes, tool failures, file activity, patches, command output, exit codes, and timing. |
| [Fleet](docs/fleet.png) | Parent and child agents, per-agent usage, assignment details, collaboration, and reports. |
| [Quick panel](docs/panel.png) | Recent requests, current context composition, the context browser, and related agents in a view suited to a narrow window. |
| Session history and exports | Earlier messages, including content removed by compaction and still present in the logs. Export session statistics as JSON, steps as CSV, or a context summary as Markdown. Statistics exports omit message bodies, paths, tool arguments, and commands. |
| Settings | English or Simplified Chinese, light or dark theme, density, refresh behavior, chart defaults, sorting, and model prices. Preferences are stored in the local browser. |

### Trace a context spike

1. Select **Max growth** on the timeline to pin the request with the largest increase.
2. In the context browser, choose **vs step** and **Delta**, then sort by **Size**. Expand a tool result to see its arguments and output.
3. Select **Max drop** and check the **Context events** panel for a compaction or rollback. Select an earlier step to inspect the input before that event.
4. Return to the current view or open **Fleet** to check which agents contributed to usage.

Use `Ctrl+K` or `⌘ K` to search sessions. With the timeline focused, use the arrow keys to move, `Home` and `End` to jump to the ends, and `Esc` to unpin. Hold `Ctrl`, `⌘`, or `Alt` while scrolling to zoom. Hold `Shift` while scrolling or use a horizontal trackpad gesture to pan.

## Command-line reference

Run these examples from the project or extracted release directory.

```bash
# Run in the foreground and print the local link
npm start -- --no-open

# List recent sessions and summarize a session
node plugins/codex-context/dist/context.cjs list --limit 10
node plugins/codex-context/dist/context.cjs summary --session latest
node plugins/codex-context/dist/context.cjs summary --session THREAD_ID --json

# Choose a Codex data directory, a random port, or a specific view
npm run open -- --home /path/to/codex-home --overview --port 0
npm run open -- --session THREAD_ID --panel
npm run open -- --session THREAD_ID --fleet

# Print the link to the running viewer or stop it
node plugins/codex-context/dist/context.cjs status
node plugins/codex-context/dist/context.cjs stop
```

- The data directory comes from `--home`, then `CODEX_HOME`, then `~/.codex`. Pass a thread ID explicitly when opening a specific session from a custom data directory. `--session current` uses `CODEX_THREAD_ID`, and `--session latest` selects the most recent unarchived main session.
- `open` reuses the viewer for the same data directory. The default ports are 43127 for real sessions and 43128 for the demo. `--port 0` selects a free port for a new instance. `--no-open` prints the link without launching a browser.
- The real-session viewer stays running by default. The background demo shuts down after 30 idle minutes. Set `--idle 10` for a ten-minute timeout or `--idle 0` to disable it. Use the same `--home` or `--demo` option when checking status or stopping a custom instance.
- Run `npm run open` again for a fresh link after stopping the viewer or restarting your computer. The UI checks for log updates every four seconds by default and pauses polling while the tab is hidden.

## Data, privacy, and measurement

- The viewer reads `sessions/`, `archived_sessions/`, and the optional `session_index.jsonl`. It supports JSONL, Zstandard, gzip, and session logs with history references. It can show only data available locally.
- Usage totals come from Codex records where available. Context composition, window occupancy, and cost include estimates. Cached input is already part of input, and reasoning output is already part of output. API price estimates may differ from subscription charges. [Data sources and calculations (Chinese)](docs/measurement.md)
- The viewer is read-only and listens on `127.0.0.1`. It serves bundled assets locally. It does not upload logs, execute HTML from session messages, fetch remote images from recorded Markdown, or read a file merely because its path appears in a log.
- A valid viewer link grants access to readable sessions in the selected Codex directory on that machine. Keep the link and session screenshots private. CLI listings can include session titles, and export filenames can include thread IDs.

## Development and verification

```bash
npm ci
npm run build
npm test

# Browser checks require Chromium, or set CHROMIUM_PATH to an existing browser
npx playwright-core install chromium
npm run check

# Optional plugin integration check with an isolated Codex directory
npm run test:plugin

# Optional aggregate usage check against local logs
npm run audit:local

# Regenerate synthetic screenshots and build a release ZIP (requires Info-ZIP)
npm run screenshots
npm run release
```

- [`src/core/`](src/core/) handles log interpretation, timing, usage, and activity.
- [`src/server/`](src/server/) handles decompression, session history, the in-memory index, the local server, and the CLI.
- [`src/client/`](src/client/) contains the React viewer. Builds are written to [`plugins/codex-context/dist/`](plugins/codex-context/dist/).
- [`tests/`](tests/) uses synthetic logs. `npm run check` runs type checking, unit tests, a build, and Playwright end-to-end tests.

## Credits and license

Thanks to bowenliang123 and the dsh-context contributors. This port preserves the upstream dashboard organization and color palette and adapts its command scanner, treemap, name colors, and text diff. [Upstream source used for the port](https://github.com/bowenliang123/dsh-context/tree/6d7268877ad24099bb74d5685522a3735f68baeb)

Licensed under [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attribution and [THIRD_PARTY_LICENSES.txt](plugins/codex-context/THIRD_PARTY_LICENSES.txt) for bundled dependency licenses.
