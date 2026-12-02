import { guard, renderTopbar } from './guard.js';
import { request as apiRequest } from './api.js';
import { exportToCsv, printCurrentReport, reportStamp, timeAgo } from './util.js';

const currentUser = guard(['admin', 'accounting', 'sales']);
if (currentUser) renderTopbar(currentUser);

let products = [];
let lowStock = [];
let movements = [];

const $ = (id) => document.getElementById(id);
const money = (n) => '৳ ' + Number(n || 0).toLocaleString('en-BD', { maximumFractionDigits: 2 });
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[c]));

const role = currentUser ? currentUser.role : '';
const canManage = ['admin', 'accounting'].includes(role);

// Sales staff can look, but only admin/accounting can change stock.
if (!canManage) {
  $('productBtn').hidden = true;
  $('movementBtn').hidden = true;
}

const request = (path, options) => apiRequest(`/inventory${path}`, options);

function showNotice(message, type = 'success') {
  const el = $('notice');
  el.textContent = message;
  el.className = `notice show ${type}`;
  window.setTimeout(() => el.classList.remove('show'), 4500);
}

// Products matching the search box (the rows currently shown, also used by Export CSV)
function filteredProducts() {
  const query = $('searchInput').value.trim().toLowerCase();
  return products.filter(p =>
    `${p.name} ${p.sku} ${p.category || ''}`.toLowerCase().includes(query)
  );
}

// One place that decides the stock status (used by the table AND the CSV)
function stockStatus(p) {
  const qty = Number(p.stock_quantity);
  const reorder = Number(p.reorder_level);
  if (qty <= reorder) return { label: 'Low Stock', css: 'pill low' };
  if (qty <= reorder * 1.5) return { label: 'Running Low', css: 'pill medium' };
  return { label: 'In Stock', css: 'pill' };
}

function renderProducts() {
  const filtered = filteredProducts();

  $('productRows').innerHTML = filtered.length ? filtered.map(p => {
    const qty = Number(p.stock_quantity);
    const reorder = Number(p.reorder_level);
    const s = stockStatus(p);
    const status = `<span class="${s.css}">${s.label}</span>`;

    return `<tr>
      <td><div class="product">${escapeHTML(p.name)}</div><div class="muted">${escapeHTML(p.category || 'Uncategorized')}</div></td>
      <td>${escapeHTML(p.sku)}</td>
      <td><strong>${qty.toLocaleString()} ${escapeHTML(p.unit)}</strong></td>
      <td>${reorder.toLocaleString()} ${escapeHTML(p.unit)}</td>
      <td>${status}${qty <= reorder && p.low_stock_alerted_at ? `<div class="muted">Alert sent ${escapeHTML(timeAgo(p.low_stock_alerted_at))}</div>` : ''}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="5" class="empty">No products found. Add your first product.</td></tr>';
}

function renderAlerts() {
  $('alertCount').textContent = `${lowStock.length} Alerts`;
  $('alertList').innerHTML = lowStock.length ? lowStock.map(p => `
    <div class="alert">
      <strong>${escapeHTML(p.name)}</strong>
      <span>SKU: ${escapeHTML(p.sku)} · Available: ${Number(p.stock_quantity)} ${escapeHTML(p.unit)}</span>
      <span>Reorder level: ${Number(p.reorder_level)} ${escapeHTML(p.unit)}</span>
      <span>${p.low_stock_alerted_at ? `🔔 Alert sent ${escapeHTML(timeAgo(p.low_stock_alerted_at))}` : 'No alert sent yet'}</span>
    </div>
  `).join('') : '<div class="empty">✓ All products are above their reorder levels.</div>';
}

function renderMovements() {
  $('movementRows').innerHTML = movements.length ? movements.slice(0, 15).map(m => `
    <tr>
      <td><strong>${escapeHTML(m.product_name)}</strong><div class="muted">${escapeHTML(m.sku)}</div></td>
      <td><span class="pill ${m.movement_type === 'OUT' ? 'low' : ''}">${escapeHTML(m.movement_type)}</span></td>
      <td>${Number(m.quantity).toLocaleString()}</td>
      <td>${Number(m.stock_after).toLocaleString()}</td>
      <td>${m.created_at ? new Date(m.created_at).toLocaleString() : '—'}</td>
      <td>${escapeHTML(m.created_by_name || 'System')}</td>
    </tr>
  `).join('') : '<tr><td colspan="6" class="empty">No stock movements recorded yet.</td></tr>';
}

function renderSummary() {
  $('totalProducts').textContent = products.length;
  $('lowProducts').textContent = lowStock.length;
  const units = products.reduce((sum, p) => sum + Number(p.stock_quantity || 0), 0);
  const value = products.reduce((sum, p) => sum + Number(p.stock_quantity || 0) * Number(p.cost_price || 0), 0);
  $('totalUnits').textContent = units.toLocaleString();
  $('stockValue').textContent = money(value);
}

async function loadDashboard() {
  $('productRows').innerHTML = '<tr><td colspan="5" class="empty">Loading products...</td></tr>';
  try {
    const [productData, alertData, movementData] = await Promise.all([
      request('/products'),
      request('/low-stock'),
      canManage ? request('/movements') : Promise.resolve([])
    ]);

    products = productData;
    lowStock = alertData;
    movements = movementData;

    renderSummary();
    renderProducts();
    renderAlerts();
    renderMovements();

    $('movementProduct').innerHTML = products.length
      ? products.map(p => `<option value="${p.id}">${escapeHTML(p.name)} (${escapeHTML(p.sku)})</option>`).join('')
      : '<option value="">Add a product first</option>';
  } catch (error) {
    showNotice(error.message, 'error');
    $('productRows').innerHTML = `<tr><td colspan="5" class="empty">${escapeHTML(error.message)}</td></tr>`;
    $('alertList').innerHTML = '<div class="empty">Could not load alerts.</div>';
  }
}

$('searchInput').addEventListener('input', renderProducts);

// ---- Export CSV / Print report ----
$('exportCsvBtn').addEventListener('click', () => {
  const rows = filteredProducts().map(p => ({
    'SKU': p.sku,
    'Product': p.name,
    'Category': p.category || '',
    'Unit': p.unit,
    'Stock': Number(p.stock_quantity),
    'Reorder level': Number(p.reorder_level),
    'Status': stockStatus(p).label,
    'Cost price': Number(p.cost_price || 0),
    'Selling price': Number(p.selling_price || 0),
    'Stock value (cost)': Math.round(Number(p.stock_quantity || 0) * Number(p.cost_price || 0) * 100) / 100
  }));
  if (!exportToCsv(`inventory-report-${reportStamp()}.csv`, rows)) {
    showNotice('There are no products to export yet.', 'error');
  }
});

$('printReportBtn').addEventListener('click', () => {
  printCurrentReport({ title: 'Inventory Report', details: `Prepared by ${currentUser.username}` });
});
$('refreshBtn').addEventListener('click', loadDashboard);
$('productBtn').addEventListener('click', () => $('productDialog').showModal());
$('movementBtn').addEventListener('click', () => {
  if (!products.length) return showNotice('Please add a product first.', 'error');
  $('movementDialog').showModal();
});

document.querySelectorAll('[data-close]').forEach(button => {
  button.addEventListener('click', () => $(button.dataset.close).close());
});

$('productForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = Object.fromEntries(form.entries());

  try {
    await request('/products', { method: 'POST', body: JSON.stringify(payload) });
    event.currentTarget.reset();
    $('productDialog').close();
    showNotice('Product created successfully.');
    await loadDashboard();
  } catch (error) {
    showNotice(error.message, 'error');
  }
});

$('movementForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = Object.fromEntries(form.entries());

  try {
    const result = await request('/movements', { method: 'POST', body: JSON.stringify(payload) });
    event.currentTarget.reset();
    $('movementDialog').close();
    showNotice(result.low_stock_alert
      ? '⚠ Stock movement saved. Stock is at or below the reorder level, so a low-stock alert was sent.'
      : 'Stock movement saved successfully.', result.low_stock_alert ? 'error' : 'success');
    await loadDashboard();
  } catch (error) {
    showNotice(error.message, 'error');
  }
});

if (currentUser) loadDashboard();
