import { guard, renderTopbar } from './guard.js';
import { applyLeave, getLeaves, updateLeaveStatus, getPendingLeaveSummary } from './api.js';
import { esc } from './util.js';
import { initChatter, openChatter } from './chatter.js';

const user = guard(['admin', 'sales', 'accounting', 'marketing']);
if (user) {
  renderTopbar(user);
  initChatter(user);
  const form = document.getElementById('leaveForm');
  const table = document.getElementById('leaveTable');
  const msg = document.getElementById('msg');
  
  // Show admin action column if user is admin
  if (user.role === 'admin') document.getElementById('adminActionHeader').style.display = 'table-cell';

  // Admin only: how many requests are waiting for a decision, and how many are overdue
  const banner = document.getElementById('pendingBanner');
  async function loadPendingBanner() {
    if (user.role !== 'admin') return;
    try {
      const s = await getPendingLeaveSummary();
      if (!s.count) { banner.classList.remove('show'); return; }
      banner.textContent = `⏰ ${s.count} leave request${s.count === 1 ? ' is' : 's are'} waiting for your decision` +
        (s.overdue ? ` — ${s.overdue} waiting more than ${s.overdue_after_hours} hours.` : '.');
      banner.classList.add('show');
    } catch (err) { console.error(err); }
  }

  async function loadLeaves() {
    loadPendingBanner();
    try {
      const leaves = await getLeaves();
      const badge = { approved: 'b-emerald', rejected: 'b-rose', pending: 'b-amber' };
      table.innerHTML = leaves.length ? leaves.map(l => `
        <tr>
          <td>
            <div class="flex items-center gap-3">
              <div class="avatar !h-8 !w-8 !text-[11px]">${esc(String(l.username || user.username || '?').slice(0, 2))}</div>
              <span class="font-semibold">${esc(l.username || user.username)}</span>
            </div>
          </td>
          <td class="text-ink-soft">${esc(l.type)}</td>
          <td class="whitespace-nowrap text-ink-soft">${esc(l.start_date)} → ${esc(l.end_date)}</td>
          <td><span class="${badge[l.status] || 'b-slate'} badge-dot">${esc(l.status)}</span></td>
          <td><button data-chat="${esc(l.id)}" data-chat-name="${esc(l.username || user.username)} · ${esc(l.type)}" class="link-edit">💬 Open</button></td>
          ${user.role === 'admin' ? `
            <td class="whitespace-nowrap text-right">
              ${l.status === 'pending' ? `
                <button data-approve="${esc(l.id)}" class="link-ok">Approve</button>
                <button data-reject="${esc(l.id)}" class="link-danger">Reject</button>` : '<span class="text-xs text-ink-muted">Done</span>'}
            </td>
          ` : ''}
        </tr>
      `).join('') : `<tr><td colspan="6" class="empty">🌴 No leave requests yet.</td></tr>`;
    } catch (err) { console.error(err); }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await applyLeave({
        type: document.getElementById('type').value,
        start_date: document.getElementById('start_date').value,
        end_date: document.getElementById('end_date').value,
        reason: document.getElementById('reason').value
      });
      msg.textContent = "🎉 Request sent! Your admin has been notified.";
      msg.className = "mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700";
      form.reset();
      loadLeaves();
    } catch (err) { msg.textContent = err.message; msg.className = "mt-3 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700"; }
  });

  table.addEventListener('click', async (e) => {
    const chatBtn = e.target.closest('[data-chat]');
    if (chatBtn) {
      openChatter({ entityType: 'leave', entityId: Number(chatBtn.dataset.chat), title: `Leave request: ${chatBtn.dataset.chatName}` });
      return;
    }
    const btn = e.target.closest('[data-approve],[data-reject]');
    if (!btn) return;
    const id = btn.dataset.approve || btn.dataset.reject;
    const status = btn.dataset.approve ? 'approved' : 'rejected';
    try {
      await updateLeaveStatus(id, status);
      loadLeaves();
    } catch (err) { alert(err.message); }
  });

  loadLeaves();
}