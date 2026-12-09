// The few Node APIs the Claude API uses (the app itself has no Node types).
declare module 'node:fs' {
  export function existsSync(path: string): boolean
  export function readFileSync(path: string | number, encoding: 'utf8'): string
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void
  export function mkdtempSync(prefix: string): string
  export function writeFileSync(path: string, text: string): void
}
declare module 'node:os' {
  export function tmpdir(): string
}
declare module 'node:path' {
  export function dirname(path: string): string
  export function join(...parts: string[]): string
  export function resolve(...parts: string[]): string
}
declare const process: {
  argv: string[]
  env: Record<string, string | undefined>
  exitCode?: number
  cwd(): string
  stdout: { write(text: string): boolean }
}
