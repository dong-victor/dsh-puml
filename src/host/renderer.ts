import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type RenderFormat = 'svg' | 'png'

export interface RenderOptions {
  source: string
  format: RenderFormat
  theme?: string
  cwd?: string
}

export interface RenderResult {
  ok: boolean
  format: RenderFormat
  data: string
  durationMs: number
  cached: boolean
  error?: string
  errorLine?: number
}

export interface PlantUmlEnv {
  ok: boolean
  javaPath: string | null
  jarPath: string | null
  error?: string
}

const RENDER_TIMEOUT_MS = 15_000
const MAX_CACHE_ENTRIES = 32

function findJavaExecutable(): string | null {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java'
  const javaHome = process.env.JAVA_HOME
  if (javaHome) {
    const candidate = join(javaHome, 'bin', exe)
    if (existsSync(candidate)) return candidate
  }
  return exe
}

function findPlantUmlJar(): string | null {
  const envJar = process.env.PLANTUML_JAR
  if (envJar && existsSync(envJar)) return envJar

  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(here, '../vendor/plantuml.jar'),
    resolve(here, '../../vendor/plantuml.jar'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

function injectThemeIfNeeded(source: string, theme?: string): string {
  if (!theme || theme === 'default') return source
  if (/^\s*!theme\b/m.test(source)) return source
  const match = source.match(/^(\s*@start\w+[^\r\n]*\r?\n)/m)
  if (match && match.index !== undefined) {
    const insertAt = match.index + match[0].length
    return `${source.slice(0, insertAt)}!theme ${theme}\n${source.slice(insertAt)}`
  }
  return `!theme ${theme}\n${source}`
}

function parseErrorLine(stderr: string): number | undefined {
  const m = stderr.match(/Error line (\d+)/i)
    ?? stderr.match(/^ERROR\r?\n(\d+)\b/m)
    ?? stderr.match(/\[From string \(line (\d+)\)\]/i)
    ?? stderr.match(/line[:\s]+(\d+)/i)
  if (!m) return undefined
  const num = Number(m[1])
  return Number.isFinite(num) && num > 0 ? num : undefined
}

export class PlantUmlRenderer {
  private readonly cache = new Map<string, Omit<RenderResult, 'durationMs' | 'cached'>>()

  detectEnv(): PlantUmlEnv {
    const jarPath = findPlantUmlJar()
    const javaPath = findJavaExecutable()
    if (!jarPath) {
      return {
        ok: false,
        javaPath,
        jarPath: null,
        error: '未找到 plantuml.jar，请确认插件 vendor/plantuml.jar 存在或设置 PLANTUML_JAR 环境变量。',
      }
    }
    if (!javaPath) {
      return {
        ok: false,
        javaPath: null,
        jarPath,
        error: '未找到 Java 运行时，请安装 JDK/JRE 并配置 JAVA_HOME 或 PATH。',
      }
    }
    return { ok: true, javaPath, jarPath }
  }

  async render(opts: RenderOptions): Promise<RenderResult> {
    const started = Date.now()
    const effectiveSource = injectThemeIfNeeded(opts.source, opts.theme)
    const cacheKey = createHash('sha256')
      .update(opts.format)
      .update('\0')
      .update(opts.cwd ?? '')
      .update('\0')
      .update(effectiveSource)
      .digest('hex')

    const hit = this.cache.get(cacheKey)
    if (hit) {
      this.cache.delete(cacheKey)
      this.cache.set(cacheKey, hit)
      return {
        ...hit,
        durationMs: Date.now() - started,
        cached: true,
      }
    }

    const env = this.detectEnv()
    if (!env.ok || !env.javaPath || !env.jarPath) {
      return {
        ok: false,
        format: opts.format,
        data: '',
        durationMs: Date.now() - started,
        cached: false,
        error: env.error ?? 'PlantUML 环境不可用',
      }
    }

    const args = [
      '-Djava.awt.headless=true',
      '-Dfile.encoding=UTF-8',
      '-jar',
      env.jarPath,
      opts.format === 'png' ? '-tpng' : '-tsvg',
      '-pipe',
      '-charset',
      'UTF-8',
    ]

    const result = await new Promise<Omit<RenderResult, 'durationMs' | 'cached'>>((resolvePromise) => {
      const child = spawn(env.javaPath!, args, {
        cwd: opts.cwd,
        windowsHide: true,
      })

      const stdoutChunks: Buffer[] = []
      const stderrChunks: Buffer[] = []
      let settled = false

      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        child.kill('SIGKILL')
        resolvePromise({
          ok: false,
          format: opts.format,
          data: '',
          error: `PlantUML 渲染超时（>${RENDER_TIMEOUT_MS / 1000}s）`,
        })
      }, RENDER_TIMEOUT_MS)

      child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk))
      child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk))

      child.on('error', (err) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolvePromise({
          ok: false,
          format: opts.format,
          data: '',
          error: `启动 Java 失败：${err.message}`,
        })
      })

      child.on('close', (code) => {
        if (settled) return
        settled = true
        clearTimeout(timer)

        const stdoutBuf = Buffer.concat(stdoutChunks)
        const stderrText = Buffer.concat(stderrChunks).toString('utf8').trim()
        const data = opts.format === 'png'
          ? stdoutBuf.toString('base64')
          : stdoutBuf.toString('utf8')

        if (code === 0 && stdoutBuf.length > 0) {
          resolvePromise({ ok: true, format: opts.format, data })
          return
        }

        const errorLine = parseErrorLine(stderrText)
        resolvePromise({
          ok: false,
          format: opts.format,
          data,
          error: stderrText || `PlantUML 渲染失败（退出码 ${code ?? 'unknown'}）`,
          errorLine,
        })
      })

      child.stdin.write(effectiveSource, 'utf8')
      child.stdin.end()
    })

    if (result.ok) {
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = this.cache.keys().next().value
        if (oldest !== undefined) this.cache.delete(oldest)
      }
      this.cache.set(cacheKey, result)
    }

    return {
      ...result,
      durationMs: Date.now() - started,
      cached: false,
    }
  }
}
