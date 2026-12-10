import type { Response } from 'supertest';

export interface ParsedCookie {
  value: string;
  /** Lowercased attribute names, with values where present: "httponly", "path=/api", ... */
  attributes: string[];
}

/** Parses the Set-Cookie headers of a response, keyed by cookie name. */
export function setCookies(res: Response): Record<string, ParsedCookie> {
  const header = res.headers['set-cookie'] as string[] | string | undefined;
  const lines = header === undefined ? [] : Array.isArray(header) ? header : [header];
  const cookies: Record<string, ParsedCookie> = {};
  for (const line of lines) {
    const [pair = '', ...attributes] = line.split(';').map((part) => part.trim());
    const separator = pair.indexOf('=');
    cookies[pair.slice(0, separator)] = {
      value: decodeURIComponent(pair.slice(separator + 1)),
      attributes: attributes.map((attribute) => attribute.toLowerCase()),
    };
  }
  return cookies;
}
