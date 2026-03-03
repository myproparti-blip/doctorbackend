import mongoose from 'mongoose';

const appointmentSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: false,
    },
    patientName: {
      type: String,
      required: true,
    },
    doctorName: {
      type: String,
      required: true,
    },
    appointmentDate: {
      type: Date,
      required: true,
    },
    time: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: ['Follow-up', 'Consultation', 'Check-in', 'Initial Visit'],
      default: 'Follow-up',
    },
    status: {
      type: String,
      enum: ['confirmed', 'pending', 'cancelled', 'completed', 'no-show'],
      default: 'pending',
    },
    duration: {
      type: Number,
      default: 30, // in minutes
    },
    location: {
      type: String,
      required: true,
    },
    notes: String,
    reason: String,
    reasonForVisit: String,
    symptoms: [String],
    reminderSent: {
      type: Boolean,
      default: false,
    },
    cancellationReason: String,
    completionNotes: String,
  },
  { timestamps: true }
);

// Performance Indexes
appointmentSchema.index({ patientId: 1 });
appointmentSchema.index({ status: 1 });
appointmentSchema.index({ appointmentDate: 1 });
appointmentSchema.index({ doctorName: 1 });
appointmentSchema.index({ createdAt: -1 });

// Compound indexes for common queries
appointmentSchema.index({ patientId: 1, appointmentDate: -1 });
appointmentSchema.index({ status: 1, appointmentDate: -1 });
appointmentSchema.index({ appointmentDate: 1, status: 1 });

// TTL index for auto-deleting old records (optional - delete after 5 years)
appointmentSchema.index({ createdAt: 1 }, { expireAfterSeconds: 157680000 });

export default mongoose.model('Appointment', appointmentSchema);
