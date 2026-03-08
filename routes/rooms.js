import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
  createRoom,
  getAllRooms,
  getRoomById,
  updateRoom,
  assignPatientToRoom,
  releasePatientFromRoom,
  updateRoomStatus,
  deleteRoom,
  getAvailableRooms,
  getRoomOccupancyReport,
} from '../controllers/roomController.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Create room
router.post('/', createRoom);

// Get all rooms with filtering
router.get('/', getAllRooms);

// Get available rooms
router.get('/available', getAvailableRooms);

// Get room occupancy report
router.get('/report/occupancy', getRoomOccupancyReport);

// Get room by ID
router.get('/:id', getRoomById);

// Update room
router.put('/:id', updateRoom);

// Assign patient to room
router.post('/:id/assign', assignPatientToRoom);

// Release patient from room
router.post('/:id/release', releasePatientFromRoom);

// Update room status
router.patch('/:id/status', updateRoomStatus);

// Delete room
router.delete('/:id', deleteRoom);

export default router;
