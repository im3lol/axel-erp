# AXEL list experience

SellerCtrl was used read-only as an interaction reference: contextual labelled filters, explicit apply/clear, restrained list columns and record details. AXEL uses its own deep petroleum sidebar, teal primary and copper accent. SellerCtrl's blue/yellow palette was removed from `workspace-ui.css`. Its project was not edited or run.

Shared list layout:

1. Optional collapsed entry form and financial/notification notices.
2. Collapsed result analytics; charts are drawn only when opened.
3. Search, contextual quick filters, presets and applied-condition chips immediately above the table.
4. Result count, refresh, column picker, density and CSV actions.
5. Essential columns and a Details action for each record, followed by result range and pagination/page jump.

Search covers the complete scoped dataset, including hidden columns, with debounce, Enter-to-apply and a separate search-clear button. Date/status/type/category filters are chosen per dataset. Advanced AND/OR conditions remain available in a disclosure. Quick controls are disabled for active OR rules to avoid changing logical meaning. Changing a quick control replaces that field's conditions explicitly; untouched advanced conditions are retained. Saved views have their own collapsed section.

Orders, inventory, sheet costs, returns, shipments and ledger show an initial set of important columns. The picker exposes all available columns and prevents hiding the last one. Full read-only record details include hidden fields. Column visibility and density are saved per user, workspace, account and table. They do not change backend filtering or the CSV schema: export includes all permitted columns for all matching rows. Existing editing and page-specific actions remain available.

Repeated account-context text is hidden on list pages; date controls remain on overview and financial period pages. Account/workspace switching and server-side authorization remain unchanged. Menus, forms and record details use native keyboard controls and labelled inputs; record details use a native modal dialog with Escape dismissal.

Validation: fourteen frontend DOM tests pass, including quick filters retaining unrelated conditions, OR handling, Enter search, column/density persistence and account isolation, hidden-field details, paging, export scope and notification-to-order navigation. Web image was rebuilt and deployed independently from API/database services. Direct browser visual inspection remains blocked by the previously saved browser permission; no alternative browser surface was used.
