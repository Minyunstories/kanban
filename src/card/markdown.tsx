import { Fragment, type ReactNode } from 'react'

/**
 * A small, safe Markdown subset for card descriptions: headings (#, ##, ###), lists (-, *, 1.),
 * „- [ ]“ / „- [x]“, quotes (>), **fett**, *kursiv*, ~~durchgestrichen~~, `Code`, [Text](Link)
 * and bare web addresses. Nothing is inserted as HTML.
 */
export function renderMarkdown(text: string): ReactNode[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let index = 0
  let key = 0
  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index++
      continue
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      const level = heading[1].length
      const content = inline(heading[2], `h${key}`)
      blocks.push(level === 1 ? <h4 key={key++}>{content}</h4> : level === 2 ? <h5 key={key++}>{content}</h5> : <h6 key={key++}>{content}</h6>)
      index++
      continue
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line)
      const items: ReactNode[] = []
      const same = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*•]\s+/
      while (index < lines.length && same.test(lines[index])) {
        const item = lines[index].replace(/^\s*([-*•]|\d+[.)])\s+/, '')
        const task = /^\[( |x|X)\]\s*(.*)$/.exec(item)
        items.push(
          task ? (
            <li key={index} className="md-task">
              <input type="checkbox" checked={task[1] !== ' '} readOnly tabIndex={-1} aria-label={task[2]} />
              <span>{inline(task[2], `t${index}`)}</span>
            </li>
          ) : (
            <li key={index}>{inline(item, `l${index}`)}</li>
          ),
        )
        index++
      }
      blocks.push(ordered ? <ol key={key++}>{items}</ol> : <ul key={key++}>{items}</ul>)
      continue
    }
    if (/^>\s?/.test(line)) {
      const quoted: string[] = []
      while (index < lines.length && /^>\s?/.test(lines[index])) quoted.push(lines[index++].replace(/^>\s?/, ''))
      blocks.push(<blockquote key={key++}>{withBreaks(quoted, `q${key}`)}</blockquote>)
      continue
    }
    const paragraph: string[] = []
    while (index < lines.length && lines[index].trim() && !/^(#{1,3}\s|\s*([-*•]|\d+[.)])\s+|>)/.test(lines[index])) paragraph.push(lines[index++])
    blocks.push(<p key={key++}>{withBreaks(paragraph, `p${key}`)}</p>)
  }
  return blocks
}

function withBreaks(lines: string[], prefix: string): ReactNode[] {
  return lines.flatMap((line, i) => {
    const content = <Fragment key={`${prefix}-${i}`}>{inline(line, `${prefix}-${i}`)}</Fragment>
    return i === 0 ? [content] : [<br key={`${prefix}-br${i}`} />, content]
  })
}

const TOKEN = /(`[^`]+`)|(\*\*[^*]+\*\*)|(~~[^~]+~~)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\((?:https?:\/\/|mailto:)[^)\s]+\))|(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/

function inline(text: string, prefix: string): ReactNode {
  const parts: ReactNode[] = []
  let rest = text
  let n = 0
  while (rest) {
    const match = TOKEN.exec(rest)
    if (!match) {
      parts.push(rest)
      break
    }
    if (match.index > 0) parts.push(rest.slice(0, match.index))
    const token = match[0]
    const k = `${prefix}-${n++}`
    if (match[1]) parts.push(<code key={k}>{token.slice(1, -1)}</code>)
    else if (match[2]) parts.push(<strong key={k}>{inline(token.slice(2, -2), k)}</strong>)
    else if (match[3]) parts.push(<del key={k}>{inline(token.slice(2, -2), k)}</del>)
    else if (match[4]) parts.push(<em key={k}>{inline(token.slice(1, -1), k)}</em>)
    else if (match[5]) {
      const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)!
      parts.push(
        <a key={k} href={href} target="_blank" rel="noreferrer noopener">
          {label}
        </a>,
      )
    } else
      parts.push(
        <a key={k} href={token} target="_blank" rel="noreferrer noopener">
          {token}
        </a>,
      )
    rest = rest.slice(match.index + token.length)
  }
  return parts.length === 1 ? parts[0] : <>{parts}</>
}
