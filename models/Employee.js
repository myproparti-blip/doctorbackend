import mongoose from 'mongoose';

const employeeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Employee name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      match: [/^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/, 'Please provide a valid email'],
    },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      match: [/^[0-9\-\+\(\)\s]*$/, 'Please provide a valid phone number'],
    },
    department: {
      type: String,
      required: [true, 'Department is required'],
      enum: [
        'Cardiology',
        'Pediatrics',
        'Nursing',
        'Laboratory',
        'Administration',
        'Surgery',
        'Radiology',
        'Emergency',
        'Psychiatry',
        'Oncology',
      ],
    },
    position: {
      type: String,
      required: [true, 'Position is required'],
      enum: [
        'Doctor',
        'Senior Doctor',
        'Nurse',
        'Head Nurse',
        'Lab Technician',
        'Administrator',
        'Surgeon',
        'Radiologist',
        'Receptionist',
        'Pharmacist',
      ],
    },
    joinDate: {
      type: Date,
      required: [true, 'Join date is required'],
      validate: {
        validator: function (value) {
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
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator user ID is required'],
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

// Indexes for better query performance
employeeSchema.index({ email: 1 }, { unique: true });
employeeSchema.index({ department: 1 });
employeeSchema.index({ position: 1 });
employeeSchema.index({ status: 1 });
employeeSchema.index({ joinDate: -1 });
employeeSchema.index({ relievedDate: -1 });
employeeSchema.index({ createdBy: 1 });

// Text index for full-text search on name, email, and department
employeeSchema.index({ name: 'text', email: 'text', department: 'text' });

export default mongoose.model('Employee', employeeSchema);
