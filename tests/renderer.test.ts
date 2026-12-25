import { describe, expect, it } from 'vitest'
import { PlantUmlRenderer } from '../src/host/renderer.ts'

describe('PlantUmlRenderer', () => {
  it('detects java and bundled plantuml.jar', () => {
    const renderer = new PlantUmlRenderer()
    const env = renderer.detectEnv()
    expect(env.ok).toBe(true)
    expect(env.javaPath).toBeTruthy()
    expect(env.jarPath).toBeTruthy()
  })

  it('renders sequence diagram to SVG and hits cache on repeat', async () => {
    const renderer = new PlantUmlRenderer()
    const source = '@startuml\nAlice -> Bob: Hello DSH\n@enduml\n'
    const first = await renderer.render({ source, format: 'svg' })
    expect(first.ok).toBe(true)
    expect(first.cached).toBe(false)
    expect(first.data).toContain('<svg')
    expect(first.data).toContain('Hello DSH')

    const second = await renderer.render({ source, format: 'svg' })
    expect(second.ok).toBe(true)
    expect(second.cached).toBe(true)
    expect(second.data).toBe(first.data)
  })

  it('renders diagram to PNG base64', async () => {
    const renderer = new PlantUmlRenderer()
    const res = await renderer.render({
      source: '@startuml\nA -> B: PNG\n@enduml\n',
      format: 'png',
    })
    expect(res.ok).toBe(true)
    const buf = Buffer.from(res.data, 'base64')
    expect(buf.subarray(0, 4).toString('hex')).toBe('89504e47')
  })

  it('reports syntax errors with errorLine', async () => {
    const renderer = new PlantUmlRenderer()
    const res = await renderer.render({
      source: '@startuml\nclass Foo {\n  bar\n@enduml\n',
      format: 'svg',
    })
    expect(res.ok).toBe(false)
    expect(res.error).toBeTruthy()
    expect(res.errorLine).toBeGreaterThan(0)
  })
})
