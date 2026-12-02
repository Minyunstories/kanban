import { expect, test } from 'vitest'

test('shared title, text and link become one line, without the link twice', async () => {
  window.history.replaceState(null, '', '/?title=Artikel&text=Lesen%20https%3A%2F%2Fx.de&url=https%3A%2F%2Fx.de#/')
  const { takeShared } = await import('./share')
  expect(takeShared()).toBe('Artikel Lesen https://x.de')
  expect(window.location.search).toBe('')
})
