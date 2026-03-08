import mongoose from 'mongoose';

const patientSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    age: {
      type: Number,
      required: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      index: true,
    },
    phone: {
      type: String,
      required: true,
    },
    address: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Address',
    },
    condition: {
      type: String,
      required: true,
      enum: [
        'Hypertension',
        'Diabetes',
        'Heart Disease',
        'Thyroid',
        'Arthritis',
        'Asthma',
        'Other',
      ],
    },
    risk: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
      default: 'Medium',
    },
    status: {
      type: String,
      enum: ['active', 'inactive', 'discharged'],
      default: 'active',
    },
    medicalHistory: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'MedicalHistory',
      },
    ],
    medications: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Medication',
      },
    ],
    allergies: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Allergy',
      },
    ],
    healthScore: {
      type: Number,
      min: 0,
      max: 10,
      default: 5,
    },
    lastCheckup: Date,
    bloodType: String,
    joinDate: {
      type: Date,
      validate: {
        validator: function (value) {
          if (!value) return true;
          return value <= new Date();
        },
        message: 'Join date cannot be in the future',
      },
    },
    relievedDate: {
      type: Date,
      validate: {
        validator: function (value) {
          if (!value) return true;
          return value <= new Date();
        },
        message: 'Relieved date cannot be in the future',
      },
    },
    emergencyContact: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmergencyContact',
    },
    notes: String,
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
  },
  { 
    timestamps: true,
    lean: true
  }
);

// Performance Indexes
// Single field indexes for frequently searched/filtered fields
patientSchema.index({ status: 1 });
patientSchema.index({ risk: 1 });
patientSchema.index({ condition: 1 });
patientSchema.index({ createdAt: -1 });
patientSchema.index({ age: 1 });
patientSchema.index({ healthScore: 1 });

// Text index for search functionality
patientSchema.index({ name: 'text', condition: 'text' }, { name: 'patient_search_text_index' });

// Compound indexes for common filter combinations
patientSchema.index({ status: 1, risk: 1 });
patientSchema.index({ status: 1, condition: 1 });
patientSchema.index({ status: 1, createdAt: -1 });
patientSchema.index({ joinDate: -1 });
patientSchema.index({ relievedDate: -1 });

export default mongoose.model('Patient', patientSchema);
