import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
  createAppointment,
  getAllAppointments,
  getAppointmentById,
  updateAppointment,
  updateAppointmentStatus,
  deleteAppointment,
  getDoctorSchedule,
  getAvailableTimeSlots,
} from '../controllers/appointmentController.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Create appointment
router.post('/', createAppointment);

// Get all appointments with filtering
router.get('/', getAllAppointments);

// Get doctor schedule
router.get('/schedule/doctor', getDoctorSchedule);

// Get available time slots for doctor
router.get('/slots/available', getAvailableTimeSlots);

// Get appointment by ID
router.get('/:id', getAppointmentById);

// Update appointment
router.put('/:id', updateAppointment);

// Update appointment status
router.patch('/:id/status', updateAppointmentStatus);

// Delete appointment
router.delete('/:id', deleteAppointment);

export default router;
