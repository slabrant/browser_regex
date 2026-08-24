# Regex Find

A spartan Chrome extension: find on page, with regular expressions.

Chrome's built-in Ctrl+F only does literal substrings. This does the same job with
a JavaScript regex, and nothing else.

## Install

Not on the Web Store. Load it unpacked:

1. Open `chrome://extensions`
2. Turn on **Developer mode**
3. **Load unpacked** → pick this directory

## Use

Click the toolbar button, or press **Ctrl+Shift+F** (**Cmd+Shift+F** on macOS).

| Key | Action |
| --- | --- |
| Type | search as you type |
| `Enter` | next match |
| `Shift+Enter` | previous match |
| `Esc` | close |

Flags `i` (ignore case), `m` (`^`/`$` match line breaks) and `s` (`.` matches
newlines) are toggles; `g` is always on. The pattern and flags are remembered
between openings. The match counter reads `current/total`.

An invalid pattern shows the engine's own error message instead of a count.

## How it works

Matching runs against the page's visible text flattened into a single string, so a
pattern can match across inline markup — `He<b>ll</b>o` is found by `Hello`. A
newline is inserted between block elements, so matches do not silently run across
paragraph boundaries. Text inside `<script>`, `<style>`, `<textarea>`, `<select>`
and hidden elements is skipped.

Highlighting uses the [CSS Custom Highlight API][highlight], which paints ranges
without touching the DOM. Nothing is injected into the page's markup, so the
extension cannot break page layout or confuse a site's own scripts — and there is
no cleanup to get wrong. Highlights disappear when the popup closes.

[highlight]: https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API

## Limits

- Main frame only; text inside iframes is not searched.
- Stops after 2000 matches, shown as `2000+`.
- Matches the page as it was when you typed; it does not follow later DOM updates.
- Requires Chrome 105+ (CSS Custom Highlight API, `Element.checkVisibility`).
- Chrome does not allow extensions to run on `chrome://` pages or the Web Store;
  the popup says so rather than failing silently.

## Files

    manifest.json   permissions, popup, keyboard shortcut
    popup.html      the find bar (markup + styles)
    popup.js        input handling, talks to the page over a long-lived port
    content.js      text collection, matching, highlighting, scrolling
    test/           headless Chromium tests for the matching engine

## Test

Needs [Playwright](https://playwright.dev). Set `CHROME_PATH` to override the browser.

    npm install playwright
    node test/run.js

26 assertions covering matching, flags, cross-element matches, block boundaries,
skipped elements, invalid patterns, zero-width patterns, navigation wrap-around,
and highlight cleanup.
