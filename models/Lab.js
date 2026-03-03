import mongoose from 'mongoose';

const labSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: true,
    },
    testName: {
      type: String,
      required: true,
    },
    category: {
      type: String,
      required: true,
      enum: ['Hematology', 'Biochemistry', 'Lipid Profile', 'Vitals', 'Microbiology', 'Immunology', 'Serology', 'Urinalysis'],
    },
    doctor: {
      type: String,
      required: true,
    },
    labName: {
      type: String,
      required: true,
    },
    date: {
      type: Date,
      required: true,
    },
    result: {
      type: String,
      required: true,
    },
    normalRange: {
      type: String,
      required: true,
    },
    units: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'completed'],
      default: 'pending',
    },
    remarks: String,
    photos: [
      {
        filename: String,
        url: String, // Cloudinary secure URL
        cloudinaryId: String, // Public ID for deletion
        uploadedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    // CRITICAL: Track which user created this record for multi-tenant isolation
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
  },
  { timestamps: true }
);

// Performance Indexes
labSchema.index({ patientId: 1 });
labSchema.index({ status: 1 });
labSchema.index({ date: -1 });
labSchema.index({ category: 1 });
labSchema.index({ createdAt: -1 });

// Compound indexes for common queries
labSchema.index({ patientId: 1, date: -1 });
labSchema.index({ patientId: 1, status: 1 });
labSchema.index({ status: 1, date: -1 });

export default mongoose.model('Lab', labSchema);
