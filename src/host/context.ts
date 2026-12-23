import type { IncomingMessage, ServerResponse } from 'node:http'

export interface PluginSessionHeader {
  cwd?: string
}

export interface PluginSessionStore {
  get(id: string): { header: PluginSessionHeader } | undefined
}

export interface PluginConnection {
  admit?(req: IncomingMessage): unknown
  trustedHosts?: readonly string[]
  requestRejection?(req: IncomingMessage): number | undefined
}

export interface PluginWebRuntime {
  trustedHosts: readonly string[]
}

export interface PluginWebRoute {
  kind: 'exact' | 'prefix'
  path: string
  auth?: 'anonymous' | 'required' | 'deny' | ((request: never) => 'anonymous' | 'required' | 'deny')
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
}

export interface PluginWebServer {
  register(route: PluginWebRoute): () => void
}

export interface PluginContext {
  webServer: PluginWebServer
  sessions: PluginSessionStore
  connection?: PluginConnection
  webRuntime?: PluginWebRuntime
  get?(name: string): unknown
  inject?(deps: readonly string[], callback: (ctx: PluginContext) => void): unknown
  effect(fn: () => void | (() => void), label?: string): void
}
