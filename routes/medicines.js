import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
  createMedicine,
  getAllMedicines,
  getMedicineById,
  updateMedicine,
  updateMedicineQuantity,
  getLowStockMedicines,
  getExpiringMedicines,
  deleteMedicine,
  getMedicineInventoryReport,
} from '../controllers/medicineController.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Create medicine
router.post('/', createMedicine);

// Get all medicines with filtering
router.get('/', getAllMedicines);

// Get low stock medicines
router.get('/report/low-stock', getLowStockMedicines);

// Get expiring medicines
router.get('/report/expiring', getExpiringMedicines);

// Get inventory report
router.get('/report/inventory', getMedicineInventoryReport);

// Get medicine by ID
router.get('/:id', getMedicineById);

// Update medicine
router.put('/:id', updateMedicine);

// Update medicine quantity
router.patch('/:id/quantity', updateMedicineQuantity);

// Delete medicine
router.delete('/:id', deleteMedicine);

export default router;
