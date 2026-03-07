import mongoose from 'mongoose';

const medicineSchema = new mongoose.Schema(
  {
    medicineName: {
      type: String,
      required: [true, 'Medicine name is required'],
      trim: true,
      unique: true,
      index: true,
    },
    genericName: String,
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: [
        'Antibiotic',
        'Painkiller',
        'Antifever',
        'Antacid',
        'Vitamin',
        'Cardiovascular',
        'Respiratory',
        'Gastrointestinal',
        'Neurological',
        'Other',
      ],
      index: true,
    },
    manufacturer: String,
    batchNumber: {
      type: String,
      required: [true, 'Batch number is required'],
    },
    quantity: {
      type: Number,
      required: [true, 'Quantity is required'],
      min: 0,
      index: true,
    },
    reorderLevel: {
      type: Number,
      required: [true, 'Reorder level is required'],
    },
    unitPrice: {
      type: Number,
      required: [true, 'Unit price is required'],
    },
    expiryDate: {
      type: Date,
      required: [true, 'Expiry date is required'],
      validate: {
        validator: function (value) {
          return value > new Date();
        },
        message: 'Expiry date must be in the future',
      },
    },
    storageLocation: String,
    supplier: String,
    prescriptionRequired: {
      type: Boolean,
      default: false,
    },
    sideEffects: [String],
    contraindications: [String],
    notes: String,
    status: {
      type: String,
      enum: ['active', 'discontinued', 'out-of-stock'],
      default: 'active',
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

// Auto-update status based on quantity and expiry
medicineSchema.pre('save', function (next) {
  if (this.quantity === 0) {
    this.status = 'out-of-stock';
  } else if (this.expiryDate < new Date()) {
    this.status = 'discontinued';
  } else {
    this.status = 'active';
  }
  next();
});

// Indexes for performance
medicineSchema.index({ medicineName: 1 }, { unique: true });
medicineSchema.index({ category: 1, status: 1 });
medicineSchema.index({ expiryDate: 1 });
medicineSchema.index({ quantity: 1, reorderLevel: 1 });
medicineSchema.index({ status: 1, expiryDate: 1 });

export default mongoose.model('Medicine', medicineSchema);
