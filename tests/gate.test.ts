import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createSessionGate } from '../src/host/gate.ts'
import { isPumlAddressPath, parseFileAddress } from '../src/client/fileAddress.ts'
import type { PluginContext } from '../src/host/context.ts'

function mockCtx(cwd: string): PluginContext {
  return {
    webServer: { register: () => () => {} },
    sessions: { get: () => ({ header: { cwd } }) },
    effect: () => {},
  }
}

describe('gate and fileAddress', () => {
  it('parses session and absolute file addresses', () => {
    const parsed = parseFileAddress('dsh-resource://file/session/s1/docs/arch.puml')
    expect(parsed).toEqual({ scope: 'session', sessionId: 's1', path: 'docs/arch.puml' })
    expect(isPumlAddressPath('arch.puml')).toBe(true)
    expect(isPumlAddressPath('arch.PLANTUML')).toBe(true)
    expect(isPumlAddressPath('arch.pu')).toBe(true)
    expect(isPumlAddressPath('arch.md')).toBe(false)
  })

  it('allows puml inside session cwd or via absolute path, and blocks traversal or non-puml', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-puml-test-'))
    const outsideDir = await mkdtemp(join(tmpdir(), 'dsh-puml-outside-'))
    try {
      const pumlFile = join(dir, 'flow.puml')
      const txtFile = join(dir, 'note.txt')
      const outsidePuml = join(outsideDir, 'artifact.puml')
      await writeFile(pumlFile, '@startuml\nA -> B\n@enduml\n', 'utf8')
      await writeFile(txtFile, 'hello', 'utf8')
      await writeFile(outsidePuml, '@startuml\nC -> D\n@enduml\n', 'utf8')

      const gate = createSessionGate(mockCtx(dir), 's1')
      const ok = await gate('flow.puml')
      expect(ok.ok).toBe(true)

      const absOk = await gate(outsidePuml)
      expect(absOk.ok).toBe(true)

      const badExt = await gate('note.txt')
      expect(badExt.ok).toBe(false)

      const escape = await gate('../outside.puml')
      expect(escape.ok).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
      await rm(outsideDir, { recursive: true, force: true })
    }
  })
})
