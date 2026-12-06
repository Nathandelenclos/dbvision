# ADR-0018: Build the client as a Console-style workbench

Date: 2026-12-06

## Status
Accepted (coordinator under the maintainer's V1 mandate, 2026-12-06)

## Context and problem

The DBV-54 audit found that routes have separate navigation, the existing dark
palette is never applied, and confirmation, feedback and date formats vary
across features. Users lose the active connection and its AI data mode when they
move between the schema, SQL editor and chat. The rework must keep existing URLs
and server contracts.

## Decision criteria

1. Keep schema, data and SQL usable during long sessions on wide screens.
2. Show the active connection and what AI can see across connection views.
3. Meet WCAG 2.2 AA in both themes and provide a usable phone layout.
4. Limit the implementation and maintenance cost as several features change in parallel.

## Considered options

| Direction | Wide-screen use | Connection and AI visibility | Accessibility and phones | Delivery and maintenance |
| --- | --- | --- | --- | --- |
| Atelier | An overview and familiar page layouts suit short visits. Switching tools takes more navigation. | A shared header can show the connection and data mode. | The page layouts reflow readily. Both palettes still need AA checks. | Closest to current routes and least work. It leaves separate layouts to coordinate across features. |
| Console | A persistent explorer and tabs keep schema, results and SQL within reach. | The shell gives both facts a shared place across connection views. | Density suits wide windows. A phone needs a separate navigation treatment and both palettes need AA checks. | The shell and tab model take the most work. Shared tokens and controls give parallel slices one contract. |
| Notebook | A single column suits an analysis narrative. It pushes the schema out of sight during long database sessions. | The notebook header can show both facts. The main flow depends heavily on AI configuration. | The single column works on phones. Both palettes still need AA checks. | SQL cells and a shared chat timeline change existing interactions and require new coordination between features. |

## Decision

The maintainer chose Console on 2026-12-06. A shared shell will keep the explorer,
tabs and connection context visible across views. Use shared CSS tokens under
shadcn names and copy the needed Radix-based shadcn components into the repository.
Use system fonts and resolve the system theme or saved override to the `dark`
class on `<html>` before first paint.

The URL will select the active tab. A per-user, per-connection tab list in
`localStorage` will restore open tabs after a reload.

## Consequences

### Positive

Features can share a contrast-checked palette, feedback patterns and keyboard
behavior. Users retain orientation as they move between connection views.

### Negative

The shell and mobile navigation add work. Phones have less room for simultaneous
panes. The client-only `features/workbench/` module has no matching server slice,
a case ADR-0011 did not cover. The repository owns the copied components.

### Follow-up

Land the foundation before the shell, then migrate features in the approved
waves. Check keyboard behavior and both themes as each feature adopts the shell.

## Links

- [DBV-54 audit and approved plan](https://kaneo.delenclosnathan.fr/dashboard/workspace/dgyOhKuSop5onz6mwRUqiGI7ZnslgZra/project/lc03v4rmb4xpwvy6fqwn2dxn/task/hibtjqdinz4qlrbf8xzivyhg)
- [ADR-0011](0011-organize-code-in-vertical-slices-with-clean-architecture.md)
- [Console design system](../development/design-system.md)
