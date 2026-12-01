// Reusable Chatter feed: chronological comments + workflow events for one record.
//
// A page only needs:
//   1) <dialog id="chatterDialog" class="modal-dialog chatter-dialog"><div id="chatterRoot"></div></dialog>
//   2) initChatter(user) once, then openChatter({ entityType, entityId, title }) from a button.
import { listChatter, addChatterComment } from './api.js';
import { esc, timeAgo } from './util.js';

const MAX_LENGTH = 1000;
const REFRESH_MS = 20000;

let me = null;
let current = null;   // { entityType, entityId }
let timer = null;
let dialog, root;

const $ = (id) => document.getElementById(id);

export function initChatter(user, dialogId = 'chatterDialog') {
  me = user;
  dialog = document.getElementById(dialogId);
  root = dialog?.querySelector('#chatterRoot');
  if (!dialog || !root) return;

  root.innerHTML = `
    <div class="modal">
      <div class="modal-head">
        <div class="min-w-0">
          <h2 id="chatterTitle">Timeline</h2>
          <p class="section-sub">Comments and status changes, oldest first</p>
        </div>
        <button type="button" class="close" id="chatterClose" aria-label="Close">✕</button>
      </div>
      <div id="chatterTimeline" class="chatter-timeline" aria-live="polite"></div>
      <form id="chatterForm" class="chatter-form">
        <label class="sr-only" for="chatterInput">Add a comment</label>
        <textarea id="chatterInput" rows="2" maxlength="${MAX_LENGTH}"
          placeholder="Write a comment… use @username to notify someone"></textarea>
        <div class="chatter-form-row">
          <span id="chatterErr" class="form-error"></span>
          <button class="btn-primary btn-sm" id="chatterSend" type="submit">Post comment</button>
        </div>
      </form>
    </div>`;

  $('chatterClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', stopRefresh);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // click on backdrop
  $('chatterForm').addEventListener('submit', onSubmit);
  $('chatterInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('chatterForm').requestSubmit(); }
  });
}

export async function openChatter({ entityType, entityId, title }) {
  if (!dialog || !root) return;
  current = { entityType, entityId };
  $('chatterTitle').textContent = title || 'Timeline';
  $('chatterInput').value = '';
  $('chatterErr').textContent = '';
  $('chatterTimeline').innerHTML = '<p class="empty">Loading timeline…</p>';
  if (!dialog.open) dialog.showModal();
  await load(true);
  stopRefresh();
  timer = window.setInterval(() => load(false), REFRESH_MS);
}

function stopRefresh() {
  if (timer) window.clearInterval(timer);
  timer = null;
}

async function load(scrollToEnd) {
  if (!current) return;
  const target = current;
  try {
    const entries = await listChatter(target.entityType, target.entityId);
    if (current !== target) return; // the user opened another record meanwhile
    render(entries, scrollToEnd);
  } catch (err) {
    if (scrollToEnd) $('chatterTimeline').innerHTML = `<p class="empty">${esc(err.message)}</p>`;
  }
}

// Escape first, then highlight @mentions (esc() leaves @ and word characters alone)
function formatMessage(text) {
  return esc(text).replace(/(^|[^A-Za-z0-9._-])@([A-Za-z0-9._-]+)/g, '$1<span class="mention">@$2</span>');
}

function entryHtml(e) {
  const who = e.actor_name || 'System';
  const when = `<time title="${esc(new Date(e.created_at).toLocaleString())}">${esc(timeAgo(e.created_at))}</time>`;
  if (e.entry_type === 'activity') {
    return `<li class="chatter-event"><span class="chatter-dot"></span>
      <div><span>${esc(e.message)}</span>
      <div class="muted">${esc(who)}${e.actor_role ? ` (${esc(e.actor_role)})` : ''} · ${when}</div></div></li>`;
  }
  const mine = me && Number(e.actor_id) === Number(me.id);
  return `<li class="chatter-comment${mine ? ' mine' : ''}">
    <div class="avatar !h-8 !w-8 !text-[11px]">${esc(who.slice(0, 2))}</div>
    <div class="chatter-bubble">
      <div class="chatter-meta"><strong>${esc(who)}</strong>${e.actor_role ? `<span class="b-slate !px-2 !py-0.5">${esc(e.actor_role)}</span>` : ''}${when}</div>
      <p>${formatMessage(e.message)}</p>
    </div></li>`;
}

function render(entries, scrollToEnd) {
  const box = $('chatterTimeline');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.innerHTML = entries.length
    ? `<ul>${entries.map(entryHtml).join('')}</ul>`
    : '<p class="empty">💬 No activity yet. Start the conversation below.</p>';
  if (scrollToEnd || nearBottom) box.scrollTop = box.scrollHeight;
}

async function onSubmit(e) {
  e.preventDefault();
  if (!current) return;
  const input = $('chatterInput');
  const message = input.value.trim();
  if (!message) return;

  const send = $('chatterSend');
  send.disabled = true;
  $('chatterErr').textContent = '';
  try {
    await addChatterComment(current.entityType, current.entityId, message);
    input.value = '';
    await load(true);
  } catch (err) {
    $('chatterErr').textContent = err.message;
  } finally {
    send.disabled = false;
    input.focus();
  }
}
