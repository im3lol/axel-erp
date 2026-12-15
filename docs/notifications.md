# In-app notification bell and sound

The header bell now opens a compact list of the latest 10 notifications for the selected workspace/account. It shows an unread badge, scope, timestamp, category, All/Unread tabs, per-item read buttons, mark-all-through-the-current-snapshot, and a link to the full filterable notification page. The sidebar badge and full-page unread counter stay synchronized with the bell.

The feed refreshes immediately on mount/open/read actions and every 10 seconds while the application is open. Reconnecting triggers a refresh. A 12-second request timeout prevents a hung request from stopping future polling; failures are visible in the menu with Retry. Browser background throttling may lengthen polling intervals.

## Sound

Sound is enabled by default and unlocked by the first user interaction. The dropdown includes mute/enable and **تجربة الصوت**. The short two-tone cue is generated locally with Web Audio; no audio file, CDN or permission prompt is required. Mute is saved per user on that browser. Explicit preview can play even when alerts are muted; it does not change the saved mute preference.

Existing history is loaded quietly on first entry or scope switch. Only new unread notifications after that baseline trigger the toast/sound, including the first event after an empty feed. Repeated polls and layout remounts do not replay old events. A per-user/scope last-alert marker reduces repeats between tabs. Sound requires an active/unlocked audio context; browser/system muting can still prevent audible output.

## Integrity and lifecycle

The API reads items, unread count, latest ID and newly unread events in one PostgreSQL snapshot. It keeps the existing workspace/account and user-specific read guards. Unread filtering is performed server-side, so older unread items are discoverable even when newer items were already read.

The controller ignores stale responses after scope changes, cleans up timers/listeners on logout and preserves the notification baseline across normal layout rebuilds. It no longer depends on optional desktop Notification permissions, which were not requested by the previous implementation.

Files: `apps/web/src/components/notification-center.js`, `notification-sound.js`, `apps/api/src/modules/notifications/routes.js`.

## Opening related records

Click a bell item (or press Enter/Space), or choose فتح التفاصيل on the notifications page. The server resolves an allowlisted destination within the current workspace/account; opening marks that user's notification as read. The hash link carries notification/workspace/account IDs, allowing reload and switching to the correct account. Notification views start without saved table filters, show a context banner and offer عرض الكل. Changing the account clears notification context.

New order imports record all affected order IDs per Amazon account. A single-order notification shows that exact order (all its lines); a batch shows affected orders only. Returns and reimbursements retain changed row keys. Filtering, chart aggregates, options, pagination and CSV export all use the same server-side notification restriction. Large target lists stay server-side and are omitted from dropdown payloads. Sync and product updates open their relevant pages. Historical summary notifications without record identifiers open the related account page and are labelled general; identifiers cannot be reconstructed reliably from counts alone.

Verification: real app DOM navigation from bell to scoped orders and export, notification/read button separation, isolated PostgreSQL exact order filtering/export and cross-account/workspace rejection.
