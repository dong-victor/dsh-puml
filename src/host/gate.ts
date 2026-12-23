import { realpath } from 'node:fs/promises'
import { extname, isAbsolute, join } from 'node:path'
import type { PluginContext } from './context.ts'

export type GateVerdict = { ok: true; canonical: string } | { ok: false; error: string }
export type WorkspaceGate = (path: string) => Promise<GateVerdict>

const PUML_EXTENSIONS = new Set(['.puml', '.plantuml', '.pu'])

export function isPumlFilePath(filePath: string): boolean {
  return PUML_EXTENSIONS.has(extname(filePath).toLowerCase())
}

export function isPathInside(root: string, child: string): boolean {
  if (root === '' || child === '') return false
  const norm = (value: string): string => value.replaceAll('\\', '/').replace(/\/+$/, '')
  const normRoot = norm(root)
  const normChild = norm(child)
  if (process.platform === 'win32') {
    const a = normRoot.toLowerCase()
    const b = normChild.toLowerCase()
    if (b === a) return true
    return b.startsWith(`${a}/`)
  }
  if (normChild === normRoot) return true
  return normChild.startsWith(`${normRoot}/`)
}

export function sessionCwdOf(ctx: PluginContext, sessionId: string, clientCwd?: string): string {
  const session = ctx.sessions.get(sessionId)
  const headerCwd = session?.header.cwd
  if (headerCwd !== undefined && headerCwd !== '') return headerCwd
  if (clientCwd !== undefined && clientCwd !== '') return clientCwd
  return process.cwd()
}

export function createSessionGate(ctx: PluginContext, sessionId: string, clientCwd?: string): WorkspaceGate {
  return async (raw) => {
    if (typeof raw !== 'string' || raw === '') return { ok: false, error: 'empty path' }
    if (!isPumlFilePath(raw)) return { ok: false, error: 'unsupported file extension' }

    const cwd = sessionCwdOf(ctx, sessionId, clientCwd)
    const rawIsAbsolute = isAbsolute(raw)
    let target = rawIsAbsolute ? raw : join(cwd, raw)
    try {
      target = await realpath(target)
    } catch {
      return { ok: false, error: 'path does not resolve on disk' }
    }

    // Relative paths must stay inside the session working directory to prevent traversal;
    // explicit absolute paths (e.g. artifacts, attachments, cross-workspace links) are allowed
    // once verified to be existing .puml/.plantuml/.pu files.
    if (!rawIsAbsolute) {
      let canonicalCwd: string
      try {
        canonicalCwd = await realpath(cwd)
      } catch {
        return { ok: false, error: 'session working directory does not resolve on disk' }
      }
      if (!isPathInside(canonicalCwd, target)) {
        return { ok: false, error: 'path is outside the session working directory' }
      }
    }

    return { ok: true, canonical: target }
  }
}
