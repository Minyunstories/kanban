import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { renderMarkdown } from './markdown'

const html = (text: string) => render(<div>{renderMarkdown(text)}</div>).container.innerHTML

test('headings, lists, tasks and quotes', () => {
  expect(html('# Ziel\n- eins\n- [x] zwei\n1. a\n> zitat')).toBe(
    '<div><h4>Ziel</h4><ul><li>eins</li><li class="md-task"><input type="checkbox" readonly="" tabindex="-1" aria-label="zwei" checked=""><span>zwei</span></li></ul><ol><li>a</li></ol><blockquote>zitat</blockquote></div>',
  )
})

test('inline styles and links, nothing becomes HTML', () => {
  expect(html('**fett** und *kursiv*, ~~weg~~, `x<y>` [Doku](https://a.de/b) https://c.de.')).toBe(
    '<div><p><strong>fett</strong> und <em>kursiv</em>, <del>weg</del>, <code>x&lt;y&gt;</code> <a href="https://a.de/b" target="_blank" rel="noreferrer noopener">Doku</a> <a href="https://c.de" target="_blank" rel="noreferrer noopener">https://c.de</a>.</p></div>',
  )
  expect(html('<b>nein</b> [x](javascript:alert(1))')).toBe('<div><p>&lt;b&gt;nein&lt;/b&gt; [x](javascript:alert(1))</p></div>')
})

test('line breaks inside a paragraph stay', () => {
  expect(html('a\nb\n\nc')).toBe('<div><p>a<br>b</p><p>c</p></div>')
})
