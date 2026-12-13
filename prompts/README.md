# AI chat history

The complete record of the AI use on this assessment, as the assignment requires.

## `sessions/`: the Claude Code session, exactly as saved

Only one AI tool was used: **Claude Code** (Anthropic), in one long session from the first commit
onwards (started 2026-12-10). Claude Code saves every session as a JSON Lines transcript; the file
here is that transcript, copied unchanged, with its sibling folder of saved tool output.

- `sessions/33a0636d-ce1d-4ab1-b790-5f070fc27382.jsonl`: one JSON object per line, holding every
  message, tool call, tool result and context summary, in order. When the context filled up, Claude
  Code wrote a summary into the same transcript and carried on. The summaries are part of the saved
  file; nothing was removed.
- `sessions/33a0636d-ce1d-4ab1-b790-5f070fc27382/`: tool output that Claude Code stored beside the
  transcript.

It was copied with `scripts/export-claude-session.mjs`. That script replaces literal values given on
the command line and refuses to write the copy if a value remains, or if a line stops being valid
JSON. The only replacements are personal data:

| Replaced                                    | With               |
| ------------------------------------------- | ------------------ |
| My email address                            | `<redacted-email>` |
| Parts of that email address on their own    | `<redacted-name>`  |
| My macOS username (in local file paths)     | `<user>`           |

No credentials needed redacting: the real values in `backend/.env` were checked and never appear in
the history (only the placeholders from `.env.example` do). The demo passwords in the main README are
public on purpose.

Other Claude Code sessions on the same machine predate this repository and never mention it, so they
are not included.

## `phase-prompts/`: the instructions I wrote for each phase

The prompts I gave Claude Code at the start of each phase (requirements, architecture, foundation,
authentication, events, booking, frontend, hardening, submission, and the V2 phases). They are also
in the session transcript; these copies are easier to read. Shorter requests made during the work
(bug reports, design choices, approvals) are only in the transcript.

## Reading the transcript

Each line is a JSON object. To list the user messages, for example:

```bash
jq -r 'select(.type == "user" and (.message.content | type) == "string") | .message.content' \
  prompts/sessions/33a0636d-ce1d-4ab1-b790-5f070fc27382.jsonl
```

## How the copy was made

The transcript keeps growing until the session ends, so it is exported again after the last
message, with the same command (the personal values are typed on the command line, never stored):

```bash
node scripts/export-claude-session.mjs \
  ~/.claude/projects/<encoded-home-dir>/33a0636d-ce1d-4ab1-b790-5f070fc27382.jsonl prompts/sessions \
  --redact "<email>=<redacted-email>" --redact "<email name part>=<redacted-name>" \
  --redact "<username>=<user>"
```
