import mongoose from 'mongoose';

const leaveSchema = new mongoose.Schema(
  {
    leaveNumber: {
      type: String,
      unique: true,
      required: [true, 'Leave number is required'],
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: [true, 'Employee ID is required'],
      index: true,
    },
    leaveType: {
      type: String,
      enum: ['Casual', 'Sick', 'Emergency', 'Maternity', 'Unpaid', 'Sabbatical', 'Earned', 'Study', 'Paternity'],
      required: [true, 'Leave type is required'],
    },
    startDate: {
      type: Date,
      required: [true, 'Start date is required'],
      validate: {
        validator: function (value) {
          return value >= new Date(new Date().setHours(0, 0, 0, 0));
        },
        message: 'Start date must be today or in the future',
      },
      index: true,
    },
    endDate: {
      type: Date,
      required: [true, 'End date is required'],
      validate: {
        validator: function (value) {
          return value >= this.startDate;
        },
        message: 'End date must be equal to or after start date',
      },
    },
    numberOfDays: {
      type: Number,
      min: 1,
      // Auto-calculated in pre-save hook, so not required in input
    },
    reason: {
      type: String,
      required: [true, 'Reason is required'],
    },
    attachments: [String], // URLs or file references
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'cancelled'],
      default: 'pending',
      index: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    approvalDate: Date,
    rejectionReason: String,
    leaveBalance: {
      casual: {
        type: Number,
        default: 10,
      },
      sick: {
        type: Number,
        default: 6,
      },
      earned: {
        type: Number,
        default: 0,
      },
    },
    notes: String,
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

// Auto-calculate number of days
leaveSchema.pre('save', function (next) {
  const timeDiff = this.endDate - this.startDate;
  this.numberOfDays = Math.ceil(timeDiff / (1000 * 60 * 60 * 24)) + 1; // Include both start and end date
  next();
});

// Indexes for performance
leaveSchema.index({ employeeId: 1, startDate: -1 });
leaveSchema.index({ status: 1, startDate: 1 });
leaveSchema.index({ leaveType: 1, employeeId: 1 });
leaveSchema.index({ startDate: 1, endDate: 1 });

export default mongoose.model('Leave', leaveSchema);
