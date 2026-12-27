import type { Prices } from './types'

// Standard USD per million tokens, as listed in the OpenAI API pricing guide
// and per-model pages on 2026-12-27. No network fetch or fuzzy name matching.
// See docs/measurement.md for long context and cache write assumptions.
export const standard: Prices = {
  'gpt-6.3-astra': { input: 8, cached: 0.4, write: 10, output: 40, long: true },
  'gpt-6.2-astra': { input: 8, cached: 0.4, write: 10, output: 40, long: true },
  'gpt-6.2-sol': { input: 2, cached: 0.1, write: 2.5, output: 10, long: true },
  'gpt-6.1-terra': { input: 1, cached: 0.05, write: 1.25, output: 5, long: true },
  'gpt-6-astra': { input: 10, cached: 1, write: 12.5, output: 50, long: true },
  'gpt-6-luna': { input: 0.1, cached: 0.01, write: 0.125, output: 0.5, long: true },
  'gpt-5.4': { input: 2.5, cached: 0.25, output: 15, long: true },
  'gpt-5.4-mini': { input: 0.75, cached: 0.075, output: 4.5 },
  'gpt-5.3-codex': { input: 1.75, cached: 0.175, output: 14 },
  'gpt-5.2-codex': { input: 1.75, cached: 0.175, output: 14 },
  'gpt-5.1-codex': { input: 1.25, cached: 0.125, output: 10 },
  'gpt-5-codex': { input: 1.25, cached: 0.125, output: 10 },
}
