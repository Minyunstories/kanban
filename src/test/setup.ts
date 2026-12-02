import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// The whole suite runs in parallel; give slow moments some room.
configure({ asyncUtilTimeout: 3000 })

afterEach(() => {
  cleanup()
})
