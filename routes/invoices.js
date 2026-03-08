import express from 'express';
import { authMiddleware, roleMiddleware } from '../middleware/auth.js';
import {
  createInvoice,
  getAllInvoices,
  getInvoiceById,
  updateInvoice,
  updatePaymentStatus,
  deleteInvoice,
  getRevenueAggregation,
  getOutstandingInvoices,
} from '../controllers/invoiceController.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Create invoice
router.post('/', createInvoice);

// Specific routes (must come before :id routes)
router.get('/outstanding', getOutstandingInvoices);
router.get('/revenue-report', getRevenueAggregation);

// Get all invoices with pagination and filtering
router.get('/', getAllInvoices);

// Dynamic routes (must come last)
router.get('/:id', getInvoiceById);
router.put('/:id', updateInvoice);
router.patch('/:id/payment', updatePaymentStatus);
router.delete('/:id', deleteInvoice);

export default router;
