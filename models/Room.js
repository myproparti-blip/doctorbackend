import mongoose from 'mongoose';

const roomSchema = new mongoose.Schema(
  {
    roomNumber: {
      type: String,
      required: [true, 'Room number is required'],
      unique: true,
      index: true,
    },
    roomType: {
      type: String,
      enum: ['ICU', 'General', 'Private', 'Semi-Private', 'Emergency'],
      required: [true, 'Room type is required'],
      index: true,
    },
    floor: {
      type: Number,
      required: [true, 'Floor number is required'],
    },
    bedCapacity: {
      type: Number,
      required: [true, 'Bed capacity is required'],
      min: 1,
    },
    bedsOccupied: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['available', 'occupied', 'maintenance', 'closed'],
      default: 'available',
      index: true,
    },
    assignedPatients: [
      {
        patientId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Patient',
        },
        bedNumber: String,
        assignedDate: Date,
        expectedReleaseDate: Date,
      },
    ],
    features: [String], // e.g., ['AC', 'TV', 'WiFi', 'Private Bathroom']
    costPerDay: {
      type: Number,
      required: [true, 'Cost per day is required'],
    },
    maintenanceSchedule: Date,
    notes: String,
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { 
    timestamps: true,
    toJSON: { transform: (doc, ret) => {
      return {
        ...ret,
        _id: ret._id?.toString(),
        createdBy: ret.createdBy?._id ? {
          ...ret.createdBy,
          _id: ret.createdBy._id.toString()
        } : ret.createdBy,
        assignedPatients: ret.assignedPatients?.map(ap => ({
          ...ap,
          patientId: ap.patientId?._id ? ap.patientId._id.toString() : ap.patientId
        }))
      };
    }}
  }
);

// Validation: Check if room can accept more patients
roomSchema.pre('save', function (next) {
  console.log('=== ROOM PRE-SAVE HOOK ===');
  console.log('assignedPatients before save:', JSON.stringify(this.assignedPatients, null, 2));
  console.log('bedCapacity:', this.bedCapacity);
  
  if (this.assignedPatients.length > this.bedCapacity) {
    console.log('Error: More patients than bed capacity');
    next(new Error('Cannot assign more patients than bed capacity'));
  }
  
  this.bedsOccupied = this.assignedPatients.length;
  console.log('bedsOccupied set to:', this.bedsOccupied);
  
  // Only auto-update status for occupied/available, not for maintenance/closed which are manual
  if (this.status !== 'maintenance' && this.status !== 'closed') {
    if (this.bedsOccupied === 0) {
      this.status = 'available';
    } else if (this.bedsOccupied === this.bedCapacity) {
      this.status = 'occupied';
    } else if (this.bedsOccupied > 0) {
      this.status = 'occupied';
    }
  }
  
  console.log('Final assignedPatients before save:', JSON.stringify(this.assignedPatients, null, 2));
  console.log('=== END ROOM PRE-SAVE ===');
  next();
});

// Indexes for performance
roomSchema.index({ roomNumber: 1 }, { unique: true });
roomSchema.index({ status: 1, roomType: 1 });
roomSchema.index({ floor: 1 });
roomSchema.index({ 'assignedPatients.patientId': 1 });

export default mongoose.model('Room', roomSchema);
