/**
 * Quota usage — a Hermes desktop plugin that adds a sidebar nav row and a
 * /quota page showing OpenCode Go, Antigravity and Grok quota windows.
 * Data comes from the existing quota-dashboard Python backend via ctx.rest.
 *
 * Loaded from <hermes home>/desktop-plugins/quota-dashboard/plugin.js.
 */
import {
  Codicon,
  host,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  SIDEBAR_PROFILE_GROUP_HEADER_AREA,
  useQuery
} from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'quota-dashboard'

const BAR_STYLE = `
@keyframes qd-bar-gradient-shift {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}
@keyframes qd-bar-shine {
  0% { transform: translateX(-140%); }
  100% { transform: translateX(140%); }
}
.qd-bar-fill {
  position: relative;
  overflow: hidden;
  height: 100%;
  border-radius: 999px;
  transition: width 0.35s ease;
  background-size: 300% 100%;
  background-repeat: no-repeat;
  animation: qd-bar-gradient-shift 1.8s linear infinite;
}
.qd-bar-fill::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    110deg,
    transparent 30%,
    color-mix(in srgb, var(--ui-text-primary) 35%, transparent) 50%,
    transparent 70%
  );
  animation: qd-bar-shine 1.9s linear infinite;
  pointer-events: none;
}
.qd-bar-fill.good {
  background-image: linear-gradient(90deg, var(--ui-green), var(--ui-cyan), var(--ui-green));
}
.qd-bar-fill.warn {
  background-image: linear-gradient(90deg, var(--ui-yellow), var(--ui-orange), var(--ui-yellow));
}
.qd-bar-fill.high {
  background-image: linear-gradient(90deg, var(--ui-orange), var(--ui-red), var(--ui-orange));
}
.qd-bar-fill.critical {
  background-image: none;
  background-color: var(--ui-red);
  animation: none;
}
.qd-bar-fill.critical::after {
  animation: none;
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .qd-bar-fill { animation: none; }
  .qd-bar-fill::after { animation: none; opacity: 0; }
}
`

let rest = null

function statusFor(used, elapsed) {
  const n = Number(used) || 0
  if (n >= 100) return 'critical'
  const t = elapsed == null ? null : Number(elapsed)
  if (t == null || !Number.isFinite(t)) {
    // Fallback when a provider gives no elapsed-time window.
    if (n >= 80) return 'high'
    if (n >= 50) return 'warn'
    return 'good'
  }
  const ahead = n - t
  if (ahead <= 0) return 'good' // usage is at or below the elapsed time
  if (ahead <= 15) return 'warn' // slightly ahead of the window's time
  return 'high' // well ahead of the window's time
}

const STATUS_RANK = { good: 0, warn: 1, high: 2, critical: 3 }

function worstStatus(provider) {
  let worst = 'good'
  for (const w of provider.windows || []) {
    const s = statusFor(Number(w.used_percent) || 0, w.time_percent)
    if (STATUS_RANK[s] > STATUS_RANK[worst]) worst = s
  }
  return worst
}

const STATUS_COLOR = {
  good: 'var(--ui-green)',
  warn: 'var(--ui-yellow)',
  high: 'var(--ui-orange)',
  critical: 'var(--ui-red)'
}

function worstUsed(provider) {
  return (provider.windows || []).reduce((max, w) => Math.max(max, Number(w.used_percent) || 0), 0)
}

function formatRelative(iso) {
  if (!iso) return ''
  const target = new Date(iso).getTime()
  if (!Number.isFinite(target)) return ''
  const diff = target - Date.now()
  if (diff <= 0) return 'now'
  const mins = Math.round(diff / 60000)
  if (mins < 60) return mins + 'm'
  const hours = Math.floor(mins / 60)
  const rem = mins % 60
  if (hours < 24) return rem ? hours + 'h ' + rem + 'm' : hours + 'h'
  const days = Math.floor(hours / 24)
  const hRem = hours % 24
  return hRem ? days + 'd ' + hRem + 'h' : days + 'd'
}

function formatLocal(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }).format(d)
  } catch {
    return d.toLocaleString()
  }
}

function QuotaBar({ used, time }) {
  const usedPct = Math.max(0, Math.min(100, Number(used) || 0))
  const timePct = time == null ? null : Math.max(0, Math.min(100, Number(time)))
  const status = statusFor(usedPct, timePct)
  const children = [
    jsx('div', {
      key: 'fill',
      className: 'qd-bar-fill ' + status,
      style: {
        width: usedPct + '%'
      }
    })
  ]
  if (timePct != null) {
    children.push(jsx('div', {
      key: 'marker',
      title: Math.round(timePct) + '% of window elapsed',
      style: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: Math.min(99, timePct) + '%',
        width: '2px',
        background: 'var(--ui-text-primary)',
        opacity: 0.85,
        transform: 'translateX(-1px)'
      }
    }))
  }
  return jsx('div', {
    role: 'img',
    'aria-label': Math.round(usedPct) + '% used',
    style: {
      position: 'relative',
      height: '8px',
      borderRadius: '999px',
      background: 'var(--ui-bg-tertiary)',
      overflow: 'hidden',
      margin: '7px 0 6px'
    },
    children
  })
}

// Official provider logos, embedded as SVG data URIs:
// - OpenCode Go: https://opencode.ai/brand (square dark-background variant)
// - Antigravity: https://antigravity.google/press/ (full-color icon)
// - Grok: Wikimedia Commons Grok-icon.svg (Grok app icon)
const PROVIDER_LOGOS = {
  'opencode-go': 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMzAwIiBoZWlnaHQ9IjMwMCIgdmlld0JveD0iMCAwIDMwMCAzMDAiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxnIHRyYW5zZm9ybT0idHJhbnNsYXRlKDMwLCAwKSI+CjxnIGNsaXAtcGF0aD0idXJsKCNjbGlwMF8xNDAxXzg2MjgzKSI+CjxtYXNrIGlkPSJtYXNrMF8xNDAxXzg2MjgzIiBzdHlsZT0ibWFzay10eXBlOmx1bWluYW5jZSIgbWFza1VuaXRzPSJ1c2VyU3BhY2VPblVzZSIgeD0iMCIgeT0iMCIgd2lkdGg9IjI0MCIgaGVpZ2h0PSIzMDAiPgo8cGF0aCBkPSJNMjQwIDBIMFYzMDBIMjQwVjBaIiBmaWxsPSJ3aGl0ZSIvPgo8L21hc2s+CjxnIG1hc2s9InVybCgjbWFzazBfMTQwMV84NjI4MykiPgo8cGF0aCBkPSJNMTgwIDI0MEg2MFYxMjBIMTgwVjI0MFoiIGZpbGw9IiM0QjRCNEIiLz4KPHBhdGggZD0iTTE4MCA2MEg2MFYyNDBIMTgwVjYwWk0yNDAgMzAwSDBWMEgyNDBWMzAwWiIgZmlsbD0iI0VFRUVFRSIvPgo8L2c+CjwvZz4KPC9nPgo8ZGVmcz4KPGNsaXBQYXRoIGlkPSJjbGlwMF8xNDAxXzg2MjgzIj4KPHJlY3Qgd2lkdGg9IjI0MCIgaGVpZ2h0PSIzMDAiIGZpbGw9IndoaXRlIi8+CjwvY2xpcFBhdGg+CjwvZGVmcz4KPC9zdmc+Cg==',
  'antigravity': 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTgwIiBoZWlnaHQ9IjE4MCIgdmlld0JveD0iMCAwIDE4MCAxODAiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxwYXRoIGQ9Ik0xNDQuMjQ4IDE0OS4wNjJDMTUxLjc0OCAxNTQuNjg4IDE2Mi45OTggMTUwLjkzOCAxNTIuNjg1IDE0MC42MjVDMTIxLjc0OCAxMTAuNjI1IDEyOC4zMSAyOC4xMjUgODkuODcyNyAyOC4xMjVDNTEuNDM1MiAyOC4xMjUgNTcuOTk3NyAxMTAuNjI1IDI3LjA2MDIgMTQwLjYyNUMxNS44MTAyIDE1MS44NzUgMjcuOTk3NyAxNTQuNjg4IDM1LjQ5NzcgMTQ5LjA2MkM2NC41NjAyIDEyOS4zNzUgNjIuNjg1MiA5NC42ODc1IDg5Ljg3MjcgOTQuNjg3NUMxMTcuMDYgOTQuNjg3NSAxMTUuMTg1IDEyOS4zNzUgMTQ0LjI0OCAxNDkuMDYyWiIgZmlsbD0iIzMxODZGRiIvPgo8bWFzayBpZD0ibWFzazBfNjAwMV80MDkiIHN0eWxlPSJtYXNrLXR5cGU6YWxwaGEiIG1hc2tVbml0cz0idXNlclNwYWNlT25Vc2UiIHg9IjIyIiB5PSIyOCIgd2lkdGg9IjEzNiIgaGVpZ2h0PSIxMjUiPgo8cGF0aCBkPSJNMTQ0LjI0OCAxNDkuMDYyQzE1MS43NDggMTU0LjY4OCAxNjIuOTk4IDE1MC45MzggMTUyLjY4NSAxNDAuNjI1QzEyMS43NDggMTEwLjYyNSAxMjguMzEgMjguMTI1IDg5Ljg3MjcgMjguMTI1QzUxLjQzNTIgMjguMTI1IDU3Ljk5NzcgMTEwLjYyNSAyNy4wNjAyIDE0MC42MjVDMTUuODEwMiAxNTEuODc1IDI3Ljk5NzcgMTU0LjY4OCAzNS40OTc3IDE0OS4wNjJDNjQuNTYwMiAxMjkuMzc1IDYyLjY4NTIgOTQuNjg3NSA4OS44NzI3IDk0LjY4NzVDMTE3LjA2IDk0LjY4NzUgMTE1LjE4NSAxMjkuMzc1IDE0NC4yNDggMTQ5LjA2MloiIGZpbGw9IndoaXRlIi8+CjwvbWFzaz4KPGcgbWFzaz0idXJsKCNtYXNrMF82MDAxXzQwOSkiPgo8ZyBmaWx0ZXI9InVybCgjZmlsdGVyMF9mXzYwMDFfNDA5KSI+CjxlbGxpcHNlIGN4PSIzNi42MjI1IiBjeT0iNDMuMDg3MiIgcng9IjM2LjYyMjUiIHJ5PSI0My4wODcyIiB0cmFuc2Zvcm09Im1hdHJpeCgtMC4xMTI3ODQgMC45OTM2MiAtMC45OTM2MiAtMC4xMTI3ODEgMTA2LjU1NyAtMjYuNDg0NykiIGZpbGw9IiNGRkU0MzIiLz4KPC9nPgo8ZyBmaWx0ZXI9InVybCgjZmlsdGVyMV9mXzYwMDFfNDA5KSI+CjxlbGxpcHNlIGN4PSIxNTUuMTYzIiBjeT0iNTQuOTI5MiIgcng9IjQ3LjQxMTgiIHJ5PSI0OC40NTQxIiB0cmFuc2Zvcm09InJvdGF0ZSg3Ni45MjQzIDE1NS4xNjMgNTQuOTI5MikiIGZpbGw9IiNGQzQxM0QiLz4KPC9nPgo8ZyBmaWx0ZXI9InVybCgjZmlsdGVyMl9mXzYwMDFfNDA5KSI+CjxlbGxpcHNlIGN4PSIxNC42MDA2IiBjeT0iNjUuNDQyNSIgcng9IjQ5LjU1MTUiIHJ5PSI2NC4xOTIiIHRyYW5zZm9ybT0icm90YXRlKDc0LjEyNTcgMTQuNjAwNiA2NS40NDI1KSIgZmlsbD0iIzAwQjk1QyIvPgo8L2c+CjxnIGZpbHRlcj0idXJsKCNmaWx0ZXIzX2ZfNjAwMV80MDkpIj4KPGVsbGlwc2UgY3g9IjE0LjYwMDYiIGN5PSI2NS40NDI1IiByeD0iNDkuNTUxNSIgcnk9IjY0LjE5MiIgdHJhbnNmb3JtPSJyb3RhdGUoNzQuMTI1NyAxNC42MDA2IDY1LjQ0MjUpIiBmaWxsPSIjMDBCOTVDIi8+CjwvZz4KPGcgZmlsdGVyPSJ1cmwoI2ZpbHRlcjRfZl82MDAxXzQwOSkiPgo8ZWxsaXBzZSBjeD0iMTguMTIyNiIgY3k9IjY3LjQxNCIgcng9IjQ4LjU2NzkiIHJ5PSI1My40Njg4IiB0cmFuc2Zvcm09InJvdGF0ZSg0NS42MDY1IDE4LjEyMjYgNjcuNDE0KSIgZmlsbD0iIzAwQjk1QyIvPgo8L2c+CjxnIGZpbHRlcj0idXJsKCNmaWx0ZXI1X2ZfNjAwMV80MDkpIj4KPGVsbGlwc2UgY3g9IjEyMS44MzciIGN5PSIxNjYuOTQ1IiByeD0iNDYuNjM1NiIgcnk9IjQ0LjkwODQiIHRyYW5zZm9ybT0icm90YXRlKDc2LjkyNDMgMTIxLjgzNyAxNjYuOTQ1KSIgZmlsbD0iIzMxODZGRiIvPgo8L2c+CjxnIGZpbHRlcj0idXJsKCNmaWx0ZXI2X2ZfNjAwMV80MDkpIj4KPGVsbGlwc2UgY3g9IjUzLjk0NTYiIGN5PSI1Ni44OTk3IiByeD0iNTMuOTQ1NiIgcnk9IjU2Ljg5OTciIHRyYW5zZm9ybT0ibWF0cml4KC0wLjQwOTUzOSAwLjkxMjI5MyAtMC45MTIyOTQgLTAuNDA5NTM3IDE2Mi44MTEgLTI1Ljg5NSkiIGZpbGw9IiNGQkJDMDQiLz4KPC9nPgo8ZyBmaWx0ZXI9InVybCgjZmlsdGVyN19mXzYwMDFfNDA5KSI+CjxwYXRoIGQ9Ik00LjIxNTU3IDIzOS4wNjNDLTI1LjMyMzEgMjI3LjQ2NyAyNS4xNTc3IDEzMi4wNjEgMzcuNzEwNSAxMDAuMDg1QzUwLjI2MzQgNjguMTA5NyA4NC4zODUzIDUxLjU4ODggMTEzLjkyNCA2My4xODQ4QzE0My40NjMgNzQuNzgwOSAxNzguNDc0IDEzOC42NSAxNjUuOTIxIDE3MC42MjZDMTUzLjM2OCAyMDIuNjAxIDMzLjc1NDMgMjUwLjY1OSA0LjIxNTU3IDIzOS4wNjNaIiBmaWxsPSIjMzE4NkZGIi8+CjwvZz4KPGcgZmlsdGVyPSJ1cmwoI2ZpbHRlcjhfZl82MDAxXzQwOSkiPgo8cGF0aCBkPSJNMTgzLjE5NyAxMjAuMzE1QzE3NS4yODkgMTI5LjU0NSAxNTQuNjUyIDEyNC44MzkgMTM3LjEwMiAxMDkuODAzQzExOS41NTMgOTQuNzY2OCAxMTEuNzM4IDc1LjA5NTUgMTE5LjY0NiA2NS44NjU2QzEyNy41NTQgNTYuNjM1NyAxNDguMTkxIDYxLjM0MjMgMTY1Ljc0IDc2LjM3ODJDMTgzLjI4OSA5MS40MTQgMTkxLjEwNSAxMTEuMDg1IDE4My4xOTcgMTIwLjMxNVoiIGZpbGw9IiM3NDlCRkYiLz4KPC9nPgo8ZyBmaWx0ZXI9InVybCgjZmlsdGVyOV9mXzYwMDFfNDA5KSI+CjxlbGxpcHNlIGN4PSIxNDguOTI4IiBjeT0iMzYuNzI1MiIgcng9IjcxLjEwMTgiIHJ5PSI0NC4xOTkiIHRyYW5zZm9ybT0icm90YXRlKDM0LjA3NjMgMTQ4LjkyOCAzNi43MjUyKSIgZmlsbD0iI0ZDNDEzRCIvPgo8L2c+CjxnIGZpbHRlcj0idXJsKCNmaWx0ZXIxMF9mXzYwMDFfNDA5KSI+CjxlbGxpcHNlIGN4PSIzNy44NDgiIGN5PSI0Ni4wMzQ2IiByeD0iMzguMTAwOCIgcnk9IjIyLjE1NzUiIHRyYW5zZm9ybT0icm90YXRlKDExMi41MTYgMzcuODQ4IDQ2LjAzNDYpIiBmaWxsPSIjRkZFRTQ4Ii8+CjwvZz4KPC9nPgo8ZGVmcz4KPGZpbHRlciBpZD0iZmlsdGVyMF9mXzYwMDFfNDA5IiB4PSI0LjA5NTkxIiB5PSItNDQuMTc2MSIgd2lkdGg9IjExMS4wMzciIGhlaWdodD0iOTguNDQxNiIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIiBjb2xvci1pbnRlcnBvbGF0aW9uLWZpbHRlcnM9InNSR0IiPgo8ZmVHYXVzc2lhbkJsdXIgc3RkRGV2aWF0aW9uPSI2LjI1MjM0Ii8+CjwvZmlsdGVyPgo8ZmlsdGVyIGlkPSJmaWx0ZXIxX2ZfNjAwMV80MDkiIHg9IjQ2LjI5NzQiIHk9Ii01My4wMDA5IiB3aWR0aD0iMjE3LjczMSIgaGVpZ2h0PSIyMTUuODYiIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj4KPGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMzAuMjI2OCIvPgo8L2ZpbHRlcj4KPGZpbHRlciBpZD0iZmlsdGVyMl9mXzYwMDFfNDA5IiB4PSItMTAwLjAxOCIgeT0iLTM2Ljc1NTgiIHdpZHRoPSIyMjkuMjM4IiBoZWlnaHQ9IjIwNC4zOTciIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj4KPGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMjUuNjk1NyIvPgo8L2ZpbHRlcj4KPGZpbHRlciBpZD0iZmlsdGVyM19mXzYwMDFfNDA5IiB4PSItMTAwLjAxOCIgeT0iLTM2Ljc1NTgiIHdpZHRoPSIyMjkuMjM4IiBoZWlnaHQ9IjIwNC4zOTciIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj4KPGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMjUuNjk1NyIvPgo8L2ZpbHRlcj4KPGZpbHRlciBpZD0iZmlsdGVyNF9mXzYwMDFfNDA5IiB4PSItODQuMzk4NSIgeT0iLTM1LjAwMyIgd2lkdGg9IjIwNS4wNDIiIGhlaWdodD0iMjA0LjgzNCIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIiBjb2xvci1pbnRlcnBvbGF0aW9uLWZpbHRlcnM9InNSR0IiPgo8ZmVHYXVzc2lhbkJsdXIgc3RkRGV2aWF0aW9uPSIyNS42OTU3Ii8+CjwvZmlsdGVyPgo8ZmlsdGVyIGlkPSJmaWx0ZXI1X2ZfNjAwMV80MDkiIHg9IjI3Ljk5MTUiIHk9IjcxLjU0OTMiIHdpZHRoPSIxODcuNjkxIiBoZWlnaHQ9IjE5MC43OTEiIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj4KPGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMjQuNDE4NCIvPgo8L2ZpbHRlcj4KPGZpbHRlciBpZD0iZmlsdGVyNl9mXzYwMDFfNDA5IiB4PSItMTEuODgwOCIgeT0iLTk4LjcwODUiIHdpZHRoPSIyMDEuMzgiIGhlaWdodD0iMTk3LjQ1IiBmaWx0ZXJVbml0cz0idXNlclNwYWNlT25Vc2UiIGNvbG9yLWludGVycG9sYXRpb24tZmlsdGVycz0ic1JHQiI+CjxmZUdhdXNzaWFuQmx1ciBzdGREZXZpYXRpb249IjIyLjEzMDEiLz4KPC9maWx0ZXI+CjxmaWx0ZXIgaWQ9ImZpbHRlcjdfZl82MDAxXzQwOSIgeD0iLTQ0LjQ0MzIiIHk9IjE5Ljk1MjIiIHdpZHRoPSIyNTIuNTEzIiBoZWlnaHQ9IjI2MC40MDQiIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj4KPGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMTkuNzYzMSIvPgo8L2ZpbHRlcj4KPGZpbHRlciBpZD0iZmlsdGVyOF9mXzYwMDFfNDA5IiB4PSI4MS4xOTE1IiB5PSIyNS43NzIyIiB3aWR0aD0iMTQwLjQ2IiBoZWlnaHQ9IjEzNC42MzciIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj4KPGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMTcuNjg0MyIvPgo8L2ZpbHRlcj4KPGZpbHRlciBpZD0iZmlsdGVyOV9mXzYwMDFfNDA5IiB4PSI1NS4xNDk5IiB5PSItNDcuMjUzMSIgd2lkdGg9IjE4Ny41NTUiIGhlaWdodD0iMTY3Ljk1NyIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIiBjb2xvci1pbnRlcnBvbGF0aW9uLWZpbHRlcnM9InNSR0IiPgo8ZmVHYXVzc2lhbkJsdXIgc3RkRGV2aWF0aW9uPSIxNC45MzY1Ii8+CjwvZmlsdGVyPgo8ZmlsdGVyIGlkPSJmaWx0ZXIxMF9mXzYwMDFfNDA5IiB4PSItMjQuMjYzMyIgeT0iLTI3LjE1MTUiIHdpZHRoPSIxMjQuMjIzIiBoZWlnaHQ9IjE0Ni4zNzIiIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj4KPGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMTguNDg2NSIvPgo8L2ZpbHRlcj4KPC9kZWZzPgo8L3N2Zz4K',
  'grok': 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHNoYXBlLXJlbmRlcmluZz0iZ2VvbWV0cmljUHJlY2lzaW9uIiB0ZXh0LXJlbmRlcmluZz0iZ2VvbWV0cmljUHJlY2lzaW9uIiBpbWFnZS1yZW5kZXJpbmc9Im9wdGltaXplUXVhbGl0eSIgZmlsbC1ydWxlPSJldmVub2RkIiBjbGlwLXJ1bGU9ImV2ZW5vZGQiIHZpZXdCb3g9IjAgMCA1MTIgNTA5LjY0MSI+PHBhdGggZD0iTTExNS42MTIgMGgyODAuNzc2QzQ1OS45NzUgMCA1MTIgNTIuMDI2IDUxMiAxMTUuNjEydjI3OC40MTZjMCA2My41ODctNTIuMDI1IDExNS42MTMtMTE1LjYxMiAxMTUuNjEzSDExNS42MTJDNTIuMDI2IDUwOS42NDEgMCA0NTcuNjE1IDAgMzk0LjAyOFYxMTUuNjEyQzAgNTIuMDI2IDUyLjAyNiAwIDExNS42MTIgMHoiLz48cGF0aCBmaWxsPSIjZmZmIiBkPSJNMjEzLjIzNSAzMDYuMDE5bDE3OC45NzYtMTgwLjAwMnYuMTY5bDUxLjY5NS01MS43NjNjLS45MjQgMS4zMi0xLjg2IDIuNjA1LTIuNzg1IDMuODktMzkuMjgxIDU0LjE2NC01OC40NiA4MC42NDktNDMuMDcgMTQ2LjkyMmwtLjA5LS4xMDFjMTAuNjEgNDUuMTEtLjc0NCA5NS4xMzctMzcuMzk4IDEzMS44MzYtNDYuMjE2IDQ2LjMwNi0xMjAuMTY3IDU2LjYxMS0xODEuMDYzIDE0LjkyOGw0Mi40NjItMTkuNjc1YzM4Ljg2MyAxNS4yNzggODEuMzkyIDguNTcgMTExLjk0Ny0yMi4wMyAzMC41NjYtMzAuNiAzNy40MzItNzUuMTU5IDIyLjA2NS0xMTIuMjUyLTIuOTItNy4wMjUtMTEuNjctOC43OTUtMTcuNzkyLTQuMjYzbC0xMjQuOTQ3IDkyLjM0MXptLTI1Ljc4NiAyMi40MzdsLS4wMzMuMDM0TDY4LjA5NCA0MzUuMjE3YzcuNTY1LTEwLjQyOSAxNi45NTctMjAuMjk0IDI2LjMyNy0zMC4xNDkgMjYuNDI4LTI3LjgwMyA1Mi42NTMtNTUuMzU5IDM2LjY1NC05NC4zMDItMjEuNDIyLTUyLjExMi04Ljk1Mi0xMTMuMTc3IDMwLjcyNC0xNTIuODk4IDQxLjI0My00MS4yNTQgMTAxLjk4LTUxLjY2MSAxNTIuNzA2LTMwLjc1OCAxMS4yMyA0LjE3MiAyMS4wMTYgMTAuMTE0IDI4LjYzOCAxNS42MzlsLTQyLjM1OSAxOS41ODRjLTM5LjQ0LTE2LjU2My04NC42MjktNS4yOTktMTEyLjIwNyAyMi4zMTMtMzcuMjk4IDM3LjMwOC00NC44NCAxMDIuMDAzLTEuMTI4IDE0My44MXoiLz48L3N2Zz4='
}

function ProviderIcon({ id }) {
  const src = PROVIDER_LOGOS[id] || PROVIDER_LOGOS.grok
  return jsx('span', {
    'aria-hidden': true,
    style: {
      width: '28px',
      height: '28px',
      borderRadius: '7px',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      flex: 'none',
      overflow: 'hidden',
      background: 'var(--ui-bg-secondary)',
      border: '1px solid var(--ui-stroke-tertiary)'
    },
    children: jsx('img', {
      src,
      alt: '',
      draggable: false,
      style: {
        width: '22px',
        height: '22px',
        objectFit: 'contain',
        display: 'block'
      }
    })
  })
}

function QuotaCard({ provider }) {
  const windows = provider.windows || []
  return jsxs('section', {
    style: {
      background: 'var(--ui-bg-card)',
      border: '1px solid var(--ui-stroke-secondary)',
      borderRadius: '10px',
      padding: '14px 14px 9px',
      minWidth: 0
    },
    children: [
      jsxs('header', {
        style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '7px' },
        children: [
          jsx('div', {
            style: {
              position: 'relative',
              width: '28px',
              height: '28px',
              flex: 'none'
            },
            children: [
              jsx(ProviderIcon, { id: provider.id }),
              jsx('span', {
                style: {
                  position: 'absolute',
                  right: '-2px',
                  bottom: '-2px',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: STATUS_COLOR[worstStatus(provider)],
                  boxShadow: '0 0 0 2px var(--ui-bg-card)'
                }
              })
            ]
          }),
          jsx('span', {
            style: { fontSize: '0.95rem', fontWeight: 650, color: 'var(--ui-text-primary)' },
            children: provider.title
          }),
          provider.plan
            ? jsx('span', {
                style: {
                  marginLeft: 'auto',
                  fontSize: '0.67rem',
                  color: 'var(--ui-text-tertiary)',
                  border: '1px solid var(--ui-stroke-tertiary)',
                  borderRadius: '999px',
                  padding: '1px 7px'
                },
                children: provider.plan
              })
            : null
        ]
      }),
      windows.map((w, index) => {
        const used = Math.max(0, Math.min(100, Number(w.used_percent) || 0))
        return jsxs('div', {
          key: w.label,
          style: {
            padding: index === 0 ? '4px 0 7px' : '8px 0 7px',
            borderTop: index === 0 ? 'none' : '1px solid var(--ui-stroke-quaternary)'
          },
          children: [
            jsxs('div', {
              style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px' },
              children: [
                jsx('span', {
                  style: { fontSize: '0.81rem', fontWeight: 600, color: 'var(--ui-text-primary)' },
                  children: w.label
                }),
                jsx('span', {
                  style: { fontSize: '0.78rem', color: 'var(--ui-text-secondary)', whiteSpace: 'nowrap' },
                  children: Math.round(used) + '% used'
                })
              ]
            }),
            jsx(QuotaBar, { used: used, time: w.time_percent }),
            w.reset_at
              ? jsx('div', {
                  style: { fontSize: '0.69rem', color: 'var(--ui-text-tertiary)' },
                  children: '↻ ' + formatRelative(w.reset_at) + ' · ' + formatLocal(w.reset_at)
                })
              : null
          ]
        })
      })
    ]
  })
}

function QuotaPage() {
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: [ID, 'overview'],
    queryFn: () => {
      if (!rest) throw new Error('Quota backend is not ready')
      return rest('/overview')
    },
    refetchInterval: 60000,
    staleTime: 30000,
    retry: 1
  })
  const providers = (data && data.providers) || []

  const buttonStyle = {
    flex: 'none',
    padding: '7px 13px',
    borderRadius: '7px',
    border: '1px solid var(--ui-stroke-secondary)',
    background: 'var(--ui-bg-secondary)',
    color: 'var(--ui-text-primary)',
    fontSize: '0.8rem',
    cursor: 'pointer'
  }

  return jsx('div', {
    style: {
      height: '100%',
      overflowY: 'auto',
      boxSizing: 'border-box',
      padding: '28px 32px 48px',
      color: 'var(--ui-text-primary)'
    },
    children: jsxs('div', {
      style: { maxWidth: '1100px', margin: '0 auto' },
      children: [
        jsxs('header', {
          style: {
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '16px',
            marginBottom: '20px'
          },
          children: [
            jsxs('div', {
              children: [
                jsx('h1', {
                  style: { margin: 0, fontSize: '1.5rem', fontWeight: 700, letterSpacing: '-0.02em' },
                  children: 'Model & Provider Quotas'
                }),
                jsx('p', {
                  style: { margin: '6px 0 0', fontSize: '0.82rem', color: 'var(--ui-text-secondary)' },
                  children: 'OpenCode Go · Antigravity · Grok — live quota windows and pace markers'
                })
              ]
            }),
            jsx('button', {
              type: 'button',
              onClick: () => refetch(),
              disabled: isFetching,
              style: buttonStyle,
              children: isFetching ? 'Refreshing…' : 'Refresh'
            })
          ]
        }),
        error
          ? jsx('div', {
              style: { padding: '16px 0', fontSize: '0.86rem', color: 'var(--ui-orange)' },
              children: 'Could not load quota data: ' + (error.message || String(error))
            })
          : null,
        isLoading && !data
          ? jsx('div', {
              style: { padding: '20px 0', fontSize: '0.86rem', color: 'var(--ui-text-secondary)' },
              children: 'Loading quota…'
            })
          : null,
        providers.length
          ? jsx('div', {
              style: {
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '14px',
                alignItems: 'start'
              },
              children: providers.map(provider =>
                jsx(QuotaCard, { provider, key: provider.id })
              )
            })
          : !isLoading
            ? jsx('div', {
                style: { padding: '20px 0', fontSize: '0.86rem', color: 'var(--ui-text-secondary)' },
                children: 'No quota data available right now.'
              })
            : null
      ]
    })
  })
}

function QuotaPane() {
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: [ID, 'overview'],
    queryFn: () => {
      if (!rest) throw new Error('Quota backend is not ready')
      return rest('/overview')
    },
    refetchInterval: 60000,
    staleTime: 30000,
    retry: 1
  })
  const providers = (data && data.providers) || []

  return jsxs('div', {
    style: {
      height: '100%',
      overflowY: 'auto',
      boxSizing: 'border-box',
      padding: '10px 10px 18px',
      color: 'var(--ui-text-primary)'
    },
    children: [
      jsx('style', { key: 'bar-style', children: BAR_STYLE }),
      jsxs('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '8px'
        },
        children: [
          jsx('span', {
            style: { fontSize: '0.7rem', color: 'var(--ui-text-tertiary)' },
            children: data && data.generated_at
              ? 'Updated ' + new Date(data.generated_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit'
                })
              : 'Live quota usage'
          }),
          jsx('button', {
            type: 'button',
            onClick: () => refetch(),
            disabled: isFetching,
            style: {
              padding: '3px 8px',
              borderRadius: '6px',
              border: '1px solid var(--ui-stroke-secondary)',
              background: 'var(--ui-bg-secondary)',
              color: 'var(--ui-text-secondary)',
              fontSize: '0.7rem',
              cursor: 'pointer'
            },
            children: isFetching ? '…' : 'Refresh'
          })
        ]
      }),
      error
        ? jsx('div', {
            style: { padding: '8px 0', fontSize: '0.78rem', color: 'var(--ui-orange)' },
            children: 'Could not load quota data: ' + (error.message || String(error))
          })
        : null,
      isLoading && !data
        ? jsx('div', {
            style: { padding: '12px 0', fontSize: '0.78rem', color: 'var(--ui-text-secondary)' },
            children: 'Loading quota…'
          })
        : null,
      providers.length
        ? jsx('div', {
            style: { display: 'flex', flexDirection: 'column', gap: '10px' },
            children: providers.map(provider =>
              jsx(QuotaCard, { provider, key: provider.id })
            )
          })
        : !isLoading
          ? jsx('div', {
              style: { padding: '12px 0', fontSize: '0.78rem', color: 'var(--ui-text-secondary)' },
              children: 'No quota data available right now.'
            })
          : null
    ]
  })
}

function worstWindow(provider) {
  return (provider.windows || []).reduce((worst, w) => {
    if (!worst) return w
    return (Number(w.used_percent) || 0) > (Number(worst.used_percent) || 0) ? w : worst
  }, null)
}

function MiniQuotaBar({ used, time }) {
  const usedPct = Math.max(0, Math.min(100, Number(used) || 0))
  const timePct = time == null ? null : Math.max(0, Math.min(100, Number(time)))
  return jsx('div', {
    style: {
      position: 'relative',
      height: '4px',
      borderRadius: '999px',
      background: 'var(--ui-bg-tertiary)',
      overflow: 'hidden',
      marginTop: '4px'
    },
    children: [
      jsx('div', {
        key: 'fill',
        style: {
          width: usedPct + '%',
          height: '100%',
          background: STATUS_COLOR[statusFor(usedPct)],
          borderRadius: '999px'
        }
      }),
      timePct == null
        ? null
        : jsx('div', {
            key: 'marker',
            style: {
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: Math.min(99, timePct) + '%',
              width: '1px',
              background: 'var(--ui-text-primary)',
              opacity: 0.8
            }
          })
    ]
  })
}

function SidebarQuotaSummary() {
  const { data } = useQuery({
    queryKey: [ID, 'overview'],
    queryFn: () => {
      if (!rest) throw new Error('Quota backend is not ready')
      return rest('/overview')
    },
    refetchInterval: 60000,
    staleTime: 30000,
    retry: 1
  })
  const providers = (data && data.providers) || []
  if (!providers.length) return null

  return jsxs('div', {
    role: 'button',
    tabIndex: 0,
    title: 'Open quota page',
    onClick: () => host.navigate('/quota'),
    onKeyDown: event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        host.navigate('/quota')
      }
    },
    style: {
      cursor: 'pointer',
      padding: '8px 9px',
      border: '1px solid var(--ui-stroke-secondary)',
      borderRadius: '8px',
      background: 'var(--ui-bg-card)'
    },
    children: [
      jsxs('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '6px'
        },
        children: [
          jsx('span', {
            style: {
              fontSize: '0.66rem',
              fontWeight: 600,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              color: 'var(--ui-text-tertiary)'
            },
            children: 'Quota'
          }),
          jsx('span', {
            style: { fontSize: '0.64rem', color: 'var(--ui-text-tertiary)' },
            children: 'Details →'
          })
        ]
      }),
      jsx('div', {
        style: { display: 'flex', flexDirection: 'column', gap: '7px' },
        children: providers.map(provider => {
          const w = worstWindow(provider)
          if (!w) return null
          const used = Number(w.used_percent) || 0
          return jsxs('div', {
            key: provider.id,
            children: [
              jsxs('div', {
                style: {
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: '6px'
                },
                children: [
                  jsx('span', {
                    style: {
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      color: 'var(--ui-text-primary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    },
                    children: provider.title
                  }),
                  jsx('span', {
                    style: {
                      fontSize: '0.67rem',
                      color: 'var(--ui-text-secondary)',
                      whiteSpace: 'nowrap'
                    },
                    children: w.label + ' · ' + Math.round(used) + '%'
                  })
                ]
              }),
              jsx(MiniQuotaBar, { used, time: w.time_percent })
            ]
          })
        })
      })
    ]
  })
}

function QuotaNavIcon() {
  return jsx(Codicon, { name: 'graph' })
}

export default {
  id: ID,
  name: 'Quota',
  description: 'OpenCode Go, Antigravity and Grok quota cards from the /usage sources.',
  register(ctx) {
    rest = ctx.rest
    ctx.onDispose(() => {
      rest = null
    })

    ctx.register({
      id: 'sidebar-pane',
      area: 'panes',
      title: 'Quota',
      order: 20,
      data: {
        placement: 'right',
        width: '300px',
        uncloseable: true
      },
      render: () => jsx(QuotaPane, {})
    })
  }
}
