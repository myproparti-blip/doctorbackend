import mongoose from 'mongoose';
import { asyncHandler, AppError } from '../middleware/errorHandler.js';
import Leave from '../models/Leave.js';
import Employee from '../models/Employee.js';

/**
 * Generate next leave number
 */
const generateLeaveNumber = async () => {
  const year = new Date().getFullYear();
  
  // Get the last leave number for this year
  const lastLeave = await Leave.findOne({
    leaveNumber: new RegExp(`^LV-${year}-`)
  }).sort({ leaveNumber: -1 }).lean();
  
  let nextNumber = 1;
  if (lastLeave && lastLeave.leaveNumber) {
    const parts = lastLeave.leaveNumber.split('-');
    const lastNumber = parseInt(parts[2], 10);
    nextNumber = lastNumber + 1;
  }
  
  return `LV-${year}-${String(nextNumber).padStart(5, '0')}`;
};

/**
 * Apply for leave
 */
export const applyLeave = asyncHandler(async (req, res, next) => {
  const { employeeId, leaveType, startDate, endDate, reason, attachments, leaveBalance } =
    req.body;

  // Validate employee exists
  const employee = await Employee.findById(employeeId).lean();
  if (!employee) {
    return next(new AppError('Employee not found', 404));
  }

  // Normalize and validate leave type
  const validLeaveTypes = ['Casual', 'Sick', 'Emergency', 'Maternity', 'Unpaid', 'Sabbatical', 'Earned', 'Study', 'Paternity'];
  
  // Extract first word and capitalize it (e.g., "Sick Leave" -> "Sick")
  const firstWord = leaveType.split(' ')[0];
  const normalizedLeaveType = firstWord.charAt(0).toUpperCase() + firstWord.slice(1).toLowerCase();

  if (!validLeaveTypes.includes(normalizedLeaveType)) {
    return next(new AppError(`Invalid leave type. Valid types are: ${validLeaveTypes.join(', ')}`, 400));
  }

  // Retry logic for duplicate leave numbers
  let leave;
  let retries = 3;
  
  while (retries > 0) {
    try {
      const leaveNumber = await generateLeaveNumber();

      leave = new Leave({
        leaveNumber,
        employeeId,
        leaveType: normalizedLeaveType,
        startDate,
        endDate,
        reason,
        attachments: attachments || [],
        leaveBalance: leaveBalance || {
          casual: 10,
          sick: 6,
          earned: 0,
        },
        createdBy: req.user._id,
      });

      await leave.save();
      break; // Success, exit retry loop
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.leaveNumber) {
        // Duplicate key error for leaveNumber
        retries--;
        if (retries === 0) {
          return next(new AppError('Failed to generate unique leave number. Please try again.', 500));
        }
        // Wait a bit before retrying
        await new Promise(resolve => setTimeout(resolve, 100));
      } else {
        throw error; // Re-throw other errors
      }
    }
  }

  // Convert to plain object to avoid Mongoose serialization issues
  const plainLeave = leave.toObject();
  // Ensure _id is a string
  plainLeave._id = String(plainLeave._id);

  res.status(201).json({
    success: true,
    message: 'Leave application submitted successfully',
    data: plainLeave,
  });
});

/**
 * Get all leaves with filtering
 */
export const getAllLeaves = asyncHandler(async (req, res, next) => {
  const { page = 1, limit = 10, employeeId, status, leaveType } = req.query;

  const query = {};
  if (employeeId) query.employeeId = employeeId;
  if (status) query.status = status;
  if (leaveType) query.leaveType = leaveType;

  const skip = (page - 1) * limit;

  let leaves = await Leave.find(query)
    .select('_id leaveNumber employeeId leaveType startDate endDate numberOfDays status')
    .sort({ startDate: -1 })
    .skip(skip)
    .limit(parseInt(limit))
    .lean();

  // Populate references separately with limited fields
  leaves = await Promise.all(leaves.map(async (leave) => {
    // Serialize lean object (already a plain object)
    const leaveObj = {
      ...leave,
      // Ensure dates are ISO strings
      startDate: leave.startDate ? new Date(leave.startDate).toISOString() : null,
      endDate: leave.endDate ? new Date(leave.endDate).toISOString() : null,
      // Convert ObjectId to string
      _id: leave._id ? leave._id.toString() : leave._id,
    };
    
    if (leaveObj.employeeId) {
      const employee = await Employee.findById(leaveObj.employeeId).select('_id name').lean();
      if (employee) {
        // Ensure employee _id is a string
        employee._id = String(employee._id);
        leaveObj.employeeId = employee;
      } else {
        leaveObj.employeeId = null;
      }
    }
    return leaveObj;
  }));

  const total = await Leave.countDocuments(query);

  // Filter out leaves with missing employees
  const plainLeaves = leaves.filter(leave => leave.employeeId !== null);

  res.status(200).json({
    success: true,
    message: 'Leaves retrieved successfully',
    data: plainLeaves,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      pages: Math.ceil(total / limit),
    },
  });
});

/**
 * Get leave by ID
 */
export const getLeaveById = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  let leave = await Leave.findById(id).lean();

  if (!leave) {
    return next(new AppError('Leave not found', 404));
  }

  // Ensure all date fields are properly formatted (lean object is already plain)
  if (leave.startDate) {
    leave.startDate = leave.startDate instanceof Date ? leave.startDate.toISOString() : leave.startDate;
  }
  if (leave.endDate) {
    leave.endDate = leave.endDate instanceof Date ? leave.endDate.toISOString() : leave.endDate;
  }
  if (leave.createdAt) {
    leave.createdAt = leave.createdAt instanceof Date ? leave.createdAt.toISOString() : leave.createdAt;
  }
  if (leave.updatedAt) {
    leave.updatedAt = leave.updatedAt instanceof Date ? leave.updatedAt.toISOString() : leave.updatedAt;
  }
  if (leave.approvalDate) {
    leave.approvalDate = leave.approvalDate instanceof Date ? leave.approvalDate.toISOString() : leave.approvalDate;
  }

  // Populate employee reference
  if (leave.employeeId) {
    const employee = await Employee.findById(leave.employeeId).select('_id name email department position phone').lean();
    if (employee) {
      // Ensure _id is a string
      employee._id = String(employee._id);
      leave.employeeId = employee;
    } else {
      leave.employeeId = null;
    }
  }

  res.status(200).json({
    success: true,
    message: 'Leave retrieved successfully',
    data: leave,
  });
});

/**
 * Update leave
 */
export const updateLeave = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { leaveType, startDate, endDate, reason } = req.body;

  const leave = await Leave.findById(id);
  if (!leave) {
    return next(new AppError('Leave not found', 404));
  }

  // Only allow updating pending leaves
  if (leave.status !== 'pending') {
    return next(new AppError('Only pending leaves can be updated', 400));
  }

  // Update fields
  if (leaveType) leave.leaveType = leaveType;
  if (startDate) leave.startDate = startDate;
  if (endDate) leave.endDate = endDate;
  if (reason) leave.reason = reason;

  await leave.save();

  // Convert to plain object to avoid Mongoose serialization issues
  const plainLeave = leave.toObject();
  // Ensure _id is a string
  plainLeave._id = String(plainLeave._id);

  res.status(200).json({
    success: true,
    message: 'Leave updated successfully',
    data: plainLeave,
  });
});

/**
 * Approve leave
 */
export const approveLeave = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const leave = await Leave.findById(id);
  if (!leave) {
    return next(new AppError('Leave not found', 404));
  }

  if (!['pending', 'rejected'].includes(leave.status)) {
    return next(new AppError('Only pending or rejected leaves can be approved', 400));
  }

  leave.status = 'approved';
  leave.approvedBy = req.user._id;
  leave.approvalDate = new Date();

  // Update employee leave balance
  const employee = await Employee.findById(leave.employeeId);
  if (employee && leave.leaveBalance) {
    // Deduct from appropriate balance based on leave type
    switch (leave.leaveType) {
      case 'Casual':
        leave.leaveBalance.casual -= leave.numberOfDays;
        break;
      case 'Sick':
        leave.leaveBalance.sick -= leave.numberOfDays;
        break;
      case 'Earned':
        leave.leaveBalance.earned -= leave.numberOfDays;
        break;
    }
  }

  await leave.save();

  // Convert to plain object to avoid Mongoose serialization issues
  const plainLeave = leave.toObject();
  // Ensure _id is a string
  plainLeave._id = String(plainLeave._id);

  res.status(200).json({
    success: true,
    message: 'Leave approved successfully',
    data: plainLeave,
  });
});

/**
 * Reject leave
 */
export const rejectLeave = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { rejectionReason } = req.body;

  const leave = await Leave.findById(id);
  if (!leave) {
    return next(new AppError('Leave not found', 404));
  }

  if (leave.status !== 'pending') {
    return next(new AppError('Only pending leaves can be rejected', 400));
  }

  leave.status = 'rejected';
  leave.approvedBy = req.user._id;
  leave.approvalDate = new Date();
  leave.rejectionReason = rejectionReason;

  await leave.save();

  // Convert to plain object to avoid Mongoose serialization issues
  const plainLeave = leave.toObject();
  // Ensure _id is a string
  plainLeave._id = String(plainLeave._id);

  res.status(200).json({
    success: true,
    message: 'Leave rejected successfully',
    data: plainLeave,
  });
});

/**
 * Cancel leave
 */
export const cancelLeave = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const leave = await Leave.findById(id);
  if (!leave) {
    return next(new AppError('Leave not found', 404));
  }

  if (!['pending', 'approved'].includes(leave.status)) {
    return next(new AppError('Only pending or approved leaves can be cancelled', 400));
  }

  leave.status = 'cancelled';
  await leave.save();

  // Convert to plain object to avoid Mongoose serialization issues
  const plainLeave = leave.toObject();
  // Ensure _id is a string
  plainLeave._id = String(plainLeave._id);

  res.status(200).json({
    success: true,
    message: 'Leave cancelled successfully',
    data: plainLeave,
  });
});

/**
 * Delete leave
 */
export const deleteLeave = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const leave = await Leave.findByIdAndDelete(id);
  if (!leave) {
    return next(new AppError('Leave not found', 404));
  }

  res.status(200).json({
    success: true,
    message: 'Leave deleted successfully',
  });
});

/**
 * Get employee leave balance
 */
export const getEmployeeLeaveBalance = asyncHandler(async (req, res, next) => {
  const { employeeId } = req.params;

  const employee = await Employee.findById(employeeId).lean();
  if (!employee) {
    return next(new AppError('Employee not found', 404));
  }

  // Get all approved leaves for the current year
  const currentYear = new Date().getFullYear();
  const yearStart = new Date(currentYear, 0, 1);
  const yearEnd = new Date(currentYear, 11, 31);

  const leaveStats = await Leave.aggregate([
    {
      $match: {
        employeeId: mongoose.Types.ObjectId(employeeId),
        status: 'approved',
        startDate: { $gte: yearStart, $lte: yearEnd },
      },
    },
    {
      $group: {
        _id: '$leaveType',
        totalDays: { $sum: '$numberOfDays' },
      },
    },
  ]);

  // Calculate remaining balance
  const balance = {
    casual: 10,
    sick: 6,
    earned: 0,
    total: 16,
  };

  leaveStats.forEach((stat) => {
    const leaveTypeKey = stat._id.toLowerCase();
    if (leaveTypeKey === 'casual') {
      balance.casual -= stat.totalDays;
    } else if (leaveTypeKey === 'sick') {
      balance.sick -= stat.totalDays;
    }
  });

  balance.total = balance.casual + balance.sick + balance.earned;

  res.status(200).json({
    success: true,
    message: 'Employee leave balance retrieved successfully',
    data: {
      employee: {
        _id: employee._id,
        name: employee.name,
        department: employee.department,
      },
      balance,
      year: currentYear,
    },
  });
});

/**
 * Get pending leave applications
 */
export const getPendingLeaves = asyncHandler(async (req, res, next) => {
  const { page = 1, limit = 10 } = req.query;
  const skip = (page - 1) * limit;

  let leaves = await Leave.find({ status: 'pending' })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit))
    .lean();

  // Populate employee references
  leaves = await Promise.all(leaves.map(async (leave) => {
    // Ensure _id is a string
    leave._id = String(leave._id);
    
    if (leave.employeeId) {
      const employee = await Employee.findById(leave.employeeId).select('name email department position').lean();
      leave.employeeId = employee || null;
    }
    return leave;
  }));

  const total = await Leave.countDocuments({ status: 'pending' });

  // Filter out leaves with missing employees
  const plainLeaves = leaves.filter(leave => leave.employeeId !== null);

  res.status(200).json({
    success: true,
    message: 'Pending leave applications retrieved successfully',
    data: plainLeaves,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      pages: Math.ceil(total / limit),
    },
  });
});

/**
 * Get leave summary report
 */
export const getLeaveSummaryReport = asyncHandler(async (req, res, next) => {
  const report = await Leave.aggregate([
    {
      $match: {
        status: { $in: ['approved', 'pending'] },
      },
    },
    {
      $group: {
        _id: {
          employee: '$employeeId',
          leaveType: '$leaveType',
        },
        totalDays: { $sum: '$numberOfDays' },
      },
    },
    {
      $lookup: {
        from: 'employees',
        localField: '_id.employee',
        foreignField: '_id',
        as: 'employeeInfo',
      },
    },
    {
      $unwind: '$employeeInfo',
    },
    {
      $group: {
        _id: '$employeeInfo.department',
        employees: {
          $push: {
            name: '$employeeInfo.name',
            leaveType: '$_id.leaveType',
            totalDays: '$totalDays',
          },
        },
        totalLeaveDays: { $sum: '$totalDays' },
      },
    },
  ]);

  res.status(200).json({
    success: true,
    message: 'Leave summary report retrieved successfully',
    data: report,
  });
});
