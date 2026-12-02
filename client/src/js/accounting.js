import { guard, renderTopbar } from './guard.js';
import { listSales, createSale, salesSummary, listCustomers, updateSaleStatus } from './api.js';
import { esc, money, exportToCsv, printCurrentReport, reportStamp } from './util.js';
import { initChatter, openChatter } from './chatter.js';

const user = guard(['admin', 'accounting', 'sales']);

if (user) {
  renderTopbar(user);
  initChatter(user);

  const tbody = document.getElementById('tbody');
  const errEl = document.getElementById('err');
  const form = document.getElementById('saleForm');
  const custSelect = document.getElementById('customer_id');
  let currentSales = [];   // the rows shown in the table (used by Export CSV)

  // Helper to generate the correct action button based on state & role
  function getActionButton(sale) {
    const { id, status } = sale;
    const role = user.role;

    if (status === 'draft' && (role === 'admin' || role === 'sales')) {
      return `<button data-id="${id}" data-next="confirmed" class="btn-primary btn-sm">Confirm order</button>`;
    }
    if (status === 'confirmed' && (role === 'admin' || role === 'accounting')) {
      return `<button data-id="${id}" data-next="invoiced" class="btn btn-sm bg-violet-600 text-white hover:bg-violet-700">Generate invoice</button>`;
    }
    if (status === 'invoiced' && (role === 'admin' || role === 'accounting')) {
      return `<button data-id="${id}" data-next="paid" class="btn-success btn-sm">Mark paid</button>`;
    }
    return status === 'paid'
      ? '<span class="text-xs font-semibold text-emerald-600">✓ Complete</span>'
      : '<span class="text-xs text-ink-muted">—</span>'; // No action available
  }

  // Helper for status badge colors
  function getStatusBadge(status) {
    const colors = {
      draft: 'b-slate',
      confirmed: 'b-indigo',
      invoiced: 'b-violet',
      paid: 'b-emerald'
    };
    return `<span class="${colors[status] || 'b-slate'} badge-dot">${esc(status)}</span>`;
  }

  async function refresh() {
    try {
      const [sales, summary] = await Promise.all([listSales(), salesSummary()]);
      currentSales = sales;
      document.getElementById('total').textContent = money(summary.total_amount);
      document.getElementById('count').textContent = summary.total_count;
      document.getElementById('avg').textContent   = money(summary.avg_amount);

      tbody.innerHTML = sales.length ? sales.map(s => `
        <tr>
          <td class="text-ink-muted">#${s.id}</td>
          <td class="whitespace-nowrap text-ink-soft">${esc(s.sale_date || '—')}</td>
          <td class="font-semibold">${esc(s.customer_name || '—')}</td>
          <td class="wrap text-ink-soft">${esc(s.description || '—')}</td>
          <td class="num font-bold">${money(s.amount)}</td>
          <td>${getStatusBadge(s.status)}</td>
          <td class="no-print">${getActionButton(s)}</td>
          <td class="no-print"><button data-chat="${s.id}" class="link-edit">💬 Open</button></td>
        </tr>`).join('')
        : '<tr><td colspan="8" class="empty">💸 No sales yet. Record your first sale above.</td></tr>';
    } catch (err) { errEl.textContent = err.message; }
  }

  // Handle action button clicks
  tbody.addEventListener('click', async (e) => {
    const chatBtn = e.target.closest('[data-chat]');
    if (chatBtn) {
      openChatter({ entityType: 'sales', entityId: Number(chatBtn.dataset.chat), title: `Sale #${chatBtn.dataset.chat}` });
      return;
    }
    const btn = e.target.closest('button');
    if (!btn || !btn.dataset.id) return;
    
    btn.disabled = true;
    btn.textContent = 'Wait...';

    try {
      await updateSaleStatus(btn.dataset.id, btn.dataset.next);
      await refresh();
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
      await refresh(); // Reset button state
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    const data = {
      customer_id: custSelect.value || null,
      amount: parseFloat(document.getElementById('amount').value),
      description: document.getElementById('description').value.trim()
    };
    try {
      await createSale(data);
      form.reset();
      await refresh();
    } catch (err) { errEl.textContent = err.message; }
  });

  async function loadCustomers() {
    try {
      const rows = await listCustomers();
      custSelect.innerHTML = '<option value="">— No customer —</option>' +
        rows.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    } catch { /* the form still works without the list */ }
  }

  // ---- Export CSV / Print report ----
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    errEl.textContent = '';
    const exported = exportToCsv(`sales-report-${reportStamp()}.csv`, currentSales.map((s) => ({
      'ID': s.id,
      'Date': s.sale_date || '',
      'Customer': s.customer_name || '',
      'Description': s.description || '',
      'Amount': Number(s.amount),
      'Status': s.status
    })));
    if (!exported) errEl.textContent = 'There are no sales to export yet.';
  });

  document.getElementById('printReportBtn').addEventListener('click', () => {
    printCurrentReport({ title: 'Sales & Accounting Report', details: `Prepared by ${user.username}` });
  });

  loadCustomers();
  refresh();
}
