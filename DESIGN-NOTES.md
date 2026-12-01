# UI redesign — what changed

All styling now comes from one shared design system in `client/src/css/main.css`
(Tailwind `@layer components`) plus theme colours/fonts in `tailwind.config.js`.

- **Login / Signup**: split-screen welcome with a gradient hero, labelled fields, clear error box.
- **Sidebar** (`guard.js` → `renderTopbar`): icons, active-page highlight, avatar card with logout,
  friendlier notification bell + popover, and a mobile menu (hamburger) under 1024px.
- **Every module page** uses the same page header, stat cards, panels, tables, badges and buttons.
  The inline `<style>` blocks in Inventory and Attendance were removed.
- **Small additions**: greeting on the admin dashboard, live search on Customers,
  read-only outreach list + search on Marketing, empty states everywhere,
  HTML-escaping added to Leave table rows.

No backend, API, route, or element ID changed — all page scripts work as before.
Common classes: `card`, `panel`, `stat`, `btn-primary`, `btn-light`, `btn-dark`, `btn-success`,
`input`/`field`, `tbl`, `b-emerald`/`b-rose`/`b-amber`/`b-indigo`/`b-violet`/`b-slate`.

# Chatter / audit timeline + low-stock & pending-approval alerts

**Chatter** (`activity_logs` table): comments and automatic "Status changed from X to Y" lines on customers,
sales orders and leave requests. Server: `chatter.service.js` / `chatter.controller.js` / `chatter.routes.js`
(`GET|POST /api/chatter/:entityType/:entityId`, types `customer`, `sales` (alias `sales_order`), `leave`).
`workflow.service.js → logTransition()` writes the workflow log and the timeline entry inside the controller's transaction.
Client: `chatter.js` (one shared dialog, `initChatter(user)` + `openChatter({...})`), used by Customers, Leave and Accounting.
`@username` in a comment notifies that user; on a leave request the employee and admins are notified of each other's comments.

**Alerts**: `products.low_stock_alerted(_at)` makes the low-stock alert fire once per breach (reset when stock rises above the
reorder level). `GET /api/notifications/digest` and `POST /api/notifications/digest/run` (admin) preview / send the digest;
`digest.scheduler.js` sends it daily (settings in `.env.example`, read in `config/db.js`). Email is only attempted when SMTP_* is set.
Pending summaries: `GET /api/leave/pending-summary` (admin), `GET /api/sales/pending-summary`.
