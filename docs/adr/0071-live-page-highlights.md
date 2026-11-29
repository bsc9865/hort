# 0071 – Highlights on live web pages

- Status: accepted
- Date: 2026-11-29

## Context

Roadmap phase 4: annotations directly on live web pages (extension overlay). Highlights existed
in the reader view (ADR 0040); they are anchored by their text and its context, not by the page.

## Decision

- **Only on request:** the popup's "Highlight on this page" injects a script into the current tab
  (`scripting` + `activeTab` – no new permission warning, nothing runs on other pages).
- The script marks saved highlights of the page and shows a small "Highlight in Hort" button for
  a selection (inside a shadow root, so page styles do not leak in). It sends the text with 32
  characters of context to the extension's background worker, which holds the token: the page is
  saved first if needed, then the highlight is stored (`position` 0 – the reader view anchors by
  text and context, so it shows up there too).
- Messages from the page are validated (zod); the page never sees the token.
- No notes or colors on the live page for now; those stay in the reader view and the highlights
  list.

## Consequences

- The E2E build grants the fixture site to test the script; releases do not.
