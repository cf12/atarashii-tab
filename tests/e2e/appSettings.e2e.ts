import { expect, test as base } from "@playwright/test"

const wallpaper = {
  id: "abc123",
  title: "Wallpaper [1920x1080] (Artist)",
  url: "https://i.redd.it/settings-test.jpg",
  link_flair_text: "Desktop",
  over_18: false,
}
const rerolledWallpaper = {
  ...wallpaper,
  id: "def456",
  title: "Rerolled wallpaper [2560x1440]",
  url: "https://i.redd.it/settings-test-reroll.jpg",
}

const test = base.extend<{ listingRequests: string[] }>({
  listingRequests: async ({ page, baseURL }, runTest) => {
    const requests: string[] = []
    await page.addInitScript(() => { Math.random = () => 0 })
    await page.route("https://fonts.googleapis.com/**", (route) => route.abort())
    await page.route("https://i.redd.it/settings-test*.jpg", (route) => route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    }))
    await page.route("https://old.reddit.com/r/Animewallpaper/top.json?*", (route) => {
      requests.push(route.request().url())
      return route.fulfill({
        headers: {
          "Access-Control-Allow-Origin": baseURL!,
          "Access-Control-Allow-Credentials": "true",
        },
        json: { data: { after: null, children: [{ data: wallpaper }, { data: rerolledWallpaper }] } },
      })
    })
    await runTest(requests)
  },
})

test.beforeEach(async ({ page, listingRequests }) => {
  await page.goto("/")
  await expect(page.locator(".app-frame.load")).toBeVisible()
  expect(listingRequests.length).toBeGreaterThan(0)

  await page.getByRole("button", { name: "Show Menu" }).click()
  await page.getByRole("button", { name: "Settings", exact: true }).click()
})

test("applies and persists the accent color and background dim", async ({ page }) => {
  const root = page.locator("html")
  await page.getByRole("button", { name: "Set primary color to #7c5cff" }).click()
  await page.getByRole("slider").fill("0.5")

  await expect(page.getByText("50%", { exact: true })).toBeVisible()
  await expect(root).toHaveCSS("--primary", "#7c5cff")
  await expect(root).toHaveCSS("--background-dim", "0.5")

  await expect.poll(() => page.evaluate(() => {
    return JSON.parse(localStorage.getItem("config") ?? "{}").theme
  })).toMatchObject({ primary: "#7c5cff", backgroundDim: 0.5 })
  await page.reload()
  await expect(root).toHaveCSS("--primary", "#7c5cff")
  await expect(root).toHaveCSS("--background-dim", "0.5")
})

test("uses a custom color as the active accent", async ({ page }) => {
  const customColor = page.locator('label[aria-label="Choose custom primary color"]')
  await customColor.locator("input").fill("#123456")

  await expect(page.locator("html")).toHaveCSS("--primary", "#123456")
  await expect(customColor).toHaveClass(/\bactive\b/)
})

test("honors disabled reroll effects and uses cached wallpapers", async ({ page, listingRequests }) => {
  await page.evaluate(() => {
    const root = document.documentElement
    const NativeAudioContext = window.AudioContext
    window.AudioContext = class extends NativeAudioContext {
      constructor(options?: AudioContextOptions) {
        super(options)
        root.dataset.playedJingle = "true"
      }
    }

    new MutationObserver(() => {
      if (document.querySelector('[aria-label="Rolling wallpaper"]')) {
        root.dataset.showedFlash = "true"
      }
    }).observe(document.body, { childList: true, subtree: true })
  })

  const jingle = page.locator("label").filter({ hasText: "Reroll jingle" }).getByRole("button")
  const flash = page.locator("label").filter({ hasText: "Large flash" }).getByRole("button")
  await jingle.click()
  await flash.click()
  await expect(jingle).toHaveText("off")
  await expect(flash).toHaveText("off")

  const requestsBeforeReroll = listingRequests.length
  await page.evaluate(() => { Math.random = () => 0.99 })
  await page.getByRole("button", { name: "reroll", exact: true }).click()
  await page.getByRole("button", { name: "History", exact: true }).click()

  await expect(page.getByRole("button", { name: /remove .* from history/i })).toHaveCount(2)
  await expect(page.locator(".app-frame.load img.bg")).toHaveAttribute("src", rerolledWallpaper.url)
  expect(listingRequests).toHaveLength(requestsBeforeReroll)
  const effects = await page.locator("html").evaluate(({ dataset }) => ({
    playedJingle: dataset.playedJingle,
    showedFlash: dataset.showedFlash,
  }))
  expect(effects).toEqual({ playedJingle: undefined, showedFlash: undefined })
})
