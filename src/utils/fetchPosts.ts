import type { ConfigState } from "../stores/ConfigStore"
import type { RedditPost } from "../stores/HistoryStore"
import { createRedditTab } from "./redditTab"

const REDDIT_SUBREDDIT = "https://old.reddit.com/r/Animewallpaper"
const MAX_POSTS = 200
const MAX_PAGES = 10
const TIME_SPAN_SECONDS: Record<string, number> = {
  hour: 3600,
  day: 86400,
  week: 7 * 86400,
  month: 30 * 86400,
  year: 365 * 86400,
}

type ListingPost = RedditPost & {
  link_flair_text: string | null
  over_18: boolean
  created_utc: number
}

type RedditListing = {
  data?: {
    after: string | null
    children: Array<{ data: ListingPost }>
  }
}

function listingSort(config: ConfigState) {
  return config.sort === "hot" || config.sort === "new" ? config.sort : "top"
}

function redditListingPage(config: ConfigState) {
  const sort = listingSort(config)
  const query = sort === "top" ? `?${new URLSearchParams({ t: config.t })}` : ""
  return `${REDDIT_SUBREDDIT}/${sort}/${query}`
}

export function redditLoginPage(config: ConfigState) {
  const query = new URLSearchParams({ dest: redditListingPage(config) })
  return `https://old.reddit.com/login/?${query}`
}

export class RedditListingError extends Error {
  readonly status: number

  constructor(status: number, message = `Reddit request failed (HTTP ${status})`) {
    super(message)
    this.name = "RedditListingError"
    this.status = status
  }
}

async function requestListing(url: string, signal?: AbortSignal) {
  const response = await fetch(url, {
    credentials: "include",
    headers: { Accept: "application/json" },
    ...(signal && { signal }),
  })
  if (response.redirected && new URL(response.url).pathname.startsWith("/login")) {
    throw new RedditListingError(403, "Reddit redirected the listing request to sign-in")
  }
  if (!response.ok) throw new RedditListingError(response.status)

  return response.json() as Promise<unknown>
}

export async function fetchPosts(config: ConfigState, signal?: AbortSignal) {
  const sort = listingSort(config)
  const url = new URL(`${REDDIT_SUBREDDIT}/${sort}.json`)
  url.searchParams.set("limit", "100")
  if (sort === "top") url.searchParams.set("t", config.t)

  const flairMatch = config.q.match(/^flair:\s*(?:"([^"]+)"|(\S+))$/i)
  const flair = (flairMatch?.[1] ?? flairMatch?.[2] ?? "Desktop").toLowerCase()
  const timeSpan = sort === "hot" ? TIME_SPAN_SECONDS[config.t] : undefined
  const earliest = timeSpan ? Date.now() / 1000 - timeSpan : 0
  const posts = new Map<string, RedditPost>()
  const seenCursors = new Set<string>()

  const redditTab = createRedditTab(signal)
  let directError: TypeError | RedditListingError | undefined

  async function readListing(url: string) {
    signal?.throwIfAborted()
    if (!redditTab) return requestListing(url, signal)

    if (!directError) {
      try {
        return await requestListing(url, signal)
      } catch (error) {
        signal?.throwIfAborted()
        if (!(error instanceof TypeError ||
              (error instanceof RedditListingError && [401, 403, 404].includes(error.status)))) {
          throw error
        }
        directError = error
      }
    }

    try {
      return await redditTab.read(url)
    } catch {
      signal?.throwIfAborted()
      throw directError
    }
  }

  try {
    for (let page = 0; page < MAX_PAGES && posts.size < MAX_POSTS; page += 1) {
      const listing = (await readListing(url.href)) as RedditListing | null
      const data = listing?.data
      if (!Array.isArray(data?.children)) throw new Error("Reddit returned an invalid listing")

      for (const { data: post } of data.children) {
        if (!post || typeof post.id !== "string" || typeof post.title !== "string" ||
            (typeof post.url !== "string" || !post.url.startsWith("https://i.redd.it/")) || post.over_18 !== config.nsfw ||
            post.link_flair_text?.trim().toLowerCase() !== flair ||
            (earliest && !(post.created_utc >= earliest)) || posts.has(post.id)) continue

        const { id, title, url, preview } = post
        posts.set(id, { id, title, url, ...(preview && { preview }) })
        if (posts.size === MAX_POSTS) break
      }

      const after = data.after
      if (typeof after !== "string" || !after || seenCursors.has(after)) break
      seenCursors.add(after)
      url.searchParams.set("after", after)
    }
  } finally {
    await redditTab?.close()
  }

  return [...posts.values()]
}
