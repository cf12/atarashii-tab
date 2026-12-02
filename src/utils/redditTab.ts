type Tab = {
  id?: number
  status?: string
  url?: string
  pendingUrl?: string
}

type ChromeTabApi = {
  tabs: {
    create(options: { url: string; active: boolean }): Promise<Tab>
    get(tabId: number): Promise<Tab>
    update(tabId: number, options: { url: string }): Promise<Tab>
    remove(tabId: number): Promise<void>
  }
  scripting: {
    executeScript(options: {
      target: { tabId: number }
      func: (url: string) => string | null
      args: [string]
    }): Promise<Array<{ result?: string | null }>>
  }
}

const NAVIGATION_TIMEOUT_MS = 12_000

export function createRedditTab(signal?: AbortSignal) {
  const chrome = (globalThis as { chrome?: Partial<ChromeTabApi> }).chrome
  if (!chrome?.tabs || !chrome.scripting) return

  const { tabs, scripting } = chrome
  let tabId: number | undefined
  let lastUrl: string | undefined

  async function close() {
    if (tabId === undefined) return
    const closingTab = tabId
    tabId = undefined
    window.removeEventListener("pagehide", close)
    signal?.removeEventListener("abort", close)
    // Chrome may have already closed the tab.
    await tabs.remove(closingTab).catch(() => undefined)
  }

  async function read(url: string) {
    if (tabId === undefined) {
      tabId = (await tabs.create({ url, active: false })).id
      if (tabId === undefined) throw new Error("Chrome could not open the Reddit feed")
      signal?.throwIfAborted()
      window.addEventListener("pagehide", close, { once: true })
      signal?.addEventListener("abort", close, { once: true })
    } else {
      await tabs.update(tabId, { url })
    }

    const navigationTab = tabId
    const deadline = Date.now() + NAVIGATION_TIMEOUT_MS
    let tab = await tabs.get(navigationTab)
    while (tab.status !== "complete" || tab.pendingUrl || tab.url === lastUrl) {
      signal?.throwIfAborted()
      if (Date.now() >= deadline) throw new Error("Timed out opening the Reddit feed")
      await new Promise((resolve) => setTimeout(resolve, 100))
      tab = await tabs.get(navigationTab)
    }

    signal?.throwIfAborted()
    // Read only the JSON document we navigated to, including after a redirect or tab switch.
    if (tab.url !== url) throw new Error("Reddit redirected the feed")
    lastUrl = url

    const [injection] = await scripting.executeScript({
      target: { tabId: navigationTab },
      func: (expectedUrl) => location.href === expectedUrl
        ? document.querySelector("body > pre")?.textContent ?? null
        : null,
      args: [url],
    })
    if (!injection?.result) throw new Error("Reddit did not load a JSON feed")

    return JSON.parse(injection.result) as unknown
  }

  return { read, close }
}
