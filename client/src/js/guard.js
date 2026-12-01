import { signOut } from 'firebase/auth';
import { auth } from './firebase.js';
import { homeFor, menuFor, ROLES } from './roles.js';
import { authReady, me, heartbeat, logoutServer, listNotifications, markNotificationRead } from './api.js';
import { getSession, saveSession, clearSession } from './session.js';

// Call at the top of every protected page:  const user = guard(['admin']);  if (user) { ... }
// Instant check from the remembered login, then a background check with the server.
export function guard(requiredRoles) {
  const user = getSession();
  if (!user) { window.location.href = '/'; return null; }

  if (requiredRoles && !requiredRoles.includes(user.role)) {
    window.location.href = homeFor(user.role);
    return null;
  }
  verifyWithServer(user);
  return user;
}

async function verifyWithServer(cached) {
  const firebaseUser = await authReady;
  if (!firebaseUser) { clearSession(); window.location.href = '/'; return; }
  try {
    const fresh = await me();
    if (fresh.role !== cached.role) {           // role changed in the database
      saveSession(fresh);
      window.location.href = homeFor(fresh.role);
    }
  } catch (err) {
    if (err.code === 'NO_PROFILE') {            // Firebase account without a role row
      clearSession();
      await signOut(auth).catch(() => {});
      window.location.href = '/';
    }
    // other errors (server restarting, offline): stay on the page
  }
}

// ------------------------------------------------------------------
// Icons (inline SVG, stroke style) used by the sidebar
// ------------------------------------------------------------------
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICONS = {
  Dashboard:  svg('<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>'),
  Customers:  svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>'),
  Accounting: svg('<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/>'),
  Marketing:  svg('<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>'),
  Inventory:  svg('<path d="M21 8 12 3 3 8v8l9 5 9-5V8z"/><path d="m3 8 9 5 9-5M12 13v8"/>'),
  Attendance: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  Leave:      svg('<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4"/>'),
  bell:       svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
  logout:     svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
  menu:       svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  close:      svg('<path d="M18 6 6 18M6 6l12 12"/>')
};

const escapeText = (value) => String(value ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LOGO = `
  <div class="flex items-center gap-2.5">
    <div class="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-600 text-white shadow-lift">
      <svg viewBox="0 0 24 24" class="h-5 w-5" fill="currentColor"><path d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 2.3L18.7 8 12 11.7 5.3 8 12 4.3Z"/></svg>
    </div>
    <div class="leading-tight">
      <div class="text-[15px] font-extrabold text-ink">Nexus ERP</div>
      <div class="text-[11px] font-medium text-ink-muted">Business, simplified</div>
    </div>
  </div>`;

export function renderTopbar(user) {
  // We keep the ID 'topbar' so the HTML pages don't change.
  const sidebar = document.getElementById('topbar');
  if (!sidebar) return;

  const here = window.location.pathname.replace(/\/$/, '');
  const links = menuFor(user.role).map((m) => {
    const active = here === m.href.replace(/\/$/, '');
    return `<a href="${m.href}" class="side-link ${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>
      ${ICONS[m.label] || ''}<span>${m.label}</span></a>`;
  }).join('');

  const name = escapeText(user.username);
  const roleLabel = escapeText(ROLES[user.role]?.label || user.role);
  const initials = escapeText(String(user.username || '?').slice(0, 2));

  sidebar.innerHTML = `
    <!-- Mobile top bar -->
    <div class="fixed inset-x-0 top-0 z-40 flex h-16 items-center justify-between border-b border-slate-200/70 bg-white/85 px-4 backdrop-blur lg:hidden">
      ${LOGO}
      <button id="sideOpen" type="button" class="btn-ghost !p-2" aria-label="Open menu">${ICONS.menu}</button>
    </div>
    <div id="sideScrim" class="fixed inset-0 z-40 hidden bg-ink/40 backdrop-blur-sm lg:hidden"></div>

    <aside id="sidebar" class="fixed inset-y-0 left-0 z-50 flex w-72 -translate-x-full flex-col border-r border-slate-200/70 bg-white transition-transform duration-300 lg:translate-x-0">
      <div class="flex items-center justify-between px-6 pb-4 pt-6">
        ${LOGO}
        <button id="sideClose" type="button" class="btn-ghost !p-2 lg:hidden" aria-label="Close menu">${ICONS.close}</button>
      </div>

      <div class="relative px-4">
        <button id="notificationToggle" type="button"
          class="group flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-semibold text-ink-soft transition hover:border-brand-200 hover:bg-brand-50/60 hover:text-brand-700">
          <span class="grid h-8 w-8 place-items-center rounded-lg bg-white text-brand-600 shadow-sm [&>svg]:h-4 [&>svg]:w-4">${ICONS.bell}</span>
          <span class="flex-1 text-left">Notifications</span>
          <span id="notificationCount" class="hidden min-w-[22px] rounded-full bg-rose-500 px-1.5 py-0.5 text-center text-[11px] font-bold text-white shadow-[0_4px_10px_-2px_rgba(244,63,94,.6)]">0</span>
        </button>

        <div id="notificationPanel"
          class="hidden mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl lg:absolute lg:left-full lg:top-0 lg:z-50 lg:ml-3 lg:mt-0 lg:w-96">
          <div class="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <div class="text-sm font-bold text-ink">Notifications</div>
              <div class="text-[11px] text-ink-muted">Stay on top of what's happening</div>
            </div>
            <button id="notificationRefresh" type="button" class="btn-ghost btn-sm text-brand-600">Refresh</button>
          </div>
          <div id="notificationList" class="max-h-[60vh] overflow-y-auto p-2">
            <p class="p-4 text-sm text-ink-muted">Loading notifications…</p>
          </div>
        </div>
      </div>

      <nav class="mt-5 flex-1 overflow-y-auto px-4">
        <div class="mb-2 px-3 text-[11px] font-bold uppercase tracking-[.14em] text-ink-muted">Workspace</div>
        ${links}
      </nav>

      <div class="m-4 rounded-2xl border border-slate-200/70 bg-gradient-to-br from-slate-50 to-brand-50/50 p-3">
        <div class="flex items-center gap-3">
          <div class="avatar">${initials}</div>
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-bold capitalize text-ink">${name}</div>
            <div class="text-xs text-ink-muted">${roleLabel}</div>
          </div>
          <button id="logoutBtn" type="button" title="Log out" aria-label="Log out"
            class="grid h-9 w-9 place-items-center rounded-lg text-ink-muted transition hover:bg-rose-50 hover:text-rose-600 [&>svg]:h-[18px] [&>svg]:w-[18px]">${ICONS.logout}</button>
        </div>
      </div>
    </aside>
  `;

  // Mobile open/close
  const aside = document.getElementById('sidebar');
  const scrim = document.getElementById('sideScrim');
  const setOpen = (open) => {
    aside.classList.toggle('-translate-x-full', !open);
    scrim.classList.toggle('hidden', !open);
  };
  document.getElementById('sideOpen').addEventListener('click', () => setOpen(true));
  document.getElementById('sideClose').addEventListener('click', () => setOpen(false));
  scrim.addEventListener('click', () => setOpen(false));

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    try { await logoutServer(); } catch { /* still log out locally */ }
    clearSession();
    await signOut(auth).catch(() => {});
    window.location.href = '/';
  });

  startHeartbeat();
  initNotificationCenter();
}

// Friendly greeting for page headers
export function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Dhaka' }).format(new Date()));
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

// ------------------------------------------------------------------
// Shared notification center. Uses the authenticated notification API.
// ------------------------------------------------------------------
let notificationRefreshTimer = null;

function timeAgo(value) {
  if (!value) return '';
  const d = new Date(value);
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleString();
}

function initNotificationCenter() {
  const toggle = document.getElementById('notificationToggle');
  const panel = document.getElementById('notificationPanel');
  const list = document.getElementById('notificationList');
  const count = document.getElementById('notificationCount');
  const refresh = document.getElementById('notificationRefresh');

  if (!toggle || !panel || !list || !count || !refresh) return;

  async function loadNotifications() {
    try {
      const notifications = await listNotifications();
      const items = Array.isArray(notifications) ? notifications : [];
      const unread = items.filter(item => Number(item.is_read) === 0).length;

      count.textContent = unread > 99 ? '99+' : String(unread);
      count.classList.toggle('hidden', unread === 0);

      if (items.length === 0) {
        list.innerHTML = `
          <div class="px-4 py-10 text-center">
            <div class="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-500 [&>svg]:h-5 [&>svg]:w-5">${ICONS.bell}</div>
            <p class="text-sm font-semibold text-ink">You're all caught up!</p>
            <p class="mt-1 text-xs text-ink-muted">New activity will show up here.</p>
          </div>`;
        return;
      }

      list.innerHTML = items.map(item => {
        const isUnread = Number(item.is_read) === 0;
        return `
          <article class="mb-1 flex gap-3 rounded-xl p-3 transition ${isUnread ? 'bg-brand-50/70' : 'hover:bg-slate-50'}">
            <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full ${isUnread ? 'bg-brand-500' : 'bg-slate-200'}"></span>
            <div class="min-w-0 flex-1">
              <h3 class="text-sm font-semibold text-ink">${escapeText(item.title)}</h3>
              <p class="mt-0.5 text-[13px] leading-snug text-ink-soft">${escapeText(item.message)}</p>
              <div class="mt-2 flex items-center justify-between gap-2">
                <time class="text-[11px] text-ink-muted" title="${escapeText(item.created_at ? new Date(item.created_at).toLocaleString() : '')}">${escapeText(timeAgo(item.created_at))}</time>
                ${isUnread
                  ? `<button type="button" data-notification-id="${Number(item.id)}" class="text-[11px] font-bold text-brand-600 hover:underline">Mark as read</button>`
                  : '<span class="text-[11px] text-ink-muted">Read</span>'}
              </div>
            </div>
          </article>`;
      }).join('');
    } catch (error) {
      list.innerHTML = `<p class="p-4 text-sm text-rose-600">${escapeText(error.message || 'Could not load notifications.')}</p>`;
    }
  }

  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) loadNotifications();
  });
  panel.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => panel.classList.add('hidden'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') panel.classList.add('hidden'); });

  refresh.addEventListener('click', loadNotifications);

  list.addEventListener('click', async event => {
    const button = event.target.closest('[data-notification-id]');
    if (!button) return;

    button.disabled = true;
    try {
      await markNotificationRead(button.dataset.notificationId);
      await loadNotifications();
    } catch (error) {
      button.disabled = false;
      alert(error.message || 'Could not mark notification as read.');
    }
  });

  loadNotifications();
  if (notificationRefreshTimer) clearInterval(notificationRefreshTimer);
  notificationRefreshTimer = setInterval(loadNotifications, 30000);
}

// "I'm still here" signal: lets the admin dashboard show who is online
let beat = null;
function startHeartbeat() {
  if (beat) return;
  const ping = () => heartbeat().catch(() => { /* offline or server restarting: try again next time */ });
  ping();
  beat = setInterval(ping, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') ping(); // e.g. laptop woke up
  });
}
