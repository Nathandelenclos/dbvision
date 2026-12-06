# Console design system

Use the shared tokens in [index.css](../../src/client/index.css) in both themes.

| Need | Tokens |
| --- | --- |
| Frame, work area, overlay content | `background`, `card`, `popover` |
| Text, secondary text | `foreground`, `muted-foreground` |
| Primary action, links, focus | `primary`, `primary-foreground`, `link`, `ring` |
| Separators, interactive control boundaries | `border`, `input` |
| Hover, current or selected | `accent`, `selection` |
| Status and chart accents | `info`, `success`, `warning`, `destructive`, `chart-1` |

Use the system sans stack for the interface and system monospace for data and SQL.
Use `text-ui-xs` (11 px), `text-ui-sm` (12 px), `text-ui` (13 px),
`text-reading` (14 px), `text-view-title` (17 px) or `text-page-title` (20 px).
Default controls are 28 px high with a minimum 24 px pointer target.
Use spacing steps of 2, 4, 6, 8, 12, 16, 24, 32 or 48 px.
Use the overlay shadow for menus, sheets and dialogs. Give focus an outline
that clears adjacent controls. In dense rows, draw it inside the target.

Text needs a 4.5:1 contrast ratio at the default sizes. Input outlines and focus
need 3:1. Check both themes and pair status colors with text or a recognizable
icon. Use short transitions and respect reduced motion.

The shared components live in [components/ui](../../src/client/components/ui).
They use the corresponding [Radix shadcn registry](https://ui.shadcn.com/docs/components).
Use `ConfirmDialog` for destructive confirmations and name the affected item.
The dialog focuses Cancel on open and restores focus on dismissal. Show action
results through Sonner and keep field errors inline with `role="alert"`.

For a search or filter composition, give the input a label, group it with the
results it changes, and use a named clear action if resetting is useful. Show
the current choice with text and a selection state. Use existing button and
input variants for the empty, disabled, focus and error states.

The system theme is the default. `useTheme` reads and writes the
`dbvision.theme` preference. The bootstrap in `index.html` applies that same
preference before CSS loads. Keep their resolution rules in sync. The bootstrap
is an inline script: if a Content-Security-Policy ever restricts `script-src`,
allow it with a hash or a nonce.
Use `formatDateTime` for timestamps shown to users. It renders browser-local
time as `YYYY-MM-DD HH:mm:ss`. Keep the original value in the `time` element.
