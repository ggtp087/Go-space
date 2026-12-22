import { describe, expect, it } from 'vitest'
import { en, th } from './strings'

// Green Bangkok 2030's 50% target is an AREA target (public green space
// within 400 m covering at least 50% of Bangkok's area), not a share of
// people. GO SPAce's default 50% is adapted from it; no string may say
// the project's target is "50% of people".

function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') return Object.values(value).flatMap(allStrings)
  return []
}

describe('the 50% target wording', () => {
  it('never says Green Bangkok 2030 targets 50% of people (EN + TH)', () => {
    const texts = [...allStrings(en), ...allStrings(th)]
    for (const wrong of [/50% of people/i, /50 ?percent of people/i, /ประชาชนร้อยละ 50/, /ประชากรร้อยละ 50/]) expect(texts.filter((s) => wrong.test(s))).toEqual([])
  })

  it('says the default is adapted wherever it names Green Bangkok 2030 with the 50% figure', () => {
    for (const [lang, strings, adapted] of [
      ['en', en, /adapted/i],
      ['th', th, /ปรับ/],
    ] as const) {
      const mentions = allStrings(strings).filter((s) => /Green Bangkok|กรีน บางกอก/.test(s) && /50/.test(s))
      expect(mentions.length, lang).toBe(4) // hint, target source, ⓘ for the access target, PDF method notes
      for (const s of mentions) expect({ lang, s, adapted: adapted.test(s) || /by area|นับตามพื้นที่/.test(s) }).toEqual({ lang, s, adapted: true })
    }
  })
})
