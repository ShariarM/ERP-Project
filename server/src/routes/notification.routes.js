import { Router } from 'express';
import { verifyToken, requireRole } from '../middleware/auth.middleware.js';
import { getMyNotifications, readMyNotification, getDigest, runDigest } from '../controllers/notification.controller.js';

const router = Router();
router.use(verifyToken);
router.get('/', getMyNotifications);
router.get('/digest', requireRole('admin'), getDigest);          // preview of the digest
router.post('/digest/run', requireRole('admin'), runDigest);     // send it now
router.patch('/:id/read', readMyNotification);
export default router;
