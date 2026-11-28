# Webhooks

**Settings → Webhooks** (or `POST /api/webhooks`) sends a signed `POST` request to your URL when
bookmarks change. Up to 20 webhooks per account.

| Event              | When                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------- |
| `bookmark.created` | saved in the app, extension, bookmarklet, API or batch save                               |
| `bookmark.updated` | edited, moved, tagged, sent to the catalog or trash, restored, bulk changes, undo, merged |
| `bookmark.deleted` | deleted for good (from the trash, by emptying it, or when the trash retention expires)    |
| `bookmark.changed` | the text of a watched page changed (weekly change detection, ADR 0055)                    |
| `ping`             | "Send test event"                                                                         |

**Not sent** for imports (thousands at once), tag manager operations (rename/merge/delete change
many bookmarks at once) and metadata fetched in the background (title, favicon after saving).

## Request

```http
POST /your/hook HTTP/1.1
Content-Type: application/json
Hort-Event: bookmark.created
Hort-Delivery: 01a2…
Hort-Signature: t=1764243600,v1=5f0c…

{"id":"01a2…","event":"bookmark.created","createdAt":"2026-11-27T12:00:00.000Z",
 "data":{"bookmark":{ …same as GET /api/bookmarks/{id} … }}}
```

For `bookmark.deleted`, `data.bookmark` is `{id, url, title}`. The body is fixed when the event
happens (later retries send the same body and `id` – use it to ignore duplicates).

Any `2xx` answer within 10 seconds counts as delivered. Otherwise Hort retries up to 6 times with
growing pauses (30 s, 1, 2, 4, 8 min). Redirects are not followed. After 15 failed deliveries in a
row the webhook turns itself off; turn it on again in the settings. The last 50 deliveries are
listed with HTTP status, error and duration.

Addresses in private networks (your own n8n or Home Assistant at home) only work when the
administrator sets `ALLOW_PRIVATE_NETWORKS=true` (protection against server-side request forgery).

## Checking the signature

`v1` is the hex HMAC-SHA256 of `"<t>.<raw body>"` with the webhook's secret (`whsec_…`, shown when
the webhook is created or the secret replaced). Reject old timestamps to stop replays.

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function verify(secret, header, rawBody, toleranceSeconds = 300) {
  const { t, v1 } = Object.fromEntries(header.split(',').map((part) => part.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return timingSafeEqual(Buffer.from(expected), Buffer.from(v1 ?? ''));
}
```

```python
import hashlib, hmac, time

def verify(secret: str, header: str, raw_body: bytes, tolerance: int = 300) -> bool:
    parts = dict(part.split("=", 1) for part in header.split(","))
    if abs(time.time() - int(parts["t"])) > tolerance:
        return False
    expected = hmac.new(secret.encode(), parts["t"].encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts.get("v1", ""))
```
