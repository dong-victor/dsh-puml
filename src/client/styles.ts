export const PUML_CSS = /* css */ `
.dshpuml-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-width: 0;
  min-height: 0;
  background: var(--dsw-alias-bg-base, #111318);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-family: var(--dsw-font-family, system-ui, -apple-system, sans-serif);
  font-size: 13px;
}

.dshpuml-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 128, 0.2));
  background: var(--dsw-alias-bg-elevated, rgba(128, 128, 128, 0.06));
  flex: none;
}

.dshpuml-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  background: var(--dsw-alias-bg-base, rgba(0, 0, 0, 0.15));
  border: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 128, 0.2));
  border-radius: 6px;
  padding: 2px;
}

.dshpuml-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #9aa0a6);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease;
}

.dshpuml-btn:hover:not(:disabled) {
  background: var(--dsw-specific-sidebar-nav-item-hover, rgba(128, 128, 128, 0.14));
  color: var(--dsw-alias-label-primary, #e6e8ec);
}

.dshpuml-btn[data-active='true'] {
  background: var(--dsw-specific-sidebar-nav-item-active, rgba(99, 102, 241, 0.22));
  color: var(--dsw-alias-label-primary, #ffffff);
  font-weight: 500;
}

.dshpuml-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.dshpuml-select {
  height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-base, #161920);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dshpuml-spacer {
  flex: 1 1 auto;
}

.dshpuml-status {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #9aa0a6);
  white-space: nowrap;
}

.dshpuml-status[data-error='true'] {
  color: #f87171;
}

.dshpuml-error-banner {
  padding: 8px 12px;
  background: rgba(239, 68, 68, 0.12);
  border-bottom: 1px solid rgba(239, 68, 68, 0.3);
  color: #fca5a5;
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 120px;
  overflow: auto;
  flex: none;
}

.dshpuml-body {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.dshpuml-editor-pane {
  display: flex;
  flex-direction: column;
  flex: 1 1 42%;
  min-width: 240px;
  min-height: 0;
  border-right: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 128, 0.2));
}

.dshpuml-editor-pane[data-full='true'] {
  flex: 1 1 100%;
  border-right: none;
}

.dshpuml-textarea {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  resize: none;
  border: none;
  outline: none;
  padding: 12px 14px;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
  font-size: 12.5px;
  line-height: 1.55;
  tab-size: 2;
}

.dshpuml-canvas-pane {
  position: relative;
  flex: 1 1 58%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  user-select: none;
  cursor: grab;
  background-color: var(--dsw-alias-bg-base, #111318);
  background-image: radial-gradient(rgba(128, 128, 128, 0.18) 1px, transparent 1px);
  background-size: 18px 18px;
}

.dshpuml-canvas-pane[data-dragging='true'] {
  cursor: grabbing;
}

.dshpuml-stage {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
  will-change: transform;
}

.dshpuml-paper {
  display: inline-block;
  padding: 20px;
  background: var(--dsw-alias-bg-elevated, #191c24);
  border: 1px solid var(--dsw-alias-border-subtle, rgba(255, 255, 255, 0.08));
  border-radius: 8px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.36);
}

.dshpuml-paper[data-invert='true'] svg {
  filter: invert(0.902) hue-rotate(180deg);
  border-radius: 4px;
}

.dshpuml-paper svg {
  display: block;
  max-width: none;
  height: auto;
}

.dshpuml-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 8px;
  color: var(--dsw-alias-label-secondary, #9aa0a6);
  padding: 24px;
  text-align: center;
}

.dshpuml-zoom-pill {
  min-width: 48px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
`
