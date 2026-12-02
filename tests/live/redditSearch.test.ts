import { describe, expect, it, vi } from "vitest"
import { ConfigStore } from "../../src/stores/ConfigStore"
import { fetchPosts } from "../../src/utils/fetchPosts"

describe.skipIf(process.env.REDDIT_LIVE !== "1")("live Old Reddit wallpaper listing", () => {
  it("returns wallpaper images from top.json while signed out", async () => {
    const fetchPage = globalThis.fetch
    const signal = AbortSignal.timeout(15_000)
    vi.stubGlobal("fetch", (url: RequestInfo | URL, options?: RequestInit) =>
      fetchPage(url, { ...options, credentials: "omit", signal }),
    )

    const posts = await fetchPosts(ConfigStore)

    expect(posts.length).toBeGreaterThan(0)
    for (const post of posts) {
      expect(new URL(post.url).origin).toBe("https://i.redd.it")
    }
  }, 30_000)
})
