import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
  applyLeave,
  getAllLeaves,
  getLeaveById,
  updateLeave,
  deleteLeave,
  approveLeave,
  rejectLeave,
  cancelLeave,
  getEmployeeLeaveBalance,
  getPendingLeaves,
  getLeaveSummaryReport,
} from '../controllers/leaveController.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Apply for leave
router.post('/', applyLeave);

// Get all leaves with filtering
router.get('/', getAllLeaves);

// Get pending leaves
router.get('/pending', getPendingLeaves);

// Get leave summary report
router.get('/report/summary', getLeaveSummaryReport);

// Get leave by ID
router.get('/:id', getLeaveById);

// Get employee leave balance
router.get('/employee/:employeeId/balance', getEmployeeLeaveBalance);

// Update leave
router.put('/:id', updateLeave);

// Delete leave
router.delete('/:id', deleteLeave);

// Approve leave
router.patch('/:id/approve', approveLeave);

// Reject leave
router.patch('/:id/reject', rejectLeave);

// Cancel leave
router.patch('/:id/cancel', cancelLeave);

export default router;
