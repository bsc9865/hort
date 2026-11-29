# Saving from iPhone and iPad (Shortcut)

iOS does not let web apps receive shared links, so Hort uses a Shortcut instead: it appears in
the Share menu of Safari and other apps and saves the link to your Hort with one tap. It only
talks to your own server, with an API token you can revoke at any time.

## 1. Create a token

In Hort, open **Settings → API tokens**, create a token named e.g. "iPhone" with the scope
**write** and copy it (it starts with `hort_`). It is shown only once.

## 2. Build the Shortcut

Open the **Shortcuts** app, tap **+** and add these actions:

1. Tap the **ⓘ** (details) at the bottom, turn on **Show in Share Sheet** and, under "Share
   Sheet Types", keep only **URLs** and **Safari web pages**.
2. **Get URLs from Input** (input: _Shortcut Input_).
3. **Get Contents of URL**
   - URL: `https://your-hort.example.org/api/bookmarks`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer hort_…` (your token), `Content-Type` = `application/json`
   - Request Body: **JSON** with the fields
     - `url` (Text) = _URLs_ (the result of step 2)
     - `source` (Text) = `share`
     - optional `tags` (Array) with a text item such as `inbox`
4. **Show Notification**: "Saved to Hort".

Name it "Save to Hort". In Safari, tap **Share → Save to Hort**.

### Optional: ask for tags

Add **Ask for Input** (Text, prompt "Tags") before step 3, then **Split Text** by _Commas_ and use
the result as `tags` – Hort creates missing tags and reuses existing ones.

## What happens

`POST /api/bookmarks` saves the link like the browser extension does: title, description and
preview are fetched by the server in the background and your rules run. Saving a link twice
creates a second bookmark; **Library → Duplicates** finds and merges them.

## Troubleshooting

- **401**: the token is wrong, revoked or the header lacks `Bearer `.
- **403**: the token has the scope `read`; create one with `write`.
- **Could not connect**: the iPhone must reach the server – on the go that means HTTPS on a
  public address or a VPN (e.g. WireGuard/Tailscale) to your home network.
