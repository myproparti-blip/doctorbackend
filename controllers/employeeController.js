import Employee from '../models/Employee.js';
import logger from '../utils/logger.js';
import mongoose from 'mongoose';
import { withDatabaseRetry } from '../utils/retryHandler.js';
import { withMongooseTimeout } from '../utils/queryTimeout.js';
import { asyncHandler } from '../middleware/errorHandler.js';

/**
 * Get all employees with pagination, filtering, and search
 */
export const getEmployees = asyncHandler(async (req, res) => {
  const { page = 1, limit = 10, search = '', department = '', status = '' } = req.query;

  // Build filter object - always filter by createdBy unless admin
  const filter = {};
  
  // Only admins can see all employees; others see only their own
  if (req.user.role !== 'admin') {
    filter.createdBy = req.user.userId;
  }

  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } },
      { department: { $regex: search, $options: 'i' } },
    ];
  }

  if (department) {
    filter.department = department;
  }

  if (status) {
    filter.status = status;
  }

  // Calculate pagination
  const skip = (parseInt(page) - 1) * parseInt(limit);

  // Execute query with pagination using retry and timeout
  const employees = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.find(filter)
        .sort({ joinDate: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      10000,
      'getEmployees.find'
    ),
    'getEmployees.find'
  );

  // Convert ObjectIds to strings and serialize dates for frontend
  const serializedEmployees = employees.map(emp => ({
    ...emp,
    _id: emp._id.toString ? emp._id.toString() : String(emp._id),
    joinDate: emp.joinDate ? new Date(emp.joinDate).toISOString().split('T')[0] : null,
    relievedDate: emp.relievedDate ? new Date(emp.relievedDate).toISOString().split('T')[0] : null,
  }));

  // Get total count for pagination using retry and timeout
  const total = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.countDocuments(filter),
      5000,
      'getEmployees.count'
    ),
    'getEmployees.count'
  );

  res.status(200).json({
    success: true,
    data: serializedEmployees,
    pagination: {
      current: parseInt(page),
      pageSize: parseInt(limit),
      total,
      totalPages: Math.ceil(total / parseInt(limit)),
    },
  });
});

/**
 * Get single employee by ID
 */
export const getEmployeeById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const employee = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.findById(id).lean(),
      5000,
      'getEmployeeById'
    ),
    'getEmployeeById'
  );

  if (!employee) {
    return res.status(404).json({
      success: false,
      message: 'Employee not found',
    });
  }

  // Check authorization - user can only view their own employees unless admin
  if (req.user.role !== 'admin' && employee.createdBy.toString() !== req.user.userId) {
    return res.status(403).json({
      success: false,
      message: 'Access denied - you can only view your own employees',
    });
  }

  // Convert ObjectId to string and serialize date properly
  const serializedEmployee = {
    ...employee,
    _id: employee._id?.toString ? employee._id.toString() : String(employee._id),
    joinDate: employee.joinDate ? new Date(employee.joinDate).toISOString().split('T')[0] : null,
    relievedDate: employee.relievedDate ? new Date(employee.relievedDate).toISOString().split('T')[0] : null,
  };

  res.status(200).json({
    success: true,
    data: serializedEmployee,
  });
});

/**
 * Create new employee
 */
export const createEmployee = asyncHandler(async (req, res) => {
  const { name, email, phone, department, position, joinDate, relievedDate, status } = req.body;

  // Validate required fields
  if (!name || !email || !phone || !department || !position || !joinDate) {
    return res.status(400).json({
      success: false,
      message: 'All fields are required',
    });
  }

  // Check if employee already exists for this user using retry and timeout
  const existingEmployee = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.findOne({ 
        email: email.toLowerCase(),
        createdBy: req.user.userId 
      }),
      5000,
      'createEmployee.checkDuplicate'
    ),
    'createEmployee.checkDuplicate'
  );
  if (existingEmployee) {
    return res.status(409).json({
      success: false,
      message: 'Employee with this email already exists in your records',
    });
  }

  // Create new employee using retry and timeout
  const employee = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.create({
        name,
        email: email.toLowerCase(),
        phone,
        department,
        position,
        joinDate: new Date(joinDate),
        relievedDate: relievedDate ? new Date(relievedDate) : null,
        status: status || 'active',
        createdBy: req.user.userId,
      }),
      5000,
      'createEmployee.create'
    ),
    'createEmployee.create'
  );

  logger.info('Employee created', {
    employeeId: employee._id,
    name: employee.name,
    email: employee.email,
  });

  // Serialize the response with formatted dates
  const serializedEmployee = {
    ...employee.toObject(),
    _id: employee._id.toString(),
    joinDate: employee.joinDate ? new Date(employee.joinDate).toISOString().split('T')[0] : null,
    relievedDate: employee.relievedDate ? new Date(employee.relievedDate).toISOString().split('T')[0] : null,
  };

  res.status(201).json({
    success: true,
    message: 'Employee created successfully',
    data: serializedEmployee,
  });
});

/**
 * Update employee
 */
export const updateEmployee = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { name, email, phone, department, position, joinDate, relievedDate, status } = req.body;

  // Check if employee exists using retry and timeout
  const employee = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.findById(id),
      5000,
      'updateEmployee.findById'
    ),
    'updateEmployee.findById'
  );
  if (!employee) {
    return res.status(404).json({
      success: false,
      message: 'Employee not found',
    });
  }

  // Check authorization - user can only update their own employees unless admin
  if (req.user.role !== 'admin' && employee.createdBy.toString() !== req.user.userId) {
    return res.status(403).json({
      success: false,
      message: 'Access denied - you can only update your own employees',
    });
  }

  // Check if new email is already taken by another employee
  if (email && email.toLowerCase() !== employee.email) {
    const existingEmployee = await withDatabaseRetry(
      () => withMongooseTimeout(
        Employee.findOne({ email: email.toLowerCase() }).lean(),
        5000,
        'updateEmployee.checkEmail'
      ),
      'updateEmployee.checkEmail'
    );
    if (existingEmployee) {
      return res.status(409).json({
        success: false,
        message: 'Email already in use by another employee',
      });
    }
  }

  // Update fields
  if (name) employee.name = name;
  if (email) employee.email = email.toLowerCase();
  if (phone) employee.phone = phone;
  if (department) employee.department = department;
  if (position) employee.position = position;
  if (joinDate) employee.joinDate = new Date(joinDate);
  if (relievedDate) {
    employee.relievedDate = new Date(relievedDate);
  } else if (relievedDate === null || relievedDate === '') {
    employee.relievedDate = null;
  }
  if (status) employee.status = status;

  // Save updated employee using retry and timeout
  const updatedEmployee = await withDatabaseRetry(
    () => withMongooseTimeout(
      Promise.resolve(employee.save()),
      5000,
      'updateEmployee.save'
    ),
    'updateEmployee.save'
  );

  logger.info('Employee updated', {
    employeeId: id,
    name: updatedEmployee.name,
  });

  // Serialize the response with formatted dates
  const serializedEmployee = {
    ...updatedEmployee.toObject(),
    _id: updatedEmployee._id.toString(),
    joinDate: updatedEmployee.joinDate ? new Date(updatedEmployee.joinDate).toISOString().split('T')[0] : null,
    relievedDate: updatedEmployee.relievedDate ? new Date(updatedEmployee.relievedDate).toISOString().split('T')[0] : null,
  };

  res.status(200).json({
    success: true,
    message: 'Employee updated successfully',
    data: serializedEmployee,
  });
});

/**
 * Delete employee
 */
export const deleteEmployee = asyncHandler(async (req, res) => {
  const { id } = req.params;

  // First fetch to check authorization before deleting using retry and timeout
  const employee = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.findById(id).lean(),
      5000,
      'deleteEmployee.findById'
    ),
    'deleteEmployee.findById'
  );
  if (!employee) {
    return res.status(404).json({
      success: false,
      message: 'Employee not found',
    });
  }

  // Check authorization - user can only delete their own employees unless admin
  if (req.user.role !== 'admin' && employee.createdBy.toString() !== req.user.userId) {
    return res.status(403).json({
      success: false,
      message: 'Access denied - you can only delete your own employees',
    });
  }

  // Now delete the employee using retry and timeout
  await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.findByIdAndDelete(id),
      5000,
      'deleteEmployee.delete'
    ),
    'deleteEmployee.delete'
  );

  logger.info('Employee deleted', {
    employeeId: id,
    name: employee.name,
  });

  res.status(200).json({
    success: true,
    message: 'Employee deleted successfully',
    data: employee,
  });
});

/**
 * Get employees by department
 */
export const getEmployeesByDepartment = asyncHandler(async (req, res) => {
  const { department } = req.params;

  const filter = {
    department,
    status: 'active',
  };

  // Only admins can see all department employees; others see only their own
  if (req.user.role !== 'admin') {
    filter.createdBy = req.user.userId;
  }

  const employees = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.find(filter)
        .sort({ name: 1 })
        .lean(),
      10000,
      'getEmployeesByDepartment'
    ),
    'getEmployeesByDepartment'
  );

  res.status(200).json({
    success: true,
    data: employees,
  });
});

/**
 * Get employee statistics
 */
export const getEmployeeStats = asyncHandler(async (req, res) => {
  // Filter by user unless admin
  const matchStage = req.user.role !== 'admin' 
    ? { $match: { createdBy: new mongoose.Types.ObjectId(req.user.userId) } }
    : { $match: {} };

  const stats = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.aggregate([
        matchStage,
        {
          $group: {
            _id: '$department',
            count: { $sum: 1 },
            active: {
              $sum: {
                $cond: [{ $eq: ['$status', 'active'] }, 1, 0],
              },
            },
            inactive: {
              $sum: {
                $cond: [{ $eq: ['$status', 'inactive'] }, 1, 0],
              },
            },
          },
        },
        { $sort: { count: -1 } },
      ]),
      15000,
      'getEmployeeStats.aggregate'
    ),
    'getEmployeeStats.aggregate'
  );

  const countFilter = req.user.role !== 'admin' 
    ? { createdBy: req.user.userId }
    : {};

  const totalEmployees = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.countDocuments(countFilter),
      5000,
      'getEmployeeStats.countTotal'
    ),
    'getEmployeeStats.countTotal'
  );

  const activeEmployees = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.countDocuments({ ...countFilter, status: 'active' }),
      5000,
      'getEmployeeStats.countActive'
    ),
    'getEmployeeStats.countActive'
  );

  const inactiveEmployees = await withDatabaseRetry(
    () => withMongooseTimeout(
      Employee.countDocuments({ ...countFilter, status: 'inactive' }),
      5000,
      'getEmployeeStats.countInactive'
    ),
    'getEmployeeStats.countInactive'
  );

  res.status(200).json({
    success: true,
    data: {
      total: totalEmployees,
      active: activeEmployees,
      inactive: inactiveEmployees,
      byDepartment: stats,
    },
  });
});
