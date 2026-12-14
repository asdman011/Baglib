# Feature: Anna's Archive download (KEY-462)

Search results from Anna's Archive already showed in BagLib's online library. The download button now takes the file from Anna's Archive itself, without the user opening the website. Before this change it only worked when the same file was also on LibGen.

## What the user sees

- **Where:** Online library → **Anna's Archive** tab, in Arabic and English.
- **Free server choice:**
  - **No wait (slower download)**, the default;
  - **With wait (faster download)**.

  The choice is remembered on this device.
- **While downloading,** the row shows one status at a time, then a success or error toast:
  - "Opening the book page…";
  - **"Wait 49 s"**, counting down, if the site imposes a timer;
  - "1.2 MB of 3.4 MB · 40 KB/s";
  - "Checking the file…";
  - "Trying another server…".
- **Cancel:** a cancel button sits beside the status.
- **After the download,** the file is saved to the Downloads folder and added to the library like a LibGen download.
- **If Anna's Archive fails** for any reason other than a cancel, BagLib tries LibGen with the same md5, as before.

## How it works (verified on the live site, 2026-11-25)

Observed with a hidden Electron window on `annas-archive.gl` (see "Evidence"):

1. **The site's browser check.**
   - Plain HTTP gets `302 → ?check=1 → 403 "DDoS-Guard"`.
   - A real browser window passes on its own, because the check page's script runs and sets cookies. No CAPTCHA was shown.
2. **The md5 page** `/md5/<md5>` lists, in its downloads panel:
   - **Fast Partner Server #1–#21** at `/fast_download/<md5>/0/<n>`. These are members-only. **BagLib never opens them.**
   - **Slow Partner Server #1–#8** at `/slow_download/<md5>/0/0–7`, labelled "slightly faster but with waitlist".
   - **Slow Partner Server #9–#16** at `/slow_download/<md5>/0/8–15`, labelled "no waitlist, but can be very slow".
   - external links: Z-Library, Tor and torrents. BagLib does not use them.
3. **A slow page** ("Download from partner website") shows **📚 Download now**, a link to a partner host plus a short-filename variant.
   - The two kinds of link look like this:
     - waitlist servers: `…/d4/y/anon/s/<t>/200/…`;
     - no-waitlist servers: `…/d4/z/anon/s/<t>/20/…`.
   - The number is probably a speed cap. This is a **hypothesis**, not verified.
   - In the observed runs, both kinds showed the link at once, with no timer, because no queue was active.
4. **When a queue is active,** the waitlist page shows a countdown and reloads itself when the time is up.
   - **Assumption:** the countdown is marked up as `Please wait <span class="js-partner-countdown">N</span> seconds`, as in Anna's Archive's open-source templates.
   - A live timer was not seen, so the stand-in test reproduces that shape.
   - The parser also accepts the plain text "wait N seconds".

The service is `src/main/services/digital/annas-download.service.ts`. It drives one hidden window in its own session (`persist:annas`) and does what a visitor does:

1. open the md5 page;
2. pick a free server in the chosen order;
3. open its page;
4. if a timer is shown, show it to the user, **wait the full time**, then read the page again;
5. follow "Download now" in the same browser session.

The file is accepted only if its MD5 equals the requested md5 and its header is a real book format. Otherwise the next server is tried, up to 6. A transfer counts as failed only after two minutes with no bytes, because the no-wait servers can be very slow.

## Search fixes found while testing (same task)

- **Result cards.** Each card on the live search page links to its md5 page twice: first the cover, then the title.
  - The old parser split on every md5 link and kept only the first piece. So every live result showed the cover's markup as its title, "Unknown Author" and no size.
  - `AnnasProvider.parseHtml` now reads each card from its first md5 link to the next card's first link. It takes:
    - title, author (`icon-[mdi--user-edit]`) and publisher (`icon-[mdi--company]`) from their links;
    - format, size, year and language from the "English [en] · PDF · 18.6MB · 2020" line, never from the description.
  - Checked against a saved live page; the test fixture follows its shape.
- **The hidden search window.**
  - The old window accepted the first page-load event, which could be the check page, and stopped after 14 s.
  - It now polls the page for up to 35 s until results appear, or until a finished "no results" page.
  - It uses the same `persist:annas` session as the downloader.

## Updating the links (source URL file)

Anna's Archive addresses live in the same updatable source URL file as LibGen's (KEY-260). It is stored in settings as `sources.urls.v1`, with built-in defaults in `src/shared/source-urls.ts`.

- **Where they are used:** search, the md5 page and the download pages all use `sources.annas`, tried in order with fallback to the next.
- **How a page's file link is recognised:** the page reader skips links back to any listed mirror. So when the site moves to a new domain, adding the domain to the file is enough; no code change is needed.
- **How to update:** in the online library, the **Sources** panel imports a file or updates it from a saved https address. The file format is:

  ```json
  {
    "version": 1,
    "updated": "2026-11-25",
    "sources": {
      "libgen": ["https://libgen.li", "https://libgen.bz"],
      "annas": ["https://annas-archive.gl", "https://annas-archive.pk", "https://annas-archive.gd"],
      "downloads": ["https://booksdl.lc"]
    }
  }
  ```

- **Rules for the file:** only bare https origins are accepted, with no paths, ports or logins, and at most 20 per list.
- **Partner download hosts are not listed.** Anna's partner download hosts (e.g. `wbsg8v.xyz`) rotate per request and are read from the page itself, so they are not in the file. LibGen's `downloads` list is separate.

## Deliberately not done

- No use of the members-only fast servers.
- No skipping or shortening of a wait timer. A timer on the page always wins over a link, even one hidden in the page.
- No solving of check pages. When a page asks for something only a person can pass (Turnstile, reCAPTCHA, hCaptcha, or a DDoS-Guard page that doesn't clear), the download stops and tells the user to open the book page in their browser.
- No Anna's Archive API and no member key.

## Evidence

- **Unit tests:** `tests/services/annas-download.test.ts` covers parsing of the real page shapes, server order, the timer winning over a link, the full wait being honoured, checksum refusal with retry, check-page reporting, and cancel.
- **Live run:** `scripts/annas-download-live/` runs in two modes.
  - **Stand-in**, in Arabic and English: a forced 6-second timer, the countdown seen going down, and an MD5-verified file.
  - **Real site** (`BAGLIB_AADL_REAL=1`), in English and Arabic: a public-domain book is searched for and downloaded.
- Results are recorded in `CURRENT_TASK.md`.

## Legal note

See `docs/legal/Legal and Licensing Risks.md` §2. The user chose on 2026-11-25 to keep the shadow-library sources during development. This feature widens that risk and must be part of the pre-release decision.

## Open questions

- The exact countdown markup on the live site while a queue is active (not observed yet).
- Whether partner hosts throttle by session or by IP; this affects whether retrying another server helps.
