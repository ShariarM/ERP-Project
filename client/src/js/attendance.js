import { guard, renderTopbar } from './guard.js';
import { request } from './api.js';
import { exportToCsv, printCurrentReport, reportStamp } from './util.js';

const user = guard(['admin', 'sales', 'accounting', 'marketing']);
if (user) main(user);

function main(user) {
  renderTopbar(user);

  const $ = (id) => document.getElementById(id);
  const isAdmin = user.role === 'admin';
  const api = (path, options) => request(`/attendance${path}`, options);
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  if (isAdmin) $('teamPanel').hidden = false;

  let myLogs = [];     // rows shown in "My attendance history" (used by Export CSV)
  let teamRows = [];   // rows shown in "Team overview" (admin only)

  function notice(message, type = 'success') {
    const el = $('notice');
    el.textContent = message;
    el.className = `notice show ${type}`;
    window.setTimeout(() => el.classList.remove('show'), 4500);
  }

  const formatTime = (value) => (value ? String(value).slice(0, 8) : '—');

  function hours(minutes) {
    const value = Number(minutes || 0);
    return `${Math.floor(value / 60)}h ${value % 60}m`;
  }

  function statusPill(value) {
    const classes = { 'Late': 'late', 'Half Day': 'half', 'Partial Day': 'partial', 'In Progress': 'progress' };
    return `<span class="pill ${classes[value] || ''}">${escapeHTML(value || '—')}</span>`;
  }

  async function loadMyAttendance() {
    const [logs, summary] = await Promise.all([api('/my-logs'), api('/summary')]);

    $('days').textContent = Number(summary.total_days || 0);
    $('hours').textContent = Number(summary.total_working_hours || 0).toFixed(2);
    $('late').textContent = Number(summary.late_days || 0);
    $('full').textContent = Number(summary.full_days || 0);

    myLogs = logs;
    $('myRows').innerHTML = logs.length ? logs.map((row) => `
      <tr>
        <td>${escapeHTML(row.date)}</td>
        <td>${formatTime(row.clock_in)}</td>
        <td>${formatTime(row.clock_out)}</td>
        <td>${hours(row.worked_minutes)}</td>
        <td>${statusPill(row.day_status)} ${row.arrival_status === 'Late' ? statusPill('Late') : ''}</td>
      </tr>
    `).join('') : '<tr><td colspan="5" class="empty">No attendance records yet.</td></tr>';
  }

  async function loadTeamAttendance() {
    if (!isAdmin) return;
    const rows = await api('/team-summary');
    teamRows = rows;
    $('teamRows').innerHTML = rows.length ? rows.map((row) => `
      <tr>
        <td><strong>${escapeHTML(row.employee_name)}</strong></td>
        <td>${Number(row.total_days || 0)}</td>
        <td>${Number(row.late_days || 0)}</td>
        <td>${Number(row.half_days || 0)}</td>
        <td>${Number(row.full_days || 0)}</td>
        <td>${Number(row.total_working_hours || 0).toFixed(2)}h</td>
      </tr>
    `).join('') : '<tr><td colspan="6" class="empty">No employee records found.</td></tr>';
  }

  async function loadDashboard() {
    $('myRows').innerHTML = '<tr><td colspan="5" class="empty">Loading...</td></tr>';
    try {
      await loadMyAttendance();
      await loadTeamAttendance();
    } catch (error) {
      notice(error.message, 'error');
      $('myRows').innerHTML = `<tr><td colspan="5" class="empty">${escapeHTML(error.message)}</td></tr>`;
    }
  }

  async function punch(button, path, fallbackMessage) {
    button.disabled = true;
    try {
      const result = await api(path, { method: 'POST', body: '{}' });
      notice(result.message || fallbackMessage);
      await loadDashboard();
    } catch (error) {
      notice(error.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  $('clockIn').addEventListener('click', () => punch($('clockIn'), '/clock-in', 'Clock-in successful.'));
  $('clockOut').addEventListener('click', () => punch($('clockOut'), '/clock-out', 'Clock-out successful.'));
  $('refresh').addEventListener('click', loadDashboard);

  // ---- Export CSV / Print report ----
  $('exportCsvBtn').addEventListener('click', () => {
    const rows = myLogs.map((row) => ({
      'Date': row.date,
      'Clock in': row.clock_in ? String(row.clock_in).slice(0, 8) : '',
      'Clock out': row.clock_out ? String(row.clock_out).slice(0, 8) : '',
      'Hours worked': Math.round((Number(row.worked_minutes || 0) / 60) * 100) / 100,
      'Time worked': hours(row.worked_minutes),
      'Day status': row.day_status || '',
      'Arrival': row.arrival_status || ''
    }));
    if (!exportToCsv(`attendance-${user.username}-${reportStamp()}.csv`, rows)) {
      notice('There are no attendance records to export yet.', 'error');
    }
  });

  $('exportTeamCsvBtn').addEventListener('click', () => {
    const rows = teamRows.map((row) => ({
      'Employee': row.employee_name,
      'Days': Number(row.total_days || 0),
      'Late days': Number(row.late_days || 0),
      'Half days': Number(row.half_days || 0),
      'Full days': Number(row.full_days || 0),
      'Working hours': Number(row.total_working_hours || 0)
    }));
    if (!exportToCsv(`attendance-team-${reportStamp()}.csv`, rows)) {
      notice('There are no team records to export yet.', 'error');
    }
  });

  $('printReportBtn').addEventListener('click', () => {
    printCurrentReport({ title: 'Attendance Report', details: `Prepared by ${user.username}` });
  });

  function updateClock() {
    $('liveClock').textContent = new Intl.DateTimeFormat('en-BD', {
      timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
    }).format(new Date());
  }
  updateClock();
  window.setInterval(updateClock, 1000);

  loadDashboard();
}
