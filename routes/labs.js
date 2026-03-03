import express from 'express';
import labController from '../controllers/labController.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// Apply auth middleware to all routes
router.use(authMiddleware);

// Lab test routes - Order matters! More specific routes first
router.post('/', labController.createLab);
router.get('/patient/:patientId/stats', labController.getLabStats);
router.get('/patient/:patientId/category/:category', labController.getLabsByCategory);
router.get('/patient/:patientId', labController.getLabsByPatient);
router.get('/:id', labController.getLabById);
router.put('/:id', labController.updateLab);
router.delete('/:id', labController.deleteLab);
export default router;
