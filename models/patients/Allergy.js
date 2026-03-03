import mongoose from 'mongoose';

const allergySchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: true,
    },
    name: {
      type: String,
      required: true,
    },
    severity: {
      type: String,
      enum: ['Mild', 'Moderate', 'Severe'],
      default: 'Mild',
    },
  },
  { timestamps: true }
);

export default mongoose.model('Allergy', allergySchema);
