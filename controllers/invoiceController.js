import { asyncHandler, AppError } from '../middleware/errorHandler.js';
import Invoice from '../models/Invoice.js';
import Patient from '../models/patients/patient.js';
import Medicine from '../models/Medicine.js';
import Employee from '../models/Employee.js';

/**
 * Generate next invoice number
 */
const generateInvoiceNumber = async () => {
  const count = await Invoice.countDocuments();
  const year = new Date().getFullYear();
  return `INV-${year}-${String(count + 1).padStart(5, '0')}`;
};

/**
 * Create Invoice
 */
export const createInvoice = asyncHandler(async (req, res, next) => {
  const { patientId, treatmentDetails, items, discount, dueDate, paymentMethod, notes, total } =
    req.body;

  // Validate required fields
  if (!patientId) {
    return next(new AppError('Patient ID is required', 400));
  }
  if (!dueDate) {
    return next(new AppError('Due date is required', 400));
  }
  if (!treatmentDetails || !treatmentDetails.description) {
    return next(new AppError('Treatment description is required', 400));
  }
  if (!items || items.length === 0) {
    return next(new AppError('At least one invoice item is required', 400));
  }

  // Validate each item has required fields
  for (const item of items) {
    if (!item.description) {
      return next(new AppError('Path `description` is required', 400));
    }
    if (item.unitPrice === undefined || item.unitPrice === null) {
      return next(new AppError('Path `unitPrice` is required', 400));
    }
  }

  // Validate patient exists
  const patient = await Patient.findById(patientId).lean();
  if (!patient) {
    return next(new AppError('Patient not found', 404));
  }

  // Generate invoice number
  const invoiceNumber = await generateInvoiceNumber();

  const invoice = new Invoice({
    invoiceNumber,
    patientId,
    treatmentDetails,
    items,
    discount: discount || 0,
    dueDate,
    paymentMethod,
    notes,
    total: total || 0, // Will be recalculated by pre-save hook
    createdBy: req.user._id,
  });

  await invoice.save();

  // Deduct medicine stock if medicines were used
  if (items) {
    for (const item of items) {
      const medicine = await Medicine.findOne({ medicineName: item.description });
      if (medicine) {
        medicine.quantity -= item.quantity;
        await medicine.save();
      }
    }
  }

  res.status(201).json({
    success: true,
    message: 'Invoice created successfully',
    data: invoice.toObject(),
  });
});

/**
 * Get all invoices with pagination
 */
export const getAllInvoices = asyncHandler(async (req, res, next) => {
  const { page = 1, limit = 10, patientId, paymentStatus } = req.query;

  const query = {};
  if (patientId) query.patientId = patientId;
  if (paymentStatus) query.paymentStatus = paymentStatus;

  const skip = (page - 1) * limit;

  // Fetch invoices with only required fields for table display
  let invoices = await Invoice.find(query)
    .select('_id invoiceNumber patientId total amountPaid paymentStatus dueDate')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit))
    .lean();

  // Then populate patients separately with limited fields
  invoices = await Promise.all(invoices.map(async (invoice) => {
    // Serialize lean object (already a plain object)
    const invoiceObj = {
      ...invoice,
      // Ensure dates are ISO strings
      dueDate: invoice.dueDate ? new Date(invoice.dueDate).toISOString() : null,
      // Convert ObjectId to string
      _id: invoice._id ? invoice._id.toString() : invoice._id,
    };
    
    if (invoiceObj.patientId) {
      const patient = await Patient.findById(invoiceObj.patientId).select('_id name').lean();
      if (patient) {
        invoiceObj.patientId = {
          _id: patient._id.toString(),
          name: patient.name,
        };
      }
    }
    return invoiceObj;
  }));

  const total = await Invoice.countDocuments(query);

  res.status(200).json({
    success: true,
    message: 'Invoices retrieved successfully',
    data: invoices,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      pages: Math.ceil(total / limit),
    },
  });
});

/**
 * Get invoice by ID
 */
export const getInvoiceById = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  // Fetch invoice with proper serialization
  let invoice = await Invoice.findById(id).lean();

  if (!invoice) {
    return next(new AppError('Invoice not found', 404));
  }

  // Serialize lean object with dates properly formatted
  let invoiceObj = {
    ...invoice,
    // Ensure dates are ISO strings
    dueDate: invoice.dueDate ? new Date(invoice.dueDate).toISOString() : null,
    paidDate: invoice.paidDate ? new Date(invoice.paidDate).toISOString() : null,
    createdAt: invoice.createdAt ? new Date(invoice.createdAt).toISOString() : null,
    updatedAt: invoice.updatedAt ? new Date(invoice.updatedAt).toISOString() : null,
    // Convert ObjectId to string
    _id: invoice._id ? invoice._id.toString() : invoice._id,
    createdBy: typeof invoice.createdBy === 'object' ? invoice.createdBy.toString() : invoice.createdBy,
  };

  // Populate patient separately
  if (invoice.patientId) {
    const patient = await Patient.findById(invoice.patientId).select('_id name email phone address condition').lean();
    if (patient) {
      invoiceObj.patientId = {
        _id: patient._id.toString(),
        name: patient.name,
        email: patient.email,
        phone: patient.phone,
        address: patient.address,
        condition: patient.condition,
      };
    }
  }

  res.status(200).json({
    success: true,
    message: 'Invoice retrieved successfully',
    data: invoiceObj,
  });
});

/**
 * Update invoice
 */
export const updateInvoice = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { items, discount, notes } = req.body;

  const invoice = await Invoice.findById(id);
  if (!invoice) {
    return next(new AppError('Invoice not found', 404));
  }

  if (invoice.paymentStatus === 'paid') {
    return next(new AppError('Cannot update paid invoices', 400));
  }

  if (items) invoice.items = items;
  if (discount !== undefined) invoice.discount = discount;
  if (notes) invoice.notes = notes;

  await invoice.save();

  res.status(200).json({
    success: true,
    message: 'Invoice updated successfully',
    data: invoice.toObject(),
  });
});

/**
 * Update payment status
 */
export const updatePaymentStatus = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { paymentStatus, amountPaid, paymentMethod } = req.body;

  const invoice = await Invoice.findById(id);
  if (!invoice) {
    return next(new AppError('Invoice not found', 404));
  }

  // Validate payment status
  if (!['pending', 'partial', 'paid', 'overdue', 'cancelled'].includes(paymentStatus)) {
    return next(new AppError('Invalid payment status', 400));
  }

  invoice.paymentStatus = paymentStatus;
  if (amountPaid !== undefined) invoice.amountPaid = amountPaid;
  if (paymentMethod) invoice.paymentMethod = paymentMethod;

  if (paymentStatus === 'paid') {
    invoice.amountPaid = invoice.total;
    invoice.paidDate = new Date();
  }

  await invoice.save();

  res.status(200).json({
    success: true,
    message: 'Payment status updated successfully',
    data: invoice.toObject(),
  });
});

/**
 * Delete invoice (soft delete)
 */
export const deleteInvoice = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const invoice = await Invoice.findByIdAndDelete(id);
  if (!invoice) {
    return next(new AppError('Invoice not found', 404));
  }

  res.status(200).json({
    success: true,
    message: 'Invoice deleted successfully',
  });
});

/**
 * Get revenue aggregation for dashboard
 */
export const getRevenueAggregation = asyncHandler(async (req, res, next) => {
  const { period = 'month' } = req.query; // 'day', 'week', 'month', 'year'

  let dateFormat = '%Y-%m';
  if (period === 'day') dateFormat = '%Y-%m-%d';
  if (period === 'week') dateFormat = '%Y-W%V';
  if (period === 'year') dateFormat = '%Y';

  const revenue = await Invoice.aggregate([
    {
      $match: {
        paymentStatus: { $in: ['paid', 'partial'] },
      },
    },
    {
      $group: {
        _id: {
          $dateToString: { format: dateFormat, date: '$createdAt' },
        },
        totalRevenue: { $sum: '$total' },
        amountPaid: { $sum: '$amountPaid' },
        invoiceCount: { $sum: 1 },
        averageInvoiceValue: { $avg: '$total' },
      },
    },
    {
      $sort: { _id: 1 },
    },
  ]);

  // Overall stats
  const overallStats = await Invoice.aggregate([
    {
      $facet: {
        totalRevenue: [
          {
            $match: {
              paymentStatus: { $in: ['paid', 'partial'] },
            },
          },
          {
            $group: {
              _id: null,
              total: { $sum: '$total' },
              amountPaid: { $sum: '$amountPaid' },
            },
          },
        ],
        invoiceCount: [
          {
            $group: {
              _id: '$paymentStatus',
              count: { $sum: 1 },
            },
          },
        ],
        outstandingBalance: [
          {
            $match: {
              paymentStatus: { $in: ['pending', 'partial', 'overdue'] },
            },
          },
          {
            $group: {
              _id: null,
              total: {
                $sum: {
                  $subtract: ['$total', '$amountPaid'],
                },
              },
            },
          },
        ],
      },
    },
  ]);

  res.status(200).json({
    success: true,
    message: 'Revenue aggregation retrieved successfully',
    data: {
      period,
      revenue,
      stats: {
        totalRevenue: overallStats[0].totalRevenue[0] || { total: 0, amountPaid: 0 },
        invoicesByStatus: overallStats[0].invoiceCount,
        outstandingBalance: overallStats[0].outstandingBalance[0] || { total: 0 },
      },
    },
  });
});

/**
 * Get outstanding invoices
 */
export const getOutstandingInvoices = asyncHandler(async (req, res, next) => {
  const { page = 1, limit = 10 } = req.query;
  const skip = (page - 1) * limit;

  // Get raw invoices without population
  let invoices = await Invoice.find({
    paymentStatus: { $in: ['pending', 'partial', 'overdue'] },
  })
    .sort({ dueDate: 1 })
    .skip(skip)
    .limit(parseInt(limit))
    .lean();

  // Populate patients separately
  invoices = await Promise.all(invoices.map(async (invoice) => {
    // Ensure _id is converted to string for JSON serialization
    invoice._id = invoice._id ? String(invoice._id) : invoice._id;
    
    if (invoice.patientId) {
      const patient = await Patient.findById(invoice.patientId).select('name email phone').lean();
      invoice.patientId = patient || null;
    }
    return invoice;
  }));

  const total = await Invoice.countDocuments({
    paymentStatus: { $in: ['pending', 'partial', 'overdue'] },
  });

  // Don't filter out invoices with null patients - let frontend handle display
  const plainInvoices = invoices;

  res.status(200).json({
    success: true,
    message: 'Outstanding invoices retrieved successfully',
    data: plainInvoices,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      pages: Math.ceil(total / limit),
    },
  });
});
