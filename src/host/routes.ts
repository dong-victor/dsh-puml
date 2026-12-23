import { readFile, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import type { PluginContext, PluginWebRoute } from './context.ts'
import { createSessionGate } from './gate.ts'
import type { PlantUmlRenderer, RenderFormat } from './renderer.ts'

export const PUML_API = {
  env: '/api/dsh-puml/env',
  file: '/api/dsh-puml/file',
  stat: '/api/dsh-puml/stat',
  render: '/api/dsh-puml/render',
  save: '/api/dsh-puml/save',
}

const MAX_JSON_BODY_BYTES = 4 * 1024 * 1024

function writeJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'referrer-policy': 'no-referrer',
  })
  res.end(payload)
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_JSON_BODY_BYTES) return undefined
    chunks.push(buffer)
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

function queryParam(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name)
  return value === null ? undefined : value
}

export interface PumlRoutesDeps {
  ctx: PluginContext
  renderer: PlantUmlRenderer
  fence: (req: IncomingMessage) => boolean
}

export function makeRoutes(deps: PumlRoutesDeps): PluginWebRoute[] {
  const { ctx, renderer, fence } = deps

  const guard = (req: IncomingMessage, res: ServerResponse, method: string): boolean => {
    if (!fence(req)) {
      writeJson(res, 403, { error: 'forbidden' })
      return false
    }
    if (req.method !== method) {
      writeJson(res, 405, { error: `method not allowed: ${req.method}` })
      return false
    }
    return true
  }

  const gatePath = async (
    res: ServerResponse,
    sessionId: unknown,
    rawPath: unknown,
    clientCwd?: unknown,
  ): Promise<string | null> => {
    if (typeof sessionId !== 'string' || sessionId === '') {
      writeJson(res, 400, { error: 'sessionId is required' })
      return null
    }
    if (typeof rawPath !== 'string' || rawPath === '') {
      writeJson(res, 400, { error: 'path is required' })
      return null
    }
    const cwd = typeof clientCwd === 'string' ? clientCwd : undefined
    const verdict = await createSessionGate(ctx, sessionId, cwd)(rawPath)
    if (!verdict.ok) {
      writeJson(res, 400, { error: `workspace gate: ${verdict.error}` })
      return null
    }
    return verdict.canonical
  }

  return [
    {
      kind: 'exact',
      path: PUML_API.env,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        writeJson(res, 200, renderer.detectEnv())
      },
    },
    {
      kind: 'exact',
      path: PUML_API.file,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        const url = new URL(req.url ?? '/', 'http://localhost')
        const canonical = await gatePath(
          res,
          queryParam(url, 'sessionId'),
          queryParam(url, 'path'),
          queryParam(url, 'cwd'),
        )
        if (canonical === null) return
        try {
          const [source, info] = await Promise.all([
            readFile(canonical, 'utf8'),
            stat(canonical),
          ])
          writeJson(res, 200, {
            path: canonical,
            source,
            mtimeMs: info.mtimeMs,
            size: info.size,
          })
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          writeJson(res, 500, { error: `failed to read file: ${msg}` })
        }
      },
    },
    {
      kind: 'exact',
      path: PUML_API.stat,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        const url = new URL(req.url ?? '/', 'http://localhost')
        const canonical = await gatePath(
          res,
          queryParam(url, 'sessionId'),
          queryParam(url, 'path'),
          queryParam(url, 'cwd'),
        )
        if (canonical === null) return
        try {
          const info = await stat(canonical)
          writeJson(res, 200, { mtimeMs: info.mtimeMs, size: info.size })
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          writeJson(res, 500, { error: `failed to stat file: ${msg}` })
        }
      },
    },
    {
      kind: 'exact',
      path: PUML_API.render,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        const body = await readJsonBody(req)
        if (!body) {
          writeJson(res, 400, { error: 'invalid JSON body' })
          return
        }

        const format: RenderFormat = body.format === 'png' ? 'png' : 'svg'
        const theme = typeof body.theme === 'string' ? body.theme : undefined
        let source = typeof body.source === 'string' ? body.source : undefined
        let mtimeMs: number | undefined
        let renderCwd: string | undefined

        if (typeof body.path === 'string' && body.path !== '') {
          const canonical = await gatePath(res, body.sessionId, body.path, body.cwd)
          if (canonical === null) return
          renderCwd = dirname(canonical)
          try {
            const info = await stat(canonical)
            mtimeMs = info.mtimeMs
            if (source === undefined) {
              source = await readFile(canonical, 'utf8')
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            writeJson(res, 500, { error: `failed to read source: ${msg}` })
            return
          }
        } else if (source === undefined) {
          writeJson(res, 400, { error: 'path or source is required' })
          return
        }

        const result = await renderer.render({
          source,
          format,
          theme,
          cwd: renderCwd,
        })
        writeJson(res, 200, { ...result, mtimeMs, source })
      },
    },
    {
      kind: 'exact',
      path: PUML_API.save,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        const body = await readJsonBody(req)
        if (!body || typeof body.source !== 'string') {
          writeJson(res, 400, { error: 'invalid JSON body: source is required' })
          return
        }
        const canonical = await gatePath(res, body.sessionId, body.path, body.cwd)
        if (canonical === null) return

        try {
          await writeFile(canonical, body.source, 'utf8')
          const info = await stat(canonical)
          writeJson(res, 200, { ok: true, mtimeMs: info.mtimeMs, size: info.size })
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          writeJson(res, 500, { error: `failed to save file: ${msg}` })
        }
      },
    },
  ]
}
