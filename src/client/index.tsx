import { createElement, type ReactNode } from 'react'
import { basenameOf, isPumlAddressPath, parseFileAddress } from './fileAddress.ts'
import { PumlView } from './PumlView.tsx'
import { PUML_CSS } from './styles.ts'

const PLUGIN_ID = '@dong-victor/dsh-puml'
const STYLE_ID = 'dsh-puml-styles'

interface SidebarRightTabInfo {
  readonly tab: {
    readonly id: string
    readonly navigation: {
      readonly address: string
    }
  }
}

interface PumlClientContext {
  effect(fn: () => void | (() => void), label?: string): void
  slots: {
    inject(slotName: string, factory: () => () => void): () => void
    register(descriptor: Record<string, unknown>, component: unknown): () => void
  }
  sidebarRightTabs: {
    register(definition: {
      readonly id: string
      readonly kind: string
      readonly keepMounted?: boolean
      readonly patterns?: readonly string[]
      readonly priority?: 'extension' | 'builtin' | 'fallback'
      readonly canOpen?: (address: string) => boolean
      readonly title: (address: string) => string
    }): () => void
  }
}

export const inject = ['slots', 'sidebarRightTabs']

function PumlTabBody(props: {
  sessionId: string
  useTabInfo?: () => SidebarRightTabInfo
}): ReactNode {
  const address = props.useTabInfo?.().tab.navigation.address ?? ''
  const parsed = parseFileAddress(address)
  if (parsed === undefined) {
    return createElement(
      'div',
      { style: { padding: '16px', opacity: 0.7, fontSize: '13px' } },
      `无法解析 PlantUML 路径：${address}`,
    )
  }
  const targetSessionId = parsed.scope === 'session' ? parsed.sessionId : props.sessionId
  return createElement(PumlView, {
    sessionId: targetSessionId,
    path: parsed.path,
  })
}

export function apply(ctx: PumlClientContext): void {
  ctx.effect(() => {
    document.getElementById(STYLE_ID)?.remove()
    const tag = document.createElement('style')
    tag.id = STYLE_ID
    tag.setAttribute('data-plugin', PLUGIN_ID)
    tag.textContent = PUML_CSS
    document.head.appendChild(tag)
    return () => { document.getElementById(STYLE_ID)?.remove() }
  }, 'dsh-puml: styles')

  // Right sidebar file viewer for *.puml / *.plantuml / *.pu
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: PLUGIN_ID,
    kind: 'puml',
    keepMounted: true,
    patterns: ['*.puml', '*.plantuml', '*.pu'],
    priority: 'extension',
    canOpen: (address: string) => {
      const parsed = parseFileAddress(address)
      return parsed !== undefined && isPumlAddressPath(parsed.path)
    },
    title: basenameOf,
  }), 'dsh-puml: tab type')

  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: PLUGIN_ID,
    inject: (sessionId: string) => ({ sessionId }),
  }, PumlTabBody)), 'dsh-puml: viewer')
}
