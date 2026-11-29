// 必须排在其它 import 之前：老 WebView 缺的 API 要在任何模块执行前补上
import './app/compat.js'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { setupPreferences } from './app/preferences.js'
import { setupTheme } from './app/theme.js'
import { ErrorBoundary } from './components/base/ErrorBoundary.js'
import { ensureKatex } from './services/markdown/katex.js'
import { setupAutoRead } from './services/speech/autoRead.js'
import './app/theme.css'
import './app/global.css'

ensureKatex()
setupPreferences()
setupTheme()
setupAutoRead()

createRoot(document.getElementById('root') as HTMLElement).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
)

// 告诉安卓壳子「页面真的跑起来了」，原生那边据此收起「正在加载 / 没能启动」的状态层。
// 浏览器里没有这个桥，可选调用即可。
;(
  window as unknown as { AndroidBridge?: { notifyReady?: () => void } }
).AndroidBridge?.notifyReady?.()

// 系统返回键：设置 / 搜索页 / 抽屉逐级退出，处理不了才让原生退出应用
import {
  closeSettings,
  setCreditsOpen,
  setMoreOpen,
  useSettingsDialog,
} from './components/settings/settingsDialogState.js'
import {
  closeMobileSider,
  openMobileSider,
  useMobileSider,
} from './components/sider/mobileSiderState.js'
import { useSessionSearch } from './services/chat/searchState.js'
import { useChatStore } from './services/chat/store.js'

;(
  window as unknown as { __dsBack?: () => boolean }
).__dsBack = () => {
  // 设置里的二级抽屉（更多 / 开发者名单）：走 Modal 自己的关闭流程，
  // 这样和手动点关闭一样播放「向右滑出」，回到设置主界面
  const closeModal = (window as unknown as { __dsCloseModal?: () => void }).__dsCloseModal
  if (useSettingsDialog.getState().creditsOpen && closeModal) {
    closeModal()
    return true
  }
  if (useSettingsDialog.getState().moreOpen && closeModal) {
    closeModal()
    return true
  }
  if (
    (useSettingsDialog.getState().creditsOpen || useSettingsDialog.getState().moreOpen) &&
    closeModal === undefined
  ) {
    // 兜底：万一 Modal 还没注册通道，直接清状态
    setCreditsOpen(false)
    setMoreOpen(false)
    return true
  }
  if (useSettingsDialog.getState().open) {
    closeSettings()
    return true
  }
  const search = useSessionSearch.getState()
  if (search.searchFocused) {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
    // 退出全屏搜索页：回到侧栏列表，清空输入并移除焦点；再按一次才关抽屉
    useSessionSearch.setState({ query: '', searchFocused: false, restoreSearch: false })
    return true
  }
  if (useMobileSider.getState().open) {
    closeMobileSider()
    return true
  }
  // 会话页按返回：先回到上一级（打开会话列表侧栏），再按才退出应用
  if (useChatStore.getState().activeId) {
    openMobileSider()
    return true
  }
  return false
}
