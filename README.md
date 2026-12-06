# Evidence: DBV-54 polish pass

Screenshots for the polish pull request, taken on the PR branch. Screenshots
only, no code. The data comes from SQLite sample files and no LLM was called.
The file system path of the sample files is replaced by `/data/sqlite` in the
captures.

| Item | Files |
| --- | --- |
| 1. Shared EmptyState | `1-empty-*` (overview, data grid with and without filters, SQL results and history, chat side panel) |
| 2. Account and appearance route | `2-account-*`, `2-ai-settings-desktop-*` |
| 3. Tablet activity bar tooltips | `3-tablet-tooltip-*` (820 px wide) |
| 4. Command palette on a phone | `4-phone-palette-tables-*` |
| 6. SQL syntax colours | `6-sql-syntax-*` |

Each file exists in light and dark. Items 5 (dead parameter) and 8 (conversation
tab closes on delete) have no visible change; tests cover them.
