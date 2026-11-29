import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useTranslate } from '../../i18n/index.js'
import { IconCloseFill14 } from './icons.js'
import styles from './ImageViewer.module.css'

/**
 * 全屏看图。原版 App 里点消息中的图片能放大查看，网页版原来是把图片做成
 * `<a target="_blank">`，而 WebView 不处理新窗口，点了没有任何反应。
 *
 * 手势：双指缩放、放大后单指拖动、双击在 1x 与 2.5x 之间切换、点空白或 ✕ 关闭。
 */
const MIN_SCALE = 1
const MAX_SCALE = 6
const DOUBLE_TAP_SCALE = 2.5

const ImageViewer = ({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) => {
  const t = useTranslate()
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; scale: number; cx: number; cy: number } | null>(null)
  const lastTap = useRef(0)
  /** 当前变换值放 ref 里：手势计算必须同步拿到最新值，不能用异步的 state */
  const view = useRef({ scale: 1, x: 0, y: 0 })
  /** 拖拽中去掉过渡动画，保证跟手；缩放/双击保留过渡。用 state 驱动 style */
  const [dragging, setDragging] = useState(false)

  const clampScale = (value: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))

  /**
   * 把图片限制在视口内：图片实际显示尺寸 = 原始尺寸 × scale，
   * 允许的位移范围就是「放大出来的那部分」的一半，这样不会把图片拖出屏幕露黑边。
   */
  const clampOffset = (scale: number, x: number, y: number) => {
    const image = imageRef.current
    const mask = maskRef.current
    if (!image || !mask) {
      return { x, y }
    }
    const baseWidth = image.clientWidth
    const baseHeight = image.clientHeight
    const maxX = (baseWidth * scale - mask.clientWidth) / 2
    const maxY = (baseHeight * scale - mask.clientHeight) / 2
    return {
      x: Math.min(Math.max(x, -Math.max(0, maxX)), Math.max(0, maxX)),
      y: Math.min(Math.max(y, -Math.max(0, maxY)), Math.max(0, maxY)),
    }
  }

  const applyView = (next: { scale: number; x: number; y: number }) => {
    view.current = next
    setScale(next.scale)
    setOffset({ x: next.x, y: next.y })
  }

  const imageRef = useRef<HTMLImageElement>(null)
  const maskRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    // 看图期间屏蔽底层的抽屉手势：图片查看器是 portal 到 body，
    // 触摸事件会冒泡到 document，不标记的话拖图片会把侧栏一起拖出来
    document.body.classList.add('dsh-image-viewer-open')
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.classList.remove('dsh-image-viewer-open')
    }
  }, [onClose])

  const onPointerDown = (event: ReactPointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        scale: view.current.scale,
        // 双指中点为缩放锚点：捏哪里就放大哪里
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
      }
      return
    }
    if (pointers.current.size === 1) {
      const now = Date.now()
      if (now - lastTap.current < 300) {
        // 双击以点击位置为锚点切换缩放
        const target = view.current.scale > 1 ? 1 : DOUBLE_TAP_SCALE
        const mask = maskRef.current
        if (!mask) {
          return
        }
        const rect = mask.getBoundingClientRect()
        const px = event.clientX - (rect.left + rect.width / 2)
        const py = event.clientY - (rect.top + rect.height / 2)
        const ratio = target / view.current.scale
        // 让点击的那一点在缩放前后保持原位
        const next = clampOffset(
          target,
          px - (px - view.current.x) * ratio,
          py - (py - view.current.y) * ratio
        )
        applyView({ scale: target, ...next })
        lastTap.current = 0
        return
      }
      lastTap.current = now
    }
  }

  const onPointerMove = (event: ReactPointerEvent) => {
    const previous = pointers.current.get(event.pointerId)
    if (!previous) {
      return
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinch.current.distance <= 0) {
        return
      }
      const scale = clampScale((pinch.current.scale * distance) / pinch.current.distance)
      // 缩放也跟手：关掉过渡
      setDragging(true)
      // 当前两指中点（视口坐标）
      const midX = (a.x + b.x) / 2
      const midY = (a.y + b.y) / 2
      const mask = maskRef.current
      if (!mask) {
        return
      }
      const rect = mask.getBoundingClientRect()
      // 转成相对容器中心的坐标，和 offset 同一坐标系
      const cx = midX - (rect.left + rect.width / 2)
      const cy = midY - (rect.top + rect.height / 2)
      // 分两步：
      // 1) 以「上一帧中点」为锚点缩放，保证捏哪里放大哪里；
      // 2) 加上两指整体的平移量（本帧中点 - 上一帧中点），让图片跟着手走。
      const oldCx = pinch.current.cx - (rect.left + rect.width / 2)
      const oldCy = pinch.current.cy - (rect.top + rect.height / 2)
      const ratio = scale / view.current.scale
      const scaledX = oldCx - (oldCx - view.current.x) * ratio
      const scaledY = oldCy - (oldCy - view.current.y) * ratio
      const next = clampOffset(
        scale,
        scaledX + (cx - oldCx),
        scaledY + (cy - oldCy)
      )
      applyView({ scale, ...next })
      // 更新基准：这一帧的距离和中点作为下一帧的参照
      pinch.current = { distance, scale, cx: midX, cy: midY }
      return
    }

    if (pointers.current.size === 1 && view.current.scale > 1) {
      // 拖拽时关掉过渡，严格跟手
      setDragging(true)
      const next = clampOffset(
        view.current.scale,
        view.current.x + (event.clientX - previous.x),
        view.current.y + (event.clientY - previous.y)
      )
      applyView({ scale: view.current.scale, ...next })
    }
  }

  const onPointerUp = (event: ReactPointerEvent) => {
    pointers.current.delete(event.pointerId)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (pointers.current.size < 2) {
      pinch.current = null
    }
    if (pointers.current.size === 0) {
      setDragging(false)
    }
  }

  return (
    <div
      ref={maskRef}
      className={styles.mask}
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      data-allow-pinch
      onClick={() => {
        if (scale <= 1) {
          onClose()
        }
      }}
    >
      <button
        type="button"
        className={styles.close}
        aria-label={t('close')}
        onClick={(event) => {
          event.stopPropagation()
          onClose()
        }}
      >
        <IconCloseFill14 />
      </button>
      <img
        ref={imageRef}
        className={styles.image}
        src={url}
        alt={alt}
        draggable={false}
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          transition: dragging ? 'none' : undefined,
          cursor: scale > 1 ? 'grab' : 'zoom-in',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(event) => event.preventDefault()}
        onClick={(event) => event.stopPropagation()}
      />
    </div>
  )
}

let host: HTMLElement | null = null
let root: Root | null = null

/** 打开全屏看图；再次调用会替换当前展示的图片 */
export const openImageViewer = (url: string, alt: string) => {
  if (!root) {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  }
  const close = () => root?.render(null)
  root.render(<ImageViewer url={url} alt={alt} onClose={close} />)
}
