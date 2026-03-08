import express from 'express';
import {
  getEmployees,
  getEmployeeById,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  getEmployeesByDepartment,
  getEmployeeStats,
} from '../controllers/employeeController.js';

import { authMiddleware } from '../middleware/auth.js';
const router = express.Router();
router.use(authMiddleware);
/**
 * @route   GET /api/employees
 * @desc    Get all employees with pagination and filters
 * @query   page, limit, search, department, status
 */
router.get('/', getEmployees);

/**
 * @route   GET /api/employees/stats
 * @desc    Get employee statistics
 */
router.get('/stats', getEmployeeStats);

/**
 * @route   GET /api/employees/department/:department
 * @desc    Get employees by department
 */
router.get('/department/:department', getEmployeesByDepartment);

/**
 * @route   POST /api/employees
 * @desc    Create new employee
 */
router.post('/', createEmployee);

/**
 * @route   GET /api/employees/:id
 * @desc    Get single employee by ID
 */
router.get('/:id', getEmployeeById);

/**
 * @route   PUT /api/employees/:id
 * @desc    Update employee
 */
router.put('/:id', updateEmployee);

/**
 * @route   DELETE /api/employees/:id
 * @desc    Delete employee
 */
router.delete('/:id', deleteEmployee);

export default router;
