# Reading on an e-reader (OPDS)

Hort offers an [OPDS](https://opds.io) 1.2 catalog: e-reader apps browse your articles with a
reader view and download them as e-books (EPUB), without a detour through the browser.

Apps that work with it include **KOReader** (also on Kobo and PocketBook devices), **Thorium
Reader**, **Moon+ Reader**, **FBReader** and **Panels**. The built-in shops of Kobo, Tolino and
Apple Books cannot open OPDS catalogs.

## Setup

1. In Hort: **Settings → Security & API → API tokens**, open **Read on an e-reader (OPDS)** and
   click **Create a token for the e-reader**. Copy the token – it is shown only once.
2. In the e-reader app, add an OPDS catalog with
   - **Address:** `https://<your-hort>/opds`
   - **User name:** anything (e.g. your e-mail)
   - **Password:** the token

The token only needs read access. It is listed under API tokens with the date it was last used;
revoke it there when you no longer use the device.

## What the catalog shows

- **Newest articles** – every bookmark with a reader view, newest first.
- **Unread** – the same, only those you have not read yet.
- **Collections** – your collections and smart lists. A collection also offers itself as one
  book (all its articles with a reader view, sub-collections included, at most 300).
- **Search** – the same search syntax as in Hort ([search](search.md)).

Only bookmarks with an archived reader view appear; the trash, notes and uploaded files do not.
Pages show 50 articles each. Downloading a book does not change its read state.

## Security

- Sign-in is HTTP Basic with an API token as password. The account password never works here,
  so a device that loses its settings cannot sign in to your account or get past two-factor
  sign-in.
- Basic sign-in is only accepted on `/opds` (and `/dav` for [Floccus](floccus.md)); the REST API
  ignores it.
- After 20 wrong tokens from one address within 15 minutes, further wrong attempts are refused
  until the quarter hour is over.
- Serve Hort over HTTPS: Basic sign-in sends the token with every request.
