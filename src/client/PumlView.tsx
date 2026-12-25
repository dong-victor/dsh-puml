import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type WheelEvent,
} from 'react'

export interface PumlViewProps {
  sessionId?: string
  path?: string
}

const SAMPLE_PUML = `@startuml
skinparam backgroundColor #FFFFFF
actor 用户 as User
participant "DSH Web" as DSH
participant "dsh-puml" as Plugin
database "PlantUML + Graphviz" as Engine

User -> DSH : 打开 .puml 或 PlantUML 面板
DSH -> Plugin : 请求渲染图表
Plugin -> Engine : 生成 SVG / PNG
Engine --> Plugin : 返回矢量图
Plugin --> User : 交互式缩放 / 导出预览
@enduml
`

type ViewMode = 'preview' | 'split' | 'source'

interface RenderResponse {
  ok: boolean
  format: 'svg' | 'png'
  data: string
  durationMs: number
  cached: boolean
  mtimeMs?: number
  source?: string
  error?: string
  errorLine?: number
}

const THEMES = [
  { value: 'default', label: '默认（深色适配）' },
  { value: 'cyborg-outline', label: 'Cyborg 深色' },
  { value: 'plain', label: 'Plain 极简' },
  { value: 'cerulean-outline', label: 'Cerulean' },
  { value: 'sketchy-outline', label: '手绘 Sketchy' },
  { value: 'blueprint', label: '蓝图 Blueprint' },
  { value: 'reddress-darkblue', label: 'Reddress 蓝' },
  { value: 'crt-amber', label: 'CRT 琥珀' },
]

const DARK_THEMES = new Set(['cyborg-outline', 'blueprint', 'reddress-darkblue', 'crt-amber'])

function isDarkHexColor(hex: string): boolean {
  const clean = hex.replace('#', '')
  const full = clean.length === 3
    ? clean.split('').map(c => c + c).join('')
    : clean.slice(0, 6)
  if (full.length !== 6) return false
  const r = Number.parseInt(full.slice(0, 2), 16)
  const g = Number.parseInt(full.slice(2, 4), 16)
  const b = Number.parseInt(full.slice(4, 6), 16)
  if ([r, g, b].some(Number.isNaN)) return false
  // Relative luminance in 0..255
  return (0.299 * r + 0.587 * g + 0.114 * b) < 128
}

function hasDarkSvgBackground(svgText: string): boolean {
  const styleMatch = svgText.match(/<svg[^>]*\bstyle=["'][^"']*background\s*:\s*(#[0-9a-fA-F]{3,8})/i)
  if (styleMatch) return isDarkHexColor(styleMatch[1])
  const rectMatch = svgText.match(/<g>\s*<rect\b[^>]*\bfill=["'](#[0-9a-fA-F]{3,8})["']/i)
  if (rectMatch) return isDarkHexColor(rectMatch[1])
  return false
}

function parseSvgDimensions(svgText: string): { width: number; height: number } | null {
  const vbMatch = svgText.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i)
  if (vbMatch) {
    const w = Number(vbMatch[1])
    const h = Number(vbMatch[2])
    if (w > 0 && h > 0) return { width: w, height: h }
  }
  const wMatch = svgText.match(/\bwidth=["']([\d.]+)(?:px)?["']/i)
  const hMatch = svgText.match(/\bheight=["']([\d.]+)(?:px)?["']/i)
  if (wMatch && hMatch) {
    const w = Number(wMatch[1])
    const h = Number(hMatch[1])
    if (w > 0 && h > 0) return { width: w, height: h }
  }
  return null
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function PumlView({ sessionId = '', path = '' }: PumlViewProps) {
  const isScratch = path === ''
  const [mode, setMode] = useState<ViewMode>(isScratch ? 'split' : 'preview')
  const [theme, setTheme] = useState<string>('default')
  const [source, setSource] = useState<string>(isScratch ? SAMPLE_PUML : '')
  const [savedSource, setSavedSource] = useState<string>(isScratch ? SAMPLE_PUML : '')
  const [svg, setSvg] = useState<string>('')
  const [loading, setLoading] = useState<boolean>(true)
  const [saving, setSaving] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [errorLine, setErrorLine] = useState<number | undefined>(undefined)
  const [durationMs, setDurationMs] = useState<number | null>(null)
  const [autoWatch, setAutoWatch] = useState<boolean>(true)
  const [copied, setCopied] = useState<boolean>(false)

  // Pan & zoom state
  const [scale, setScale] = useState<number>(1)
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 24, y: 24 })
  const [dragging, setDragging] = useState<boolean>(false)

  const canvasRef = useRef<HTMLDivElement | null>(null)
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const mtimeRef = useRef<number | undefined>(undefined)
  const hasFitInitialRef = useRef<boolean>(false)
  const dirty = source !== savedSource

  const fitToCanvas = useCallback((svgText: string) => {
    const el = canvasRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const dims = parseSvgDimensions(svgText)
    if (!dims) {
      setScale(1)
      setOffset({ x: 24, y: 24 })
      return
    }
    const paperW = dims.width + 40
    const paperH = dims.height + 40
    const pad = 36
    const fitScale = Math.min(
      1.25,
      Math.max(0.15, Math.min((rect.width - pad) / paperW, (rect.height - pad) / paperH)),
    )
    const x = Math.max(12, (rect.width - paperW * fitScale) / 2)
    const y = Math.max(12, (rect.height - paperH * fitScale) / 2)
    setScale(fitScale)
    setOffset({ x, y })
  }, [])

  const renderDiagram = useCallback(async (opts?: {
    overrideSource?: string
    overrideTheme?: string
    fit?: boolean
  }) => {
    setLoading(true)
    try {
      const res = await fetch('/api/dsh-puml/render', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(sessionId ? { sessionId } : {}),
          ...(path ? { path } : {}),
          format: 'svg',
          theme: opts?.overrideTheme ?? theme,
          ...(opts?.overrideSource !== undefined ? { source: opts.overrideSource } : isScratch ? { source } : {}),
        }),
      })
      const json = (await res.json()) as RenderResponse & { error?: string }
      if (!res.ok) {
        setError(json.error ?? `请求失败 (${res.status})`)
        return
      }
      if (json.source !== undefined && opts?.overrideSource === undefined) {
        setSource(json.source)
        setSavedSource(json.source)
      }
      if (json.mtimeMs !== undefined) {
        mtimeRef.current = json.mtimeMs
      }
      setDurationMs(json.durationMs)
      if (json.data) {
        setSvg(json.data)
        if (opts?.fit || !hasFitInitialRef.current) {
          hasFitInitialRef.current = true
          requestAnimationFrame(() => fitToCanvas(json.data))
        }
      }
      if (json.ok) {
        setError(null)
        setErrorLine(undefined)
      } else {
        setError(json.error ?? 'PlantUML 渲染失败')
        setErrorLine(json.errorLine)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [fitToCanvas, path, sessionId, theme])

  // Initial load
  useEffect(() => {
    hasFitInitialRef.current = false
    mtimeRef.current = undefined
    void renderDiagram({ fit: true })
  }, [path, sessionId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-watch file changes on disk when not dirty
  useEffect(() => {
    if (!autoWatch || isScratch || !sessionId) return
    const timer = setInterval(async () => {
      if (dirty || loading) return
      try {
        const res = await fetch(
          `/api/dsh-puml/stat?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(path)}`,
        )
        if (!res.ok) return
        const info = (await res.json()) as { mtimeMs?: number }
        if (info.mtimeMs !== undefined && mtimeRef.current !== undefined && info.mtimeMs !== mtimeRef.current) {
          void renderDiagram()
        }
      } catch {
        // ignore transient poll errors
      }
    }, 2000)
    return () => clearInterval(timer)
  }, [autoWatch, dirty, loading, path, renderDiagram, sessionId])

  // Debounced live render while editing
  useEffect(() => {
    if (mode === 'preview' || !dirty) return
    const timer = setTimeout(() => {
      void renderDiagram({ overrideSource: source })
    }, 500)
    return () => clearTimeout(timer)
  }, [dirty, mode, renderDiagram, source])

  const handleSave = useCallback(async () => {
    if (!dirty || saving) return
    setSaving(true)
    try {
      const res = await fetch('/api/dsh-puml/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, path, source }),
      })
      const json = (await res.json()) as { ok?: boolean; mtimeMs?: number; error?: string }
      if (!res.ok || !json.ok) {
        setError(json.error ?? '保存失败')
        return
      }
      setSavedSource(source)
      if (json.mtimeMs !== undefined) mtimeRef.current = json.mtimeMs
      void renderDiagram({ overrideSource: source })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }, [dirty, path, renderDiagram, saving, sessionId, source])

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void handleSave()
    }
  }

  const zoomAt = useCallback((nextScaleRaw: number, clientX?: number, clientY?: number) => {
    const nextScale = Math.min(5, Math.max(0.1, nextScaleRaw))
    const el = canvasRef.current
    if (!el || clientX === undefined || clientY === undefined) {
      setScale(nextScale)
      return
    }
    const rect = el.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    setOffset((prev) => {
      const ratio = nextScale / scale
      return {
        x: px - (px - prev.x) * ratio,
        y: py - (py - prev.y) * ratio,
      }
    })
    setScale(nextScale)
  }, [scale])

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
    zoomAt(scale * factor, e.clientX, e.clientY)
  }

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    setDragging(true)
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
  }

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const start = dragStartRef.current
    if (!start) return
    setOffset({
      x: start.ox + (e.clientX - start.x),
      y: start.oy + (e.clientY - start.y),
    })
  }

  const handleMouseUp = () => {
    setDragging(false)
    dragStartRef.current = null
  }

  const baseName = (path ? path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') : '') || 'diagram'

  const handleCopySvg = async () => {
    if (!svg) return
    try {
      await navigator.clipboard.writeText(svg)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setError('复制 SVG 失败，请检查剪贴板权限')
    }
  }

  const handleDownloadSvg = () => {
    if (!svg) return
    downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${baseName}.svg`)
  }

  const handleDownloadPng = async () => {
    try {
      const res = await fetch('/api/dsh-puml/render', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(sessionId ? { sessionId } : {}),
          ...(path ? { path } : {}),
          format: 'png',
          theme,
          source,
        }),
      })
      const json = (await res.json()) as RenderResponse
      if (!json.ok || !json.data) {
        setError(json.error ?? '导出 PNG 失败')
        return
      }
      const bin = atob(json.data)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      downloadBlob(new Blob([bytes], { type: 'image/png' }), `${baseName}.png`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="dshpuml-root">
      <div className="dshpuml-toolbar">
        <div className="dshpuml-group" role="tablist" aria-label="视图模式">
          <button
            type="button"
            className="dshpuml-btn"
            data-active={mode === 'preview'}
            onClick={() => setMode('preview')}
          >
            预览
          </button>
          <button
            type="button"
            className="dshpuml-btn"
            data-active={mode === 'split'}
            onClick={() => setMode('split')}
          >
            分栏
          </button>
          <button
            type="button"
            className="dshpuml-btn"
            data-active={mode === 'source'}
            onClick={() => setMode('source')}
          >
            源码
          </button>
        </div>

        <select
          className="dshpuml-select"
          value={theme}
          title="PlantUML 主题"
          onChange={(e) => {
            const nextTheme = e.target.value
            setTheme(nextTheme)
            void renderDiagram({ overrideSource: source, overrideTheme: nextTheme })
          }}
        >
          {THEMES.map(item => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>

        {mode !== 'source' && (
          <div className="dshpuml-group">
            <button
              type="button"
              className="dshpuml-btn"
              title="缩小"
              onClick={() => zoomAt(scale / 1.2)}
            >
              −
            </button>
            <button
              type="button"
              className="dshpuml-btn dshpuml-zoom-pill"
              title="重置为 100%"
              onClick={() => setScale(1)}
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              className="dshpuml-btn"
              title="放大"
              onClick={() => zoomAt(scale * 1.2)}
            >
              +
            </button>
            <button
              type="button"
              className="dshpuml-btn"
              title="适应窗口"
              onClick={() => svg && fitToCanvas(svg)}
            >
              适应
            </button>
          </div>
        )}

        <div className="dshpuml-group">
          <button
            type="button"
            className="dshpuml-btn"
            disabled={loading}
            onClick={() => void renderDiagram({ overrideSource: dirty ? source : undefined })}
          >
            {loading ? '渲染中…' : '刷新'}
          </button>
          {!isScratch && (
            <button
              type="button"
              className="dshpuml-btn"
              data-active={autoWatch}
              title="自动监听文件变化并刷新"
              onClick={() => setAutoWatch(v => !v)}
            >
              自动
            </button>
          )}
          {dirty && !isScratch && (
            <button
              type="button"
              className="dshpuml-btn"
              data-active="true"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? '保存中…' : '保存'}
            </button>
          )}
        </div>

        <div className="dshpuml-group">
          <button type="button" className="dshpuml-btn" disabled={!svg} onClick={() => void handleCopySvg()}>
            {copied ? '已复制' : '复制 SVG'}
          </button>
          <button type="button" className="dshpuml-btn" disabled={!svg} onClick={handleDownloadSvg}>
            SVG
          </button>
          <button type="button" className="dshpuml-btn" disabled={!svg} onClick={() => void handleDownloadPng()}>
            PNG
          </button>
        </div>

        <div className="dshpuml-spacer" />

        <span className="dshpuml-status" data-error={Boolean(error)}>
          {error
            ? (errorLine ? `第 ${errorLine} 行错误` : '渲染错误')
            : durationMs !== null
              ? `${durationMs} ms`
              : ''}
        </span>
      </div>

      {error && (
        <div className="dshpuml-error-banner">
          {errorLine ? `[Line ${errorLine}] ` : ''}{error}
        </div>
      )}

      <div className="dshpuml-body">
        {mode !== 'preview' && (
          <div className="dshpuml-editor-pane" data-full={mode === 'source'}>
            <textarea
              className="dshpuml-textarea"
              value={source}
              spellCheck={false}
              onChange={(e) => setSource(e.target.value)}
              onKeyDown={handleEditorKeyDown}
              placeholder="@startuml&#10;Alice -> Bob: Hello&#10;@enduml"
            />
          </div>
        )}

        {mode !== 'source' && (
          <div
            ref={canvasRef}
            className="dshpuml-canvas-pane"
            data-dragging={dragging}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onDoubleClick={() => svg && fitToCanvas(svg)}
          >
            {svg ? (
              <div
                className="dshpuml-stage"
                style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
              >
                <div
                  className="dshpuml-paper"
                  data-invert={
                    !error && !DARK_THEMES.has(theme) && !hasDarkSvgBackground(svg)
                      ? 'true'
                      : 'false'
                  }
                  dangerouslySetInnerHTML={{ __html: svg }}
                />
              </div>
            ) : (
              <div className="dshpuml-empty">
                {loading ? '正在渲染 PlantUML 图表…' : '暂无可预览内容'}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
