#!/usr/bin/env node
/**
 * Copies a Claude Code session transcript into prompts/sessions/ exactly as saved, except for
 * literal redactions of credentials or personal data given on the command line (CLAUDE.md §6).
 *
 *   node scripts/export-claude-session.mjs <session.jsonl> <output-dir> \
 *     --redact 'secret value=<redacted-label>' [--redact ...]
 *
 * Also copies the session's sibling folder (same name without .jsonl: subagent calls, saved
 * tool output, pre-compaction snapshot) if it exists. Run it after the session has ended, so
 * the transcript is complete. Values to redact are passed as arguments, never stored here.
 * The export is refused if a redacted value remains or a JSONL line stops being valid JSON.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

const [source, outputDir, ...rest] = process.argv.slice(2);
if (!source || !outputDir || !source.endsWith('.jsonl') || !existsSync(source)) {
  console.error(
    'Usage: export-claude-session.mjs <session.jsonl> <output-dir> --redact "value=<label>" ...',
  );
  process.exit(2);
}

const redactions = [];
for (let i = 0; i < rest.length; i += 2) {
  const [value, label] = (rest[i] === '--redact' ? (rest[i + 1] ?? '') : '').split(/=(?=[^=]*$)/);
  if (!value || !label || /["\\]/.test(label) || label.includes(value)) {
    console.error(
      'Each redaction must be --redact "value=<label>" (label without quotes or backslashes).',
    );
    process.exit(2);
  }
  redactions.push({ value, label, count: 0 });
}

const sessionFolder = join(dirname(source), basename(source, '.jsonl'));
const files = [source];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else files.push(path);
  }
};
if (existsSync(sessionFolder)) walk(sessionFolder);

const problems = [];
for (const file of files) {
  const original = readFileSync(file, 'utf8');
  let text = original;
  for (const r of redactions) {
    const parts = text.split(r.value);
    r.count += parts.length - 1;
    text = parts.join(r.label);
  }
  if (file.endsWith('.jsonl')) {
    const before = original.split('\n');
    text.split('\n').forEach((line, index) => {
      if (!line.trim()) return;
      let parsedBefore = true;
      try {
        JSON.parse(before[index] ?? '');
      } catch {
        parsedBefore = false;
      }
      try {
        JSON.parse(line);
      } catch {
        if (parsedBefore) problems.push(`${file}:${index + 1} is no longer valid JSON`);
      }
    });
  }
  for (const r of redactions)
    if (text.includes(r.value)) problems.push(`${file} still contains a redacted value`);
  const target =
    file === source
      ? join(outputDir, basename(source))
      : join(outputDir, basename(sessionFolder), relative(sessionFolder, file));
  if (problems.length === 0) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Exported ${files.length} file(s) to ${outputDir}`);
for (const r of redactions) console.log(`  ${r.label}: ${r.count} replacement(s)`);
