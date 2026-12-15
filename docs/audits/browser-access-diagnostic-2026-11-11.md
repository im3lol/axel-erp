# Browser access diagnostic

Observed on Windows, desktop app 26.1103.60933.

## Confirmed evidence

- User screenshots show Always allow for http://localhost:3000.
- Read-only inspection of the user's config.toml confirms `[browser_use.origins."http://localhost:3000"]` with `access = "allow"`.
- No system requirements.toml exists at the documented Windows path `%ProgramData%\OpenAI\Codex\requirements.toml`. This does not rule out cloud-managed restrictions.
- Browser Use repeatedly refuses origin access with the saved permission / managed policy message.
- Desktop log at 2026-11-11T14:59:42.373Z reports `No ChatGPT browser route is available for browser session` for this chat.
- Nearby lifecycle records associate the visible preview tab with a different temporary `client-new-thread` owner.
- The app's supported open_in_codex action was used to show the existing preview tab in the calling chat. It returned `status: queued`, rather than opening immediately. Its documented behavior queues tabs when the target chat is hidden.
- AXEL /healthz returns HTTP 200.

## Interpretation and attempted recovery

There is evidence of a chat/preview routing mismatch in addition to the origin-access rejection. It is not established that the routing mismatch causes the permission rejection.

Requested rebinding of the existing preview to this chat using open_in_codex. The queued request should be delivered when this chat becomes visible in the same app window. Browser access must then be rechecked through the normal permission gate.

No permission records, browser profiles, cookies, policies, or application binaries were changed. No alternate browser observation, raw CDP, or protected page content was used. This report contains no credentials and has not been submitted externally.
