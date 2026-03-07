import { asyncHandler, AppError } from '../middleware/errorHandler.js';
import Appointment from '../models/Appointment.js';
import Patient from '../models/patients/patient.js';
import Employee from '../models/Employee.js';

/**
 * Generate next appointment number
 */
const generateAppointmentNumber = async () => {
  const count = await Appointment.countDocuments();
  const year = new Date().getFullYear();
  return `APT-${year}-${String(count + 1).padStart(5, '0')}`;
};

/**
 * Check for time slot overlap
 */
const checkTimeSlotOverlap = async (doctorId, appointmentDate, timeSlot, excludeId = null) => {
  const query = {
    doctorId,
    appointmentDate: {
      $gte: new Date(appointmentDate).setHours(0, 0, 0, 0),
      $lt: new Date(appointmentDate).setHours(23, 59, 59, 999),
    },
    status: { $in: ['scheduled', 'confirmed', 'in-progress'] },
  };

  if (excludeId) query._id = { $ne: excludeId };

  const appointments = await Appointment.find(query);

  // Check for overlap
  const [startHour, startMin] = timeSlot.startTime.split(':').map(Number);
  const [endHour, endMin] = timeSlot.endTime.split(':').map(Number);

  return appointments.some((apt) => {
    const [aptStartHour, aptStartMin] = apt.timeSlot.startTime.split(':').map(Number);
    const [aptEndHour, aptEndMin] = apt.timeSlot.endTime.split(':').map(Number);

    const newStart = startHour * 60 + startMin;
    const newEnd = endHour * 60 + endMin;
    const aptStart = aptStartHour * 60 + aptStartMin;
    const aptEnd = aptEndHour * 60 + aptEndMin;

    return newStart < aptEnd && newEnd > aptStart;
  });
};

/**
 * Create appointment
 */
export const createAppointment = asyncHandler(async (req, res, next) => {
  const { patientId, doctorId, department, appointmentDate, timeSlot, reason, notes } =
    req.body;

  // Validate patient exists
  const patient = await Patient.findById(patientId).lean();
  if (!patient) {
    return next(new AppError('Patient not found', 404));
  }

  // Validate doctor exists
  const doctor = await Employee.findById(doctorId).lean();
  if (!doctor || doctor.position !== 'Doctor' && doctor.position !== 'Senior Doctor') {
    return next(new AppError('Invalid doctor selected', 404));
  }

  // Check for time slot overlap
  const hasOverlap = await checkTimeSlotOverlap(doctorId, appointmentDate, timeSlot);
  if (hasOverlap) {
    return next(new AppError('Time slot not available. Doctor has another appointment', 400));
  }

  const appointmentNumber = await generateAppointmentNumber();

  const appointment = new Appointment({
    appointmentNumber,
    patientId,
    doctorId,
    department,
    appointmentDate,
    timeSlot,
    reason,
    notes,
    createdBy: req.user._id,
  });

  await appointment.save();

  res.status(201).json({
    success: true,
    message: 'Appointment created successfully',
    data: appointment,
  });
});

/**
 * Get all appointments with filtering
 */
export const getAllAppointments = asyncHandler(async (req, res, next) => {
  const { page = 1, limit = 10, patientId, doctorId, status, appointmentDate } = req.query;

  const query = {};
  if (patientId) query.patientId = patientId;
  if (doctorId) query.doctorId = doctorId;
  if (status) query.status = status;

  if (appointmentDate) {
    const date = new Date(appointmentDate);
    query.appointmentDate = {
      $gte: new Date(date.setHours(0, 0, 0, 0)),
      $lt: new Date(date.setHours(23, 59, 59, 999)),
    };
  }

  const skip = (page - 1) * limit;

  const appointments = await Appointment.find(query)
    .populate('patientId', 'name email phone condition')
    .populate('doctorId', 'name email department')
    .populate('createdBy', 'name email')
    .sort({ appointmentDate: 1 })
    .skip(skip)
    .limit(parseInt(limit))
    .lean();

  const total = await Appointment.countDocuments(query);

  res.status(200).json({
    success: true,
    message: 'Appointments retrieved successfully',
    data: appointments,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      pages: Math.ceil(total / limit),
    },
  });
});

/**
 * Get appointment by ID
 */
export const getAppointmentById = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const appointment = await Appointment.findById(id)
    .populate('patientId', 'name email phone age condition bloodType')
    .populate('doctorId', 'name email department phone')
    .populate('createdBy', 'name email')
    .lean();

  if (!appointment) {
    return next(new AppError('Appointment not found', 404));
  }

  res.status(200).json({
    success: true,
    message: 'Appointment retrieved successfully',
    data: appointment,
  });
});

/**
 * Update appointment
 */
export const updateAppointment = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { appointmentDate, timeSlot, reason, notes } = req.body;

  const appointment = await Appointment.findById(id);
  if (!appointment) {
    return next(new AppError('Appointment not found', 404));
  }

  if (['completed', 'cancelled'].includes(appointment.status)) {
    return next(new AppError('Cannot update completed or cancelled appointments', 400));
  }

  // Check for time slot conflict if changing date/time
  if (appointmentDate || timeSlot) {
    const newDate = appointmentDate || appointment.appointmentDate;
    const newTimeSlot = timeSlot || appointment.timeSlot;

    const hasOverlap = await checkTimeSlotOverlap(
      appointment.doctorId,
      newDate,
      newTimeSlot,
      id
    );

    if (hasOverlap) {
      return next(new AppError('Time slot not available', 400));
    }

    if (appointmentDate) appointment.appointmentDate = appointmentDate;
    if (timeSlot) appointment.timeSlot = timeSlot;
  }

  if (reason) appointment.reason = reason;
  if (notes) appointment.notes = notes;

  await appointment.save();

  res.status(200).json({
    success: true,
    message: 'Appointment updated successfully',
    data: appointment,
  });
});

/**
 * Update appointment status
 */
export const updateAppointmentStatus = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { status, consultationNotes, prescriptions, followUpRequired, followUpDate } = req.body;

  const appointment = await Appointment.findById(id);
  if (!appointment) {
    return next(new AppError('Appointment not found', 404));
  }

  if (!['scheduled', 'confirmed', 'in-progress', 'completed', 'cancelled', 'no-show'].includes(status)) {
    return next(new AppError('Invalid appointment status', 400));
  }

  appointment.status = status;

  if (status === 'completed') {
    if (consultationNotes) appointment.consultationNotes = consultationNotes;
    if (prescriptions) appointment.prescriptions = prescriptions;
    if (followUpRequired !== undefined) appointment.followUpRequired = followUpRequired;
    if (followUpRequired && followUpDate) appointment.followUpDate = followUpDate;
  }

  await appointment.save();

  res.status(200).json({
    success: true,
    message: 'Appointment status updated successfully',
    data: appointment,
  });
});

/**
 * Delete appointment
 */
export const deleteAppointment = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const appointment = await Appointment.findByIdAndDelete(id);
  if (!appointment) {
    return next(new AppError('Appointment not found', 404));
  }

  res.status(200).json({
    success: true,
    message: 'Appointment deleted successfully',
  });
});

/**
 * Get doctor schedule
 */
export const getDoctorSchedule = asyncHandler(async (req, res, next) => {
  const { doctorId, appointmentDate } = req.query;

  if (!doctorId) {
    return next(new AppError('Doctor ID is required', 400));
  }

  const date = new Date(appointmentDate || new Date());

  const appointments = await Appointment.find({
    doctorId,
    appointmentDate: {
      $gte: new Date(date.setHours(0, 0, 0, 0)),
      $lt: new Date(date.setHours(23, 59, 59, 999)),
    },
  })
    .populate('patientId', 'name email phone')
    .sort({ 'timeSlot.startTime': 1 })
    .lean();

  res.status(200).json({
    success: true,
    message: 'Doctor schedule retrieved successfully',
    data: appointments,
  });
});

/**
 * Get available time slots for doctor
 */
export const getAvailableTimeSlots = asyncHandler(async (req, res, next) => {
  const { doctorId, appointmentDate } = req.query;

  if (!doctorId || !appointmentDate) {
    return next(new AppError('Doctor ID and appointment date are required', 400));
  }

  // Get all appointments for the doctor on that date
  const appointments = await Appointment.find({
    doctorId,
    appointmentDate: {
      $gte: new Date(appointmentDate).setHours(0, 0, 0, 0),
      $lt: new Date(appointmentDate).setHours(23, 59, 59, 999),
    },
    status: { $in: ['scheduled', 'confirmed', 'in-progress'] },
  }).lean();

  // Generate available slots (assuming 9 AM to 5 PM, 30-minute slots)
  const availableSlots = [];
  const bookedSlots = appointments.map((apt) => ({
    start: apt.timeSlot.startTime,
    end: apt.timeSlot.endTime,
  }));

  for (let hour = 9; hour < 17; hour++) {
    for (let min = 0; min < 60; min += 30) {
      const startTime = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      const endHour = min === 30 ? hour + 1 : hour;
      const endMin = min === 30 ? 0 : 30;
      const endTime = `${String(endHour).padStart(2, '0')}:${String(endMin).padStart(2, '0')}`;

      // Check if slot overlaps with any booked appointment
      const isBooked = bookedSlots.some((slot) => {
        return startTime < slot.end && endTime > slot.start;
      });

      if (!isBooked) {
        availableSlots.push({
          startTime,
          endTime,
        });
      }
    }
  }

  res.status(200).json({
    success: true,
    message: 'Available time slots retrieved successfully',
    data: availableSlots,
  });
});
