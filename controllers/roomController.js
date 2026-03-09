import { asyncHandler, AppError } from '../middleware/errorHandler.js';
import Room from '../models/Room.js';
import Patient from '../models/patients/patient.js';

/**
 * Create room
 */
export const createRoom = asyncHandler(async (req, res, next) => {
    const { roomNumber, roomType, floor, bedCapacity, costPerDay, features, notes } = req.body;

    const existingRoom = await Room.findOne({ roomNumber }).lean();
    if (existingRoom) {
        return next(new AppError('Room number already exists', 400));
    }

    const room = new Room({
        roomNumber,
        roomType,
        floor,
        bedCapacity,
        costPerDay,
        features: features || [],
        notes,
        createdBy: req.user._id,
    });

    await room.save();

    res.status(201).json({
        success: true,
        message: 'Room created successfully',
        data: JSON.parse(JSON.stringify(room)),
    });
});

/**
 * Get all rooms with filtering
 */
export const getAllRooms = asyncHandler(async (req, res, next) => {
    const { page = 1, limit = 10, status, roomType, floor } = req.query;

    const query = {};
    if (status) query.status = status;
    if (roomType) query.roomType = roomType;
    if (floor) query.floor = parseInt(floor);

    const skip = (page - 1) * limit;

    const rooms = await Room.find(query)
        .populate('assignedPatients.patientId', '_id')
        .populate('createdBy', 'name email')
        .skip(skip)
        .limit(parseInt(limit))
        .lean();

    // Convert to plain JSON to trigger toJSON transformer
    const plainRooms = JSON.parse(JSON.stringify(rooms));

    const total = await Room.countDocuments(query);

    res.status(200).json({
        success: true,
        message: 'Rooms retrieved successfully',
        data: plainRooms,
        pagination: {
            total,
            page: parseInt(page),
            limit: parseInt(limit),
            pages: Math.ceil(total / limit),
        },
    });
});

/**
 * Get room by ID
 */
export const getRoomById = asyncHandler(async (req, res, next) => {
    const { id } = req.params;

    const room = await Room.findById(id)
        .populate('assignedPatients.patientId', '_id')
        .populate('createdBy', 'name email')
        .lean();

    if (!room) {
        return next(new AppError('Room not found', 404));
    }

    res.status(200).json({
        success: true,
        message: 'Room retrieved successfully',
        data: JSON.parse(JSON.stringify(room)),
    });
});

/**
 * Update room
 */
export const updateRoom = asyncHandler(async (req, res, next) => {
    const { id } = req.params;
    const { roomNumber, roomType, floor, bedCapacity, costPerDay, features, notes, status, assignedPatients } = req.body;

    console.log('\n=== UPDATE ROOM DEBUG ===');
    console.log('Request body:', JSON.stringify(req.body, null, 2));
    console.log('Room ID:', id);
    console.log('Received assignedPatients:', JSON.stringify(assignedPatients, null, 2));
    console.log('Type of assignedPatients:', typeof assignedPatients);
    console.log('Is Array?', Array.isArray(assignedPatients));

    const room = await Room.findById(id);
    if (!room) {
        return next(new AppError('Room not found', 404));
    }

    console.log('Room found. Current assignedPatients:', JSON.stringify(room.assignedPatients, null, 2));

    // Check if new room number already exists (excluding current room)
    if (roomNumber && roomNumber !== room.roomNumber) {
        const existingRoom = await Room.findOne({ roomNumber }).lean();
        if (existingRoom) {
            return next(new AppError('Room number already exists', 400));
        }
    }

    // Update fields
    if (roomNumber) room.roomNumber = roomNumber;
    if (roomType) room.roomType = roomType;
    if (floor) room.floor = floor;
    if (bedCapacity) room.bedCapacity = bedCapacity;
    if (costPerDay) room.costPerDay = costPerDay;
    if (features) room.features = features;
    if (notes !== undefined) room.notes = notes;
    if (status) room.status = status;

    // Update assigned patients if provided
    if (typeof assignedPatients !== 'undefined') {
        if (Array.isArray(assignedPatients)) {
            console.log('✓ assignedPatients is an array, length:', assignedPatients.length);
            
            // Validate bed capacity
            if (assignedPatients.length > room.bedCapacity) {
                return next(new AppError('Number of patients exceeds bed capacity', 400));
            }

            // Map and process assigned patients
            const processedPatients = assignedPatients.map(ap => {
                const patientId = typeof ap.patientId === 'string' ? ap.patientId : ap.patientId?._id || ap.patientId;
                console.log('Processing patient:', { 
                    patientId, 
                    bedNumber: ap.bedNumber,
                    assignedDate: ap.assignedDate
                });
                
                return {
                    patientId,
                    bedNumber: ap.bedNumber || '',
                    assignedDate: ap.assignedDate || new Date(),
                    expectedReleaseDate: ap.expectedReleaseDate || null,
                };
            });

            console.log('Processed patients before assignment:', JSON.stringify(processedPatients, null, 2));
            room.assignedPatients = processedPatients;
            console.log('room.assignedPatients after assignment:', JSON.stringify(room.assignedPatients, null, 2));
            room.bedsOccupied = assignedPatients.length;
        } else {
            console.log('✗ assignedPatients is NOT an array, it is:', typeof assignedPatients);
        }
    } else {
        console.log('✗ assignedPatients is undefined - NOT updating patients');
    }

    console.log('Room before save:', JSON.stringify(room.assignedPatients, null, 2));
    await room.save();
    console.log('Room after save:', JSON.stringify(room.assignedPatients, null, 2));

    // Fetch the updated room with populated data
    const updatedRoom = await Room.findById(id)
        .populate('assignedPatients.patientId', '_id name')
        .populate('createdBy', 'name email')
        .lean();

    console.log('Final room data after fetch:', JSON.stringify(updatedRoom, null, 2));
    console.log('=== END UPDATE ROOM DEBUG ===\n');

    res.status(200).json({
        success: true,
        message: 'Room updated successfully',
        data: JSON.parse(JSON.stringify(updatedRoom)),
    });
});

/**
 * Assign patient to room
 */
export const assignPatientToRoom = asyncHandler(async (req, res, next) => {
    const { id } = req.params;
    const { patientId, bedNumber, expectedReleaseDate } = req.body;

    // Validate room exists
    const room = await Room.findById(id);
    if (!room) {
        return next(new AppError('Room not found', 404));
    }

    // Validate patient exists
    const patient = await Patient.findById(patientId).lean();
    if (!patient) {
        return next(new AppError('Patient not found', 404));
    }

    // Check if patient already assigned to another room
    const existingAssignment = await Room.findOne({
        'assignedPatients.patientId': patientId,
    }).lean();

    if (existingAssignment && existingAssignment._id.toString() !== id) {
        return next(new AppError('Patient is already assigned to another room', 400));
    }

    // Check room capacity
    if (room.bedsOccupied >= room.bedCapacity) {
        return next(new AppError('Room is at full capacity', 400));
    }

    // Check if bed already occupied
    if (bedNumber && room.assignedPatients.some((p) => p.bedNumber === bedNumber)) {
        return next(new AppError('Bed is already occupied', 400));
    }

    // Add patient to room
    room.assignedPatients.push({
        patientId,
        bedNumber,
        assignedDate: new Date(),
        expectedReleaseDate,
    });

    room.bedsOccupied = room.assignedPatients.length;
    if (room.bedsOccupied === room.bedCapacity) {
        room.status = 'occupied';
    }

    await room.save();

    res.status(200).json({
        success: true,
        message: 'Patient assigned to room successfully',
        data: JSON.parse(JSON.stringify(room)),
    });
});

/**
 * Release patient from room
 */
export const releasePatientFromRoom = asyncHandler(async (req, res, next) => {
    const { id } = req.params;
    const { patientId } = req.body;

    const room = await Room.findById(id);
    if (!room) {
        return next(new AppError('Room not found', 404));
    }

    // Find and remove patient
    const assignmentIndex = room.assignedPatients.findIndex(
        (p) => p.patientId.toString() === patientId
    );

    if (assignmentIndex === -1) {
        return next(new AppError('Patient not found in this room', 404));
    }

    room.assignedPatients.splice(assignmentIndex, 1);
    room.bedsOccupied = room.assignedPatients.length;

    if (room.bedsOccupied === 0) {
        room.status = 'available';
    } else {
        room.status = 'occupied';
    }

    await room.save();

    res.status(200).json({
        success: true,
        message: 'Patient released from room successfully',
        data: JSON.parse(JSON.stringify(room)),
    });
});

/**
 * Update room status
 */
export const updateRoomStatus = asyncHandler(async (req, res, next) => {
    const { id } = req.params;
    const { status, maintenanceSchedule, notes } = req.body;

    const room = await Room.findById(id);
    if (!room) {
        return next(new AppError('Room not found', 404));
    }

    if (status && !['available', 'occupied', 'maintenance', 'closed'].includes(status)) {
        return next(new AppError('Invalid room status', 400));
    }

    if (status === 'maintenance' && room.assignedPatients.length > 0) {
        return next(new AppError('Cannot put room under maintenance while occupied', 400));
    }

    if (status) room.status = status;
    if (maintenanceSchedule) room.maintenanceSchedule = maintenanceSchedule;
    if (notes) room.notes = notes;

    await room.save();

    res.status(200).json({
        success: true,
        message: 'Room status updated successfully',
        data: JSON.parse(JSON.stringify(room)),
    });
});

/**
 * Delete room
 */
export const deleteRoom = asyncHandler(async (req, res, next) => {
    const { id } = req.params;

    const room = await Room.findById(id);
    if (!room) {
        return next(new AppError('Room not found', 404));
    }

    if (room.assignedPatients.length > 0) {
        return next(new AppError('Cannot delete room with assigned patients', 400));
    }

    await Room.findByIdAndDelete(id);

    res.status(200).json({
        success: true,
        message: 'Room deleted successfully',
    });
});

/**
 * Get available rooms
 */
export const getAvailableRooms = asyncHandler(async (req, res, next) => {
    const { roomType } = req.query;

    const query = {
        $expr: { $lt: ['$bedsOccupied', '$bedCapacity'] },
        status: { $in: ['available', 'occupied'] },
    };

    if (roomType) query.roomType = roomType;

    const rooms = await Room.find(query).sort({ bedsOccupied: 1 }).lean();

    res.status(200).json({
        success: true,
        message: 'Available rooms retrieved successfully',
        data: JSON.parse(JSON.stringify(rooms)),
    });
});

/**
 * Get room occupancy report
 */
export const getRoomOccupancyReport = asyncHandler(async (req, res, next) => {
    const report = await Room.aggregate([
        {
            $group: {
                _id: '$roomType',
                totalRooms: { $sum: 1 },
                totalBeds: { $sum: '$bedCapacity' },
                occupiedBeds: { $sum: '$bedsOccupied' },
                availableBeds: {
                    $sum: {
                        $subtract: ['$bedCapacity', '$bedsOccupied'],
                    },
                },
                occupancyRate: {
                    $avg: {
                        $multiply: [
                            {
                                $divide: ['$bedsOccupied', '$bedCapacity'],
                            },
                            100,
                        ],
                    },
                },
            },
        },
    ]);

    res.status(200).json({
        success: true,
        message: 'Room occupancy report retrieved successfully',
        data: report,
    });
});
