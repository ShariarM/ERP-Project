export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

export function money(n) {
  return Number(n || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

// ---------------------------------------------------------------------------
// Reports: CSV download + printing. Shared by Accounting, Inventory and Attendance,
// so the escaping and print logic live in ONE place.
// ---------------------------------------------------------------------------

// Today's date as YYYY-MM-DD in Dhaka time (used in file names and printed headers)
export function reportStamp() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
}

const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[-+]?\d+(\.\d+)?$/;

// One CSV cell. Quotes anything with a comma, quote or line break (and doubles inner quotes).
// SECURITY: text starting with = + - @ would run as a formula when opened in Excel/Sheets
// (e.g. a product named =HYPERLINK(...)), so it gets a leading ' and is shown as plain text.
function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// rows = array of objects (keys become the column headings)  OR  array of arrays (first row = headings)
export function toCsv(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  let table = rows;
  if (!Array.isArray(rows[0])) {
    const headings = [];
    rows.forEach((r) => Object.keys(r).forEach((k) => { if (!headings.includes(k)) headings.push(k); }));
    table = [headings, ...rows.map((r) => headings.map((h) => r[h]))];
  }
  return table.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

// Downloads the rows as a .csv file. Returns false (and downloads nothing) when there are no rows.
export function exportToCsv(filename, rows) {
  const csv = toCsv(rows);
  if (!csv) return false;

  // The BOM makes Excel read the file as UTF-8 (so ৳ and Bangla text display correctly)
  const blob = new Blob(['\uFEFF', csv, '\r\n'], { type: 'text/csv;charset=utf-8;' });
  const name = String(filename || 'report').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/(\.csv)?$/i, '.csv');

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

// Prints the current page as a report. The sidebar, buttons and forms are hidden by the
// @media print rules in main.css (anything with class "no-print"). In the print dialog,
// choose "Save as PDF" to get a PDF.
export function printCurrentReport({ title = document.title, details = '' } = {}) {
  let header = document.getElementById('printHeader');
  if (!header) {
    header = document.createElement('div');
    header.id = 'printHeader';
    header.className = 'print-only print-header';
    (document.querySelector('.app-inner') || document.body).prepend(header);
  }
  const generated = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka'
  }).format(new Date());
  header.innerHTML = `<h1>${esc(title)}</h1><p>${details ? esc(details) + ' · ' : ''}Generated ${esc(generated)} (Asia/Dhaka)</p>`;

  // "Save as PDF" uses the page title as the file name
  const previousTitle = document.title;
  document.title = `${title} - ${reportStamp()}`;
  const restore = () => { document.title = previousTitle; window.removeEventListener('afterprint', restore); };
  window.addEventListener('afterprint', restore);
  window.print();
}

// "just now", "5 min ago", "3 h ago", "2 d ago", then a normal date. MySQL timestamps arrive as ISO strings.
export function timeAgo(value) {
  if (!value) return '';
  const then = new Date(value);
  if (Number.isNaN(then.getTime())) return '';
  const sec = Math.max(0, Math.round((Date.now() - then.getTime()) / 1000));
  if (sec < 45) return 'just now';
  if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
  if (sec < 86400) return `${Math.round(sec / 3600)} h ago`;
  if (sec < 7 * 86400) return `${Math.round(sec / 86400)} d ago`;
  return then.toLocaleDateString();
}
