import { beforeEach, describe, expect, it, vi } from "vitest"
import { ConfigStore } from "../../src/stores/ConfigStore"
import { fetchPosts } from "../../src/utils/fetchPosts"
import { makeListing } from "../helpers"

const first = { id: "abc123", title: "Anime &amp; wallpaper [1920x1080]", url: "https://i.redd.it/one.jpg" }
const second = {
  id: "def456",
  title: "Another wallpaper",
  url: "https://i.redd.it/two.png",
  preview: { images: [{ source: { url: "https://preview.redd.it/two.png", width: 1920, height: 1080 } }] },
}

describe("fetchPosts", () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
  })

  it("paginates the top listing and keeps unique, safe desktop images with their previews", async () => {
    fetchMock
      .mockResolvedValueOnce(makeListing([
        first,
        { ...first, id: "external", url: "https://i.redd.it.example.org/skip.jpg" },
        { ...first, id: "mobile", link_flair_text: "Mobile" },
        { ...first, id: "nsfw", over_18: true },
      ], "t3_next"))
      .mockResolvedValueOnce(makeListing([first, second], "t3_next"))

    await expect(fetchPosts(ConfigStore)).resolves.toEqual([first, second])

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenNthCalledWith(
      1, "https://old.reddit.com/r/Animewallpaper/top.json?limit=100&t=year",
      { credentials: "include", headers: { Accept: "application/json" } },
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2, "https://old.reddit.com/r/Animewallpaper/top.json?limit=100&t=year&after=t3_next",
      expect.anything(),
    )
  })

  it("returns only NSFW images with the configured flair when enabled", async () => {
    fetchMock.mockResolvedValueOnce(makeListing([
      first,
      { ...first, id: "desktop", over_18: true },
      { ...second, over_18: true, link_flair_text: "Mobile" },
    ]))

    await expect(fetchPosts({ ...ConfigStore, q: 'flair:"Mobile"', nsfw: true })).resolves.toEqual([second])
  })

  it("uses the hot listing and applies its time filter locally", async () => {
    const now = Date.now() / 1000
    fetchMock.mockResolvedValueOnce(makeListing([
      { ...first, created_utc: now - 7200 },
      { ...second, created_utc: now - 60 },
    ]))

    await expect(fetchPosts({ ...ConfigStore, sort: "hot", t: "hour" })).resolves.toEqual([second])
    expect(fetchMock).toHaveBeenCalledWith("https://old.reddit.com/r/Animewallpaper/hot.json?limit=100", expect.anything())
  })

  it("uses the new listing", async () => {
    fetchMock.mockResolvedValueOnce(makeListing([first]))

    await expect(fetchPosts({ ...ConfigStore, sort: "new" })).resolves.toEqual([first])
    expect(fetchMock).toHaveBeenCalledWith("https://old.reddit.com/r/Animewallpaper/new.json?limit=100", expect.anything())
  })

  it("reports a blocked later page without returning partial results", async () => {
    fetchMock
      .mockResolvedValueOnce(makeListing([first], "t3_next"))
      .mockResolvedValueOnce(new Response("Blocked", { status: 403 }))

    await expect(fetchPosts(ConfigStore)).rejects.toMatchObject({ status: 403 })
  })

  it("reports an Old Reddit sign-in redirect as blocked", async () => {
    const response = new Response("Sign in", { status: 404 })
    Object.defineProperties(response, {
      redirected: { value: true },
      url: { value: "https://old.reddit.com/login/" },
    })
    fetchMock.mockResolvedValueOnce(response)

    await expect(fetchPosts(ConfigStore)).rejects.toMatchObject({ status: 403 })
  })

  it("retries a blocked request in one browser tab and closes it after reading all pages", async () => {
    const url = "https://old.reddit.com/r/Animewallpaper/top.json?limit=100&t=year"
    const next = `${url}&after=t3_next`
    const tabs = {
      create: vi.fn().mockResolvedValue({ id: 7 }),
      get: vi.fn()
        .mockResolvedValueOnce({ status: "complete", url })
        .mockResolvedValueOnce({ status: "complete", url: next }),
      update: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue(undefined),
    }
    const executeScript = vi.fn()
      .mockResolvedValueOnce([{ result: await makeListing([first], "t3_next").text() }])
      .mockResolvedValueOnce([{ result: await makeListing([second]).text() }])
    vi.stubGlobal("chrome", { tabs, scripting: { executeScript } })
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }))

    await expect(fetchPosts(ConfigStore)).resolves.toEqual([first, second])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(tabs.create).toHaveBeenCalledExactlyOnceWith({ url, active: false })
    expect(tabs.update).toHaveBeenCalledExactlyOnceWith(7, { url: next })
    expect(executeScript).toHaveBeenLastCalledWith(expect.objectContaining({ target: { tabId: 7 }, args: [next] }))
    expect(tabs.remove).toHaveBeenCalledExactlyOnceWith(7)
  })

  it("closes a redirected browser tab without reading the login page", async () => {
    const tabs = {
      create: vi.fn().mockResolvedValue({ id: 7 }),
      get: vi.fn().mockResolvedValue({ status: "complete", url: "https://old.reddit.com/login/" }),
      remove: vi.fn().mockResolvedValue(undefined),
    }
    const executeScript = vi.fn()
    vi.stubGlobal("chrome", { tabs, scripting: { executeScript } })
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }))

    await expect(fetchPosts(ConfigStore)).rejects.toMatchObject({ status: 403 })
    expect(executeScript).not.toHaveBeenCalled()
    expect(tabs.remove).toHaveBeenCalledExactlyOnceWith(7)
  })

  it("rejects an invalid listing so it does not replace cached wallpapers", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: {} }))

    await expect(fetchPosts(ConfigStore)).rejects.toThrow("invalid listing")
  })
})
