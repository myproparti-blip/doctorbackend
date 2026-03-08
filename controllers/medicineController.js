import { asyncHandler, AppError } from '../middleware/errorHandler.js';
import Medicine from '../models/Medicine.js';

/**
 * Convert Mongoose document to plain object with properly serialized dates
 */
const serializeMedicine = (doc) => {
  if (!doc) return null;
  
  // Handle both lean objects and Mongoose documents
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  
  // Ensure _id is a string
  if (obj._id) {
    obj._id = obj._id.toString ? obj._id.toString() : String(obj._id);
  }
  
  // Serialize dates to ISO strings
  if (obj.expiryDate && obj.expiryDate instanceof Date) {
    obj.expiryDate = obj.expiryDate.toISOString();
  }
  if (obj.createdAt && obj.createdAt instanceof Date) {
    obj.createdAt = obj.createdAt.toISOString();
  }
  if (obj.updatedAt && obj.updatedAt instanceof Date) {
    obj.updatedAt = obj.updatedAt.toISOString();
  }
  
  return obj;
};

/**
 * Create medicine
 */
export const createMedicine = asyncHandler(async (req, res, next) => {
  const {
    medicineName,
    genericName,
    category,
    manufacturer,
    batchNumber,
    quantity,
    reorderLevel,
    unitPrice,
    expiryDate,
    storageLocation,
    supplier,
    prescriptionRequired,
    sideEffects,
    contraindications,
    notes,
  } = req.body;

  const existingMedicine = await Medicine.findOne({ medicineName }).lean();
  if (existingMedicine) {
    return next(new AppError('Medicine with this name already exists', 400));
  }

  // Parse and validate expiryDate
  let parsedExpiryDate = expiryDate;
  if (expiryDate) {
    const date = new Date(expiryDate);
    if (isNaN(date.getTime())) {
      return next(new AppError('Invalid expiryDate: Invalid Date', 400));
    }
    parsedExpiryDate = date;
  }

  const medicine = new Medicine({
    medicineName,
    genericName,
    category,
    manufacturer,
    batchNumber,
    quantity,
    reorderLevel,
    unitPrice,
    expiryDate: parsedExpiryDate,
    storageLocation,
    supplier,
    prescriptionRequired: prescriptionRequired || false,
    sideEffects: sideEffects || [],
    contraindications: contraindications || [],
    notes,
    createdBy: req.user._id,
  });

  await medicine.save();

  res.status(201).json({
    success: true,
    message: 'Medicine created successfully',
    data: serializeMedicine(medicine),
  });
});

/**
 * Get all medicines with filtering and pagination
 */
export const getAllMedicines = asyncHandler(async (req, res, next) => {
  const { page = 1, limit = 10, category, status, search } = req.query;

  const query = {};
  if (category) query.category = category;
  if (status) query.status = status;

  if (search) {
    query.$or = [
      { medicineName: { $regex: search, $options: 'i' } },
      { genericName: { $regex: search, $options: 'i' } },
      { manufacturer: { $regex: search, $options: 'i' } },
    ];
  }

  const skip = (page - 1) * limit;

  const medicines = await Medicine.find(query)
    .select('_id medicineName genericName category manufacturer quantity unitPrice expiryDate reorderLevel status')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit))
    .lean();

  const total = await Medicine.countDocuments(query);

  // Serialize lean objects with serialized dates
  const plainMedicines = medicines.map((medicine) => {
    // Ensure _id is a string
    const _id = medicine._id ? medicine._id.toString() : medicine._id;
    
    // Serialize expiryDate to ISO string
    const expiryDate = medicine.expiryDate ? new Date(medicine.expiryDate).toISOString() : null;
    
    return {
      ...medicine,
      _id,
      expiryDate,
    };
  });

  res.status(200).json({
    success: true,
    message: 'Medicines retrieved successfully',
    data: plainMedicines,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      pages: Math.ceil(total / limit),
    },
  });
});

/**
 * Get medicine by ID
 */
export const getMedicineById = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const medicine = await Medicine.findById(id).populate('createdBy', 'name email').lean();

  if (!medicine) {
    return next(new AppError('Medicine not found', 404));
  }

  res.status(200).json({
    success: true,
    message: 'Medicine retrieved successfully',
    data: serializeMedicine(medicine),
  });
});

/**
 * Update medicine
 */
export const updateMedicine = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const updateData = req.body;

  // Prevent changing medicine name to duplicate
  if (updateData.medicineName) {
    const existingMedicine = await Medicine.findOne({
      medicineName: updateData.medicineName,
      _id: { $ne: id },
    }).lean();

    if (existingMedicine) {
      return next(new AppError('Medicine with this name already exists', 400));
    }
  }

  // Parse and validate expiryDate if it's being updated
  if (updateData.expiryDate) {
    const expiryDate = new Date(updateData.expiryDate);
    if (isNaN(expiryDate.getTime())) {
      return next(new AppError('Invalid expiryDate: Invalid Date', 400));
    }
    // Ensure it's a valid Date object
    updateData.expiryDate = expiryDate;
  }

  const medicine = await Medicine.findByIdAndUpdate(id, updateData, {
    new: true,
    runValidators: true,
  });

  if (!medicine) {
    return next(new AppError('Medicine not found', 404));
  }

  res.status(200).json({
    success: true,
    message: 'Medicine updated successfully',
    data: serializeMedicine(medicine),
  });
});

/**
 * Update medicine quantity
 */
export const updateMedicineQuantity = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { quantity, operation } = req.body;

  if (!quantity || !operation) {
    return next(new AppError('Quantity and operation are required', 400));
  }

  if (!['add', 'subtract'].includes(operation)) {
    return next(new AppError('Operation must be either add or subtract', 400));
  }

  const medicine = await Medicine.findById(id);
  if (!medicine) {
    return next(new AppError('Medicine not found', 404));
  }

  if (operation === 'add') {
    medicine.quantity += quantity;
  } else {
    if (medicine.quantity < quantity) {
      return next(new AppError('Insufficient quantity available', 400));
    }
    medicine.quantity -= quantity;
  }

  await medicine.save();

  res.status(200).json({
    success: true,
    message: 'Medicine quantity updated successfully',
    data: serializeMedicine(medicine),
  });
});

/**
 * Get low stock medicines
 */
export const getLowStockMedicines = asyncHandler(async (req, res, next) => {
  const medicines = await Medicine.find({
    $expr: { $lte: ['$quantity', '$reorderLevel'] },
    status: 'active',
  })
    .populate('createdBy', 'name email')
    .sort({ quantity: 1 })
    .lean();

  // Convert to plain objects with serialized dates
  const plainMedicines = medicines.map(serializeMedicine);

  res.status(200).json({
    success: true,
    message: 'Low stock medicines retrieved successfully',
    data: plainMedicines,
  });
});

/**
 * Get expiring medicines
 */
export const getExpiringMedicines = asyncHandler(async (req, res, next) => {
  const { days = 30 } = req.query;

  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + parseInt(days));

  const medicines = await Medicine.find({
    expiryDate: {
      $gte: new Date(),
      $lte: futureDate,
    },
    status: 'active',
  })
    .populate('createdBy', 'name email')
    .sort({ expiryDate: 1 })
    .lean();

  // Convert to plain objects with serialized dates
  const plainMedicines = medicines.map(serializeMedicine);

  res.status(200).json({
    success: true,
    message: `Medicines expiring within ${days} days retrieved successfully`,
    data: plainMedicines,
  });
});

/**
 * Delete medicine
 */
export const deleteMedicine = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const medicine = await Medicine.findByIdAndDelete(id);
  if (!medicine) {
    return next(new AppError('Medicine not found', 404));
  }

  res.status(200).json({
    success: true,
    message: 'Medicine deleted successfully',
  });
});

/**
 * Get medicine inventory report
 */
export const getMedicineInventoryReport = asyncHandler(async (req, res, next) => {
  const report = await Medicine.aggregate([
    {
      $match: {
        status: 'active',
      },
    },
    {
      $group: {
        _id: '$category',
        totalMedicines: { $sum: 1 },
        totalQuantity: { $sum: '$quantity' },
        totalValue: {
          $sum: {
            $multiply: ['$quantity', '$unitPrice'],
          },
        },
        averagePrice: { $avg: '$unitPrice' },
      },
    },
    {
      $sort: { _id: 1 },
    },
  ]);

  // Overall inventory stats
  const overallStats = await Medicine.aggregate([
    {
      $match: {
        status: 'active',
      },
    },
    {
      $facet: {
        totalInventoryValue: [
          {
            $group: {
              _id: null,
              value: {
                $sum: {
                  $multiply: ['$quantity', '$unitPrice'],
                },
              },
            },
          },
        ],
        medicineCount: [
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
            },
          },
        ],
        lowStockCount: [
          {
            $match: {
              $expr: { $lte: ['$quantity', '$reorderLevel'] },
            },
          },
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
            },
          },
        ],
        expiringCount: [
          {
            $match: {
              expiryDate: {
                $lt: new Date(new Date().getTime() + 30 * 24 * 60 * 60 * 1000),
                $gte: new Date(),
              },
            },
          },
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
            },
          },
        ],
      },
    },
  ]);

  res.status(200).json({
    success: true,
    message: 'Inventory report retrieved successfully',
    data: {
      byCategory: report,
      stats: {
        totalInventoryValue: overallStats[0].totalInventoryValue[0] || { value: 0 },
        totalMedicines: overallStats[0].medicineCount[0] || { count: 0 },
        lowStockMedicines: overallStats[0].lowStockCount[0] || { count: 0 },
        expiringMedicines: overallStats[0].expiringCount[0] || { count: 0 },
      },
    },
  });
});
