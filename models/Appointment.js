import mongoose from 'mongoose';

const appointmentSchema = new mongoose.Schema(
  {
    appointmentNumber: {
      type: String,
      unique: true,
      required: [true, 'Appointment number is required'],
      index: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: [true, 'Patient ID is required'],
      index: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: [true, 'Doctor ID is required'],
      index: true,
    },
    department: {
      type: String,
      required: [true, 'Department is required'],
      index: true,
    },
    appointmentDate: {
      type: Date,
      required: [true, 'Appointment date is required'],
      index: true,
      validate: {
        validator: function (value) {
          return value > new Date();
        },
        message: 'Appointment date must be in the future',
      },
    },
    timeSlot: {
      startTime: {
        type: String,
        required: [true, 'Start time is required'],
        match: [/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, 'Invalid time format (HH:MM)'],
      },
      endTime: {
        type: String,
        required: [true, 'End time is required'],
        match: [/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, 'Invalid time format (HH:MM)'],
      },
    },
    reason: String,
    status: {
      type: String,
      enum: ['scheduled', 'confirmed', 'in-progress', 'completed', 'cancelled', 'no-show'],
      default: 'scheduled',
      index: true,
    },
    consultationNotes: String,
    prescriptions: [
      {
        medicine: String,
        dosage: String,
        duration: String,
        notes: String,
      },
    ],
    followUpRequired: {
      type: Boolean,
      default: false,
    },
    followUpDate: Date,
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

// Validate time slot
appointmentSchema.pre('save', function (next) {
  if (this.timeSlot.startTime >= this.timeSlot.endTime) {
    next(new Error('End time must be after start time'));
  }
  next();
});

// Indexes for performance
appointmentSchema.index({ patientId: 1, appointmentDate: -1 });
appointmentSchema.index({ doctorId: 1, appointmentDate: 1 });
appointmentSchema.index({ appointmentDate: 1, status: 1 });
appointmentSchema.index({ department: 1, appointmentDate: 1 });
appointmentSchema.index({
  appointmentDate: 1,
  'timeSlot.startTime': 1,
  'timeSlot.endTime': 1,
  doctorId: 1,
});

export default mongoose.model('Appointment', appointmentSchema);
