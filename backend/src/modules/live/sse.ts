/** One Server-Sent Events message: a named event with JSON data, ended by a blank line. */
export function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A comment line: keeps idle connections (and proxies) open; EventSource ignores it. */
export function sseComment(text: string): string {
  return `: ${text}\n\n`;
}
