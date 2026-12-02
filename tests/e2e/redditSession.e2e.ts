import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer, type Server } from "node:https"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, expect, test as base, type BrowserContext, type Page } from "@playwright/test"
import type { AddressInfo } from "node:net"

const extension = fileURLToPath(new URL("../../dist", import.meta.url))
const reddit = "https://old.reddit.com"
const wallpaper = {
  id: "abc123",
  title: "Session test wallpaper",
  url: "https://i.redd.it/session-test.jpg",
  link_flair_text: "Desktop",
  over_18: false,
}

type FeedRequest = { navigation: boolean; hasSession: boolean }

type RedditSession = {
  context: BrowserContext
  page: Page
  feedRequests: FeedRequest[]
}

const test = base.extend<{ signedIn: boolean; redditSession: RedditSession }>({
  signedIn: [false, { option: true }],
  redditSession: async ({ signedIn }, runTest) => {
    const directory = await mkdtemp(join(tmpdir(), "atarashii-e2e-"))
    const key = join(directory, "key.pem")
    const cert = join(directory, "cert.pem")
    let context: BrowserContext | undefined
    let server: Server | undefined

    try {
      execFileSync("openssl", [
        "req", "-x509", "-nodes", "-newkey", "rsa:2048", "-days", "1",
        "-subj", "/CN=old.reddit.com", "-keyout", key, "-out", cert,
      ], { stdio: "ignore" })

      const feedRequests: FeedRequest[] = []
      server = createServer({ key: await readFile(key), cert: await readFile(cert) }, (request, response) => {
        if (request.headers.host === "i.redd.it" && request.url === "/session-test.jpg") {
          response.writeHead(200, { "Content-Type": "image/svg+xml" })
          response.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')
          return
        }

        const url = new URL(request.url ?? "/", reddit)
        if (url.pathname === "/r/Animewallpaper/top.json") {
          const navigation = request.headers["sec-fetch-mode"] === "navigate"
          const hasSession = request.headers.cookie?.split(/;\s*/).includes("e2e_session=fixture") ?? false
          feedRequests.push({ navigation, hasSession })

          if (navigation && hasSession) {
            response.writeHead(200, { "Content-Type": "application/json" })
            response.end(JSON.stringify({ data: { after: null, children: [{ data: wallpaper }] } }))
          } else {
            response.writeHead(302, { Location: "/login/" })
            response.end()
          }
          return
        }

        if (url.pathname === "/login/") {
          response.writeHead(200, { "Content-Type": "text/html" })
          response.end("<html><title>Old Reddit sign-in</title><body>Sign in</body></html>")
          return
        }

        response.writeHead(404)
        response.end()
      })
      const fixture = server
      await new Promise<void>((resolve, reject) => {
        fixture.once("error", reject)
        fixture.listen(0, "127.0.0.1", resolve)
      })
      const address = "127.0.0.1:" + (fixture.address() as AddressInfo).port

      context = await chromium.launchPersistentContext(join(directory, "profile"), {
        channel: "chromium",
        args: [
          "--disable-extensions-except=" + extension,
          "--load-extension=" + extension,
          "--no-proxy-server",
          "--ignore-certificate-errors",
          `--host-resolver-rules=MAP old.reddit.com ${address}, MAP i.redd.it ${address}, MAP fonts.googleapis.com ~NOTFOUND`,
        ],
      })

      if (signedIn) {
        await context.addCookies([{
          name: "e2e_session",
          value: "fixture",
          url: reddit,
          secure: true,
          sameSite: "Strict",
        }])
      }

      const [page] = context.pages()
      await page.goto("chrome://newtab/", { timeout: 10_000 })
      await runTest({ context, page, feedRequests })
    } finally {
      try {
        await context?.close()
      } finally {
        const fixture = server
        if (fixture?.listening) {
          await new Promise<void>((resolve) => fixture.close(() => resolve()))
        }
        await rm(directory, { recursive: true, force: true })
      }
    }
  },
})

test.describe("with an Old Reddit session", () => {
  test.use({ signedIn: true })

  test("uses the session cookie in the temporary tab and loads the wallpaper", async ({ redditSession }) => {
    const { context, page, feedRequests } = redditSession

    await expect(page.getByRole("banner").getByText(wallpaper.title, { exact: true })).toBeVisible()
    await expect(page.locator(".app-frame.load img.bg")).toHaveAttribute("src", wallpaper.url)
    expect(feedRequests.map(({ navigation }) => navigation)).toEqual([false, true])
    expect(feedRequests[1].hasSession).toBe(true)
    expect(context.pages()).toEqual([page])
  })
})

test("offers Old Reddit sign-in when the browser retry also redirects", async ({ redditSession }) => {
  const { context, page, feedRequests } = redditSession
  const status = page.getByRole("status")
  const signIn = status.getByRole("link", { name: "Sign in" })

  await expect(status).toHaveText("Network requests are being blocked by Reddit. Sign in to try again.")
  await expect(signIn).toBeVisible()
  await expect(status.getByRole("link")).toHaveCount(1)
  const url = new URL((await signIn.getAttribute("href"))!)
  expect(url.origin + url.pathname).toBe(reddit + "/login/")
  expect(url.searchParams.get("dest")).toBe(reddit + "/r/Animewallpaper/top/?t=year")
  expect(feedRequests).toEqual([
    { navigation: false, hasSession: false },
    { navigation: true, hasSession: false },
  ])
  expect(context.pages()).toEqual([page])
})
