import { guard, renderTopbar } from './guard.js';
import { listCustomers, createCustomer, updateCustomer, deleteCustomer } from './api.js';
import { esc } from './util.js';
import { initChatter, openChatter } from './chatter.js';

const user = guard(['admin', 'sales']);
if (user) {
  renderTopbar(user);
  initChatter(user);

  const form   = document.getElementById('customerForm');
  const tbody  = document.getElementById('tbody');
  const errEl  = document.getElementById('err');
  const search = document.getElementById('customerSearch');
  const title  = document.getElementById('formTitle');
  let cache = [];

  function render() {
    const q = search.value.trim().toLowerCase();
    const rows = cache.filter(r =>
      `${r.name} ${r.email || ''} ${r.phone || ''} ${r.address || ''}`.toLowerCase().includes(q));

    document.getElementById('customerTotal').textContent =
      `${cache.length} customer${cache.length === 1 ? '' : 's'}`;

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty">${cache.length
        ? 'No customers match your search.'
        : '👋 No customers yet. Add your first one using the form.'}</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(r => `
      <tr>
        <td>
          <div class="flex items-center gap-3">
            <div class="avatar">${esc(String(r.name || '?').slice(0, 2))}</div>
            <div class="min-w-0">
              <div class="font-semibold">${esc(r.name)}</div>
              <div class="muted">${esc(r.email || 'No email')} · #${r.id}</div>
            </div>
          </div>
        </td>
        <td class="text-ink-soft">${esc(r.phone || '—')}</td>
        <td class="wrap text-ink-soft">${esc(r.address || '—')}</td>
        <td class="whitespace-nowrap text-right">
          <button data-chat="${r.id}" class="link-edit">History</button>
          <button data-edit="${r.id}" class="link-edit">Edit</button>
          <button data-del="${r.id}" class="link-danger">Delete</button>
        </td>
      </tr>`).join('');
  }

  async function refresh() {
    try {
      cache = await listCustomers();
      render();
    } catch (err) { errEl.textContent = err.message; }
  }

  function clearForm() {
    form.reset();
    document.getElementById('id').value = '';
    title.textContent = 'Add a new customer';
  }

  search.addEventListener('input', render);

  tbody.addEventListener('click', async (e) => {
    const chatBtn = e.target.closest('[data-chat]');
    if (chatBtn) {
      const r = cache.find(x => String(x.id) === chatBtn.dataset.chat);
      openChatter({ entityType: 'customer', entityId: Number(chatBtn.dataset.chat), title: `Customer: ${r ? r.name : '#' + chatBtn.dataset.chat}` });
      return;
    }
    const editBtn = e.target.closest('[data-edit]');
    const delBtn  = e.target.closest('[data-del]');

    if (editBtn) {
      const r = cache.find(x => String(x.id) === editBtn.dataset.edit);
      if (!r) return;
      document.getElementById('id').value      = r.id;
      document.getElementById('name').value    = r.name || '';
      document.getElementById('email').value   = r.email || '';
      document.getElementById('phone').value   = r.phone || '';
      document.getElementById('address').value = r.address || '';
      title.textContent = `Editing ${r.name}`;
      document.getElementById('name').focus();
    } else if (delBtn) {
      if (!confirm('Delete this customer?')) return;
      try { await deleteCustomer(delBtn.dataset.del); await refresh(); }
      catch (err) { errEl.textContent = err.message; }
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    const id = document.getElementById('id').value;
    const data = {
      name:    document.getElementById('name').value.trim(),
      email:   document.getElementById('email').value.trim(),
      phone:   document.getElementById('phone').value.trim(),
      address: document.getElementById('address').value.trim()
    };
    try {
      if (id) await updateCustomer(id, data);
      else    await createCustomer(data);
      clearForm();
      await refresh();
    } catch (err) { errEl.textContent = err.message; }
  });

  document.getElementById('resetBtn').addEventListener('click', clearForm);

  refresh();
}
