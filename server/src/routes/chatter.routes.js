import { Router } from 'express';
import { verifyToken } from '../middleware/auth.middleware.js';
import * as chatter from '../controllers/chatter.controller.js';

const router = Router();
router.use(verifyToken);

// entityType: customer | sales (or sales_order) | leave. Who may open each one is decided in chatter.service.js.
router.get('/:entityType/:entityId', chatter.timeline);
router.post('/:entityType/:entityId', chatter.comment);

export default router;
