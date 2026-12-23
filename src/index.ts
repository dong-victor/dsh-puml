import type { IncomingMessage } from 'node:http'
import type { PluginConnection, PluginContext } from './host/context.ts'
import { isTrustedApiRequest } from './host/fence.ts'
import { PlantUmlRenderer } from './host/renderer.ts'
import { makeRoutes } from './host/routes.ts'

export const name = 'dsh-puml'

export const inject = ['webServer', 'sessions']

export function apply(ctx: PluginContext): void {
  const admitted = (verdict: unknown): boolean =>
    !(verdict !== null && typeof verdict === 'object' && 'rejection' in verdict)

  let admit: ((req: IncomingMessage) => boolean) | undefined
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['connection.authentication'], (providerCtx) => {
        const connection = providerCtx.connection ?? (providerCtx.get?.('connection') as PluginConnection | undefined)
        const call = connection?.admit
        if (typeof call === 'function') {
          admit = (req) => admitted(call.call(connection, req))
        }
      })
    } catch {
      admit = undefined
    }
  }

  const fence = (req: IncomingMessage): boolean => {
    if (admit !== undefined) return admit(req)
    const connection = ctx.get?.('connection') as PluginConnection | undefined
    if (typeof connection?.requestRejection === 'function') {
      return connection.requestRejection(req) === undefined
    }
    if (Array.isArray(connection?.trustedHosts)) {
      return isTrustedApiRequest(req, connection.trustedHosts)
    }
    if (Array.isArray(ctx.webRuntime?.trustedHosts)) {
      return isTrustedApiRequest(req, ctx.webRuntime.trustedHosts)
    }
    return isTrustedApiRequest(req, [])
  }

  const renderer = new PlantUmlRenderer()

  ctx.effect(() => {
    const routes = makeRoutes({ ctx, renderer, fence })
    const disposers = routes.map(route => ctx.webServer.register(route))
    return () => {
      for (const dispose of disposers) {
        try { dispose() } catch { /* already disposed */ }
      }
    }
  }, 'dsh-puml: routes')
}
