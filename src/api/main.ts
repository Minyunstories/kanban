import { readFileSync } from 'node:fs'
import { apiFromEnv, errorMessage, HELP, runCli } from './cli'

/** Entry of claude/kanban.mjs (built with `npm run build:api`). */
async function main() {
  const argv = process.argv.slice(2)
  if (argv.length === 0 || ['help', '--help', '-h'].includes(argv[0])) {
    process.stdout.write(HELP)
    return
  }
  try {
    const output = await runCli(argv, {
      api: apiFromEnv(process.env),
      cwd: process.cwd(),
      readInput: (path) => readFileSync(path === '-' ? 0 : path, 'utf8'),
    })
    process.stdout.write(typeof output === 'string' ? output : `${JSON.stringify(output, null, 2)}\n`)
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ error: errorMessage(error) }, null, 2)}\n`)
    process.exitCode = 1
  }
}

void main()
