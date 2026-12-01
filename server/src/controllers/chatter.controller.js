import { getTimeline, addComment } from '../services/chatter.service.js';

function sendError(res, error, label) {
  if (error.status) return res.status(error.status).json({ error: error.message });
  console.error(`${label}:`, error);
  res.status(500).json({ error: 'Server error' });
}

export async function timeline(req, res) {
  try {
    res.json(await getTimeline(req.params.entityType, Number(req.params.entityId), req.user, req.query.limit));
  } catch (error) { sendError(res, error, 'chatter timeline'); }
}

export async function comment(req, res) {
  try {
    const entry = await addComment(req.params.entityType, Number(req.params.entityId), req.user, req.body?.message);
    res.status(201).json(entry);
  } catch (error) { sendError(res, error, 'chatter comment'); }
}
