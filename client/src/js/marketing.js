import { guard, renderTopbar } from './guard.js';
import { listCustomers } from './api.js';
import { esc } from './util.js';

const user = guard(['admin', 'marketing']);

if (user) {
  renderTopbar(user);

  const rowsEl = document.getElementById('outreachRows');
  const search = document.getElementById('outreachSearch');
  let customers = [];

  function render() {
    const q = search.value.trim().toLowerCase();
    const rows = customers.filter(c =>
      `${c.name} ${c.email || ''} ${c.phone || ''} ${c.address || ''}`.toLowerCase().includes(q));
    rowsEl.innerHTML = rows.length ? rows.map(c => `
      <tr>
        <td><div class="flex items-center gap-3"><div class="avatar !h-8 !w-8 !text-[11px]">${esc(String(c.name || '?').slice(0, 2))}</div><span class="font-semibold">${esc(c.name)}</span></div></td>
        <td class="text-ink-soft">${esc(c.email || '—')}</td>
        <td class="text-ink-soft">${esc(c.phone || '—')}</td>
        <td class="text-ink-soft">${esc(c.address || '—')}</td>
      </tr>`).join('')
      : `<tr><td colspan="4" class="empty">${customers.length ? 'No customers match your search.' : 'No customers yet.'}</td></tr>`;
  }

  search.addEventListener('input', render);

  // Fetch customers to show a real metric and the outreach list
  (async () => {
    try {
      customers = await listCustomers();
      document.getElementById('customerCount').textContent = customers.length;
      render();
    } catch (err) {
      console.error('Failed to load customer metrics', err);
      rowsEl.innerHTML = `<tr><td colspan="4" class="empty">${esc(err.message)}</td></tr>`;
    }
  })();
}
