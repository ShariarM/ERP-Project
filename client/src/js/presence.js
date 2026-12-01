// Pure helpers for the "Team Activity" table (no DOM, easy to test).

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function lastSeenText(u) {
  if (u.online) return 'Active now';
  if (u.seconds_ago == null) return 'Never logged in';
  const s = u.seconds_ago;
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function onlineSummary(users) {
  const online = users.filter((u) => u.online).length;
  return `${online} online · ${users.length} total`;
}

export function presenceRows(users) {
  if (!users.length) return '<tr><td colspan="4" class="empty">No team members yet.</td></tr>';
  return users.map((u) => `
    <tr>
      <td>
        <div class="flex items-center gap-3">
          <div class="avatar !h-8 !w-8 !text-[11px]">${esc(String(u.username || '?').slice(0, 2))}</div>
          <span class="font-semibold">${esc(u.username)}</span>
        </div>
      </td>
      <td class="capitalize text-ink-soft">${esc(u.role)}</td>
      <td>
        <span class="${u.online ? 'b-emerald' : 'b-slate'} badge-dot">${u.online ? 'Online' : 'Offline'}</span>
      </td>
      <td class="text-ink-soft">${esc(lastSeenText(u))}</td>
    </tr>`).join('');
}
