import { guard, renderTopbar, greeting } from './guard.js';
import { salesSummary, listCustomers, activeUsers, getDigest, runDigest } from './api.js';
import { money, esc } from './util.js';
import { presenceRows, onlineSummary } from './presence.js';

const user = guard(['admin']);
if (user) {
  renderTopbar(user);
  document.getElementById('greet').textContent = `${greeting()}, ${user.username}`;

  // --- sales + customer numbers ---
  (async () => {
    try {
      const [s, customers] = await Promise.all([salesSummary(), listCustomers()]);
      document.getElementById('totalSales').textContent = money(s.total_amount);
      document.getElementById('salesCount').textContent = s.total_count;
      document.getElementById('avgSale').textContent    = money(s.avg_amount);
      document.getElementById('customerCount').textContent = customers.length;
    } catch (err) {
      document.getElementById('err').textContent = err.message;
    }
  })();

  // --- needs attention: low stock + pending approvals (refreshes every minute) ---
  const setText = (id, value) => { document.getElementById(id).textContent = value; };
  const items = (id, rows, empty) => {
    document.getElementById(id).innerHTML = rows.length
      ? rows.map(r => `<li>${r}</li>`).join('')
      : `<li class="text-emerald-600">${empty}</li>`;
  };

  async function loadDigest() {
    try {
      const d = await getDigest();
      const warn = (id, n) => document.getElementById(id).classList.toggle('warn', n > 0);

      setText('lowStockCount', d.lowStock.length);
      warn('lowStockCount', d.lowStock.length);
      items('lowStockList', d.lowStock.slice(0, 4).map(p =>
        `${esc(p.name)} — ${Number(p.stock_quantity)} left (reorder at ${Number(p.reorder_level)})`), '✓ Nothing below its reorder level');

      setText('pendingLeaveCount', d.leave.count);
      warn('pendingLeaveCount', d.leave.overdue);
      items('pendingLeaveList', [
        ...(d.leave.overdue ? [`<strong>${d.leave.overdue} waiting over ${d.leave.overdue_after_hours} h</strong>`] : []),
        ...d.leave.items.slice(0, 3).map(l => `${esc(l.username)} — ${esc(l.type)}, waiting ${l.waiting_hours} h`)
      ], '✓ No requests waiting');

      setText('pendingOrderCount', d.sales.total);
      items('pendingOrderList', d.sales.total ? [
        `${d.sales.draft} draft to confirm`, `${d.sales.confirmed} confirmed to invoice`
      ] : [], '✓ No orders waiting');

      const sch = d.schedule;
      setText('digestSchedule', sch.enabled
        ? `Daily digest at ${String(sch.hour).padStart(2, '0')}:00 to ${sch.recipient_roles.join(', ')}`
        : 'Daily digest is switched off');
    } catch (err) {
      document.getElementById('digestMsg').textContent = err.message;
    }
  }
  document.getElementById('digestBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const msg = document.getElementById('digestMsg');
    btn.disabled = true;
    msg.textContent = '';
    try {
      const r = await runDigest();
      msg.className = 'mb-3 text-sm font-medium text-emerald-600';
      msg.textContent = `Digest sent to ${r.recipients} user(s)${r.email ? ' (in-app and email)' : ' (in-app)'}.`;
    } catch (err) {
      msg.className = 'form-error mb-3';
      msg.textContent = err.message;
    } finally { btn.disabled = false; }
  });
  loadDigest();
  setInterval(loadDigest, 60000);

  // --- who is online (refreshes every 15 seconds) ---
  async function loadActivity() {
    try {
      const users = await activeUsers();
      document.getElementById('activeTable').innerHTML = presenceRows(users);
      document.getElementById('onlineSummary').textContent = onlineSummary(users);
      document.getElementById('activeErr').textContent = '';
    } catch (err) {
      document.getElementById('activeErr').textContent = err.message;
    }
  }
  loadActivity();
  setInterval(loadActivity, 15000);
}
