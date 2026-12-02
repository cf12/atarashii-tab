# Atarashii Tab Page

![marquee promo tile](marketing/marquee_promo_tile.png)

新しい (New) Tab Page displays your favorite anime wallpapers from the r/Animewallpaper subreddit on your new tab page.

[![Build](https://github.com/cf12/atarashii-tab/actions/workflows/build.yml/badge.svg)](https://github.com/cf12/atarashii-tab/actions/workflows/build.yml)

## Installation

You can install Atarashii Tab from the [Chrome Web Store]( https://chrome.google.com/webstore/detail/atarashii-new-tab-page/dlhcacedlaiagoocbbgkeclgklanpmim), or download the latest release from [GitHub](https://github.com/cf12/atarashii-tab/releases).

## Features

- HD wallpaper backgrounds from [r/Animewallpaper](https://reddit.com/r/Animewallpaper)
- Title, anime, and resolution details pulled from original reddit post
- Browse top, hot, or new wallpapers with time span and NSFW filters
- Pin your favorite wallpapers
- Search for source images on SauceNAO, iqdb.org, and ascii2d.net

## Development

```sh
npm ci
npm run dev
```

Vite serves the new-tab page for local development. To test it as a Chrome extension, run `npm run build:strict`, open `chrome://extensions`, enable **Developer mode**, and use **Load unpacked** to select `dist/`.

## Reddit access

Atarashii requests Old Reddit’s subreddit listings and filters them to desktop wallpapers. If Reddit rejects the extension request, Atarashii retries in a temporary background tab so Chrome can use the same session it uses when you visit Old Reddit. If the retry fails, Atarashii can use previously cached wallpapers. Use **Sign in** and then **Reroll** to refresh the session.

## Tests

Run `npm test -- --run` for the regular test suite. For end-to-end tests, install Chromium with `npx playwright install chromium --no-shell`, make sure `openssl` is on your path, and run `npm run test:e2e`. Playwright starts Vite for the settings tests and builds the unpacked extension for the Reddit session tests. The session tests use a temporary browser profile and a local HTTPS fixture. Run `npm run test:e2e -- --ui` for interactive debugging.

Run `npm run test:live` to check whether Reddit serves usable wallpaper results to a signed-out request from your network.

## Building a release

1. On the release branch, pick the next SemVer version. For example, run `npm version 0.1.11 --no-git-tag-version`. Commit the changes to `package.json` and `package-lock.json`. Vite copies the package version into the built extension manifest.
2. Run `npm test -- --run` and `npm run test:e2e`, then merge the release branch into `main`.
3. Update your local `main`, then create and push an annotated tag for the merged commit. Use the package version with a `v` prefix.

   ```sh
   git switch main
   git pull --ff-only origin main
   git tag -a v0.1.11 -m "Release v0.1.11"
   git push origin v0.1.11
   ```

4. Check that the [Build workflow](https://github.com/cf12/atarashii-tab/actions/workflows/build.yml) succeeds. The tag push triggers the workflow, which builds `dist/` and attaches `atarashii-new-tab.zip` to the [GitHub release](https://github.com/cf12/atarashii-tab/releases).

## Attribution & Credits

- Posts are fetched from [r/Animewallpaper](https://reddit.com/r/Animewallpaper) through Old Reddit’s JSON listings
- Wallpaper images are directly fetched from [i.redd.it](https://i.redd.it/)
- Wallpaper artwork is attributed to original artists & creators
- Promotional image background: [「GG~ありがと〜！」](https://www.pixiv.net/en/artworks/84017469) by [HOJI](https://www.pixiv.net/en/users/19133926) on [pixiv](https://www.pixiv.net/)


