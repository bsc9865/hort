# 0066 – Save by e-mail

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: save by e-mail (IMAP inbox polling or an inbound address). The maintainer
approved `imapflow`.

## Decision

- **One mailbox for the instance**, set by the admin (IMAP server, TLS, user, password – never
  returned –, folder, address). Hort polls it every five minutes (job `mail-inbox`, at most 50
  unseen mails per run), saves their links and flags the mails `\Seen`.
- **Personal plus addresses** instead of trusting the sender: everyone gets
  `local+token@domain` (random token, table `inbox_tokens`, migration 0031) shown under Settings →
  Save by e-mail, replaceable ("New address"). A mail belongs to the person whose token appears
  in To/Cc; mails without a known token are only marked seen. The `From` header is never used –
  it is trivial to forge. The mail server must deliver plus addresses to the mailbox (most do).
- **What is saved:** the web links of the plain-text part, else of the HTML part (each once, up
  to 20), through the same batch path as the API (duplicates skipped, metadata, on-save rules,
  archiving, webhooks), source `email`. With exactly one link the subject (without Fwd:/Re:)
  becomes the title.
- No MIME parser dependency: imapflow returns the body structure and downloads parts already
  decoded (transfer encoding and charset).
- Tests use a fake mailbox; the IMAP client itself is covered by imapflow.

## Consequences

- Attachments are ignored (uploading them would be a later step, ADR 0060).
