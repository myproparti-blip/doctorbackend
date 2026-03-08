import mongoose from 'mongoose';
import Lab from '../models/Lab.js';
import Patient from '../models/patients/patient.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { getOrSetCache, deleteCache, clearCacheByPattern } from '../utils/cacheMemory.js';
import { uploadToCloudinary, deleteFromCloudinary } from '../utils/cloudinary.js';
import { withDatabaseRetry } from '../utils/retryHandler.js';
import { withMongooseTimeout } from '../utils/queryTimeout.js';
import logger from '../utils/logger.js';

// Helper function to serialize lab data
const serializeLab = (lab) => {
    if (!lab) return lab;

    // Handle array of labs
    if (Array.isArray(lab)) {
        return lab.map(item => serializeLab(item));
    }

    // Convert to plain object if it's a Mongoose document
    const labObj = lab._doc || lab;

    return {
        ...labObj,
        _id: lab._id?.toString?.() || lab._id,
        // Properly serialize patientId (might be populated as object or just ID)
        patientId: lab.patientId?._id?.toString?.() || lab.patientId?.toString?.() || lab.patientId,
        // Properly serialize createdBy (might be populated as object or just ID)
        createdBy: lab.createdBy?._id?.toString?.() || lab.createdBy?.toString?.() || lab.createdBy,
        date: lab.date?.toISOString?.() || lab.date,
        // Ensure photos array is included
        photos: Array.isArray(lab.photos) ? lab.photos : [],
    };
};

const labController = {
    // Get all labs for a patient with pagination and filters
    getLabsByPatient: asyncHandler(async (req, res) => {
        const userId = req.user.userId; // Get logged-in user
        const { patientId } = req.params;
        const { page = 1, limit = 20, status = 'all', category = 'all' } = req.query;

        // Validate pagination parameters
        const pageNum = Math.max(1, parseInt(page) || 1);
        const pageSize = Math.min(parseInt(limit) || 20, 100); // Cap at 100 for performance
        const skip = (pageNum - 1) * pageSize;

        // CRITICAL: Verify patient exists and user owns it with retry and timeout
        const patient = await withDatabaseRetry(
            () => withMongooseTimeout(
                Patient.findOne({ _id: patientId, createdBy: userId }).lean(),
                5000,
                'getLabsByPatient.verifyPatient'
            ),
            'getLabsByPatient.verifyPatient'
        );
        if (!patient) {
            return res.status(404).json({ success: false, message: 'Patient not found or access denied' });
        }

        // Build query with user ownership filter
        let query = { patientId, createdBy: userId };
        if (status !== 'all') {
            query.status = status;
        }
        if (category !== 'all') {
            query.category = category;
        }

        // Generate cache key
        const statusKey = status || 'all';
        const categoryKey = category || 'all';
        const cacheKey = `labs:patient:${patientId}:${userId}:${statusKey}:${categoryKey}:${pageNum}:${pageSize}`;

        // Try to get from cache
        const cached = await getOrSetCache(
            cacheKey,
            async () => {
                const labs = await withDatabaseRetry(
                    () => withMongooseTimeout(
                        Lab.find(query)
                            .select('patientId testName category doctor labName date result normalRange units status remarks _id createdBy')
                            .sort({ date: -1 })
                            .skip(skip)
                            .limit(pageSize)
                            .lean(),
                        10000,
                        'getLabsByPatient.findLabs'
                    ),
                    'getLabsByPatient.findLabs'
                );

                const total = await withDatabaseRetry(
                    () => withMongooseTimeout(
                        Lab.countDocuments(query),
                        5000,
                        'getLabsByPatient.countLabs'
                    ),
                    'getLabsByPatient.countLabs'
                );

                return {
                    data: serializeLab(labs),
                    total,
                    page: pageNum,
                    limit: pageSize,
                    pages: Math.ceil(total / pageSize),
                };
            },
            300 // 5 minute cache
        );

        res.json({
            success: true,
            ...cached,
        });
    }),

    // Get lab by ID
    getLabById: asyncHandler(async (req, res) => {
        const userId = req.user.userId;
        const { id } = req.params;
        const cacheKey = `lab:${id}:${userId}`;

        const lab = await getOrSetCache(
            cacheKey,
            async () => {
                // CRITICAL: Verify user owns this lab with retry and timeout
                return await withDatabaseRetry(
                    () => withMongooseTimeout(
                        Lab.findOne({ _id: id, createdBy: userId })
                            .select('patientId testName category doctor labName date result normalRange units status remarks photos _id createdBy')
                            .populate('patientId', 'name email')
                            .lean(),
                        10000,
                        'getLabById'
                    ),
                    'getLabById'
                );
            },
            1800 // 30 minute cache
        );

        if (!lab) {
            return res.status(404).json({ success: false, message: 'Lab not found or access denied' });
        }

        res.json({
            success: true,
            data: serializeLab(lab),
        });
    }),

    // Create new lab test
    createLab: asyncHandler(async (req, res) => {
        const userId = req.user.userId;
        const { patientId, testName, category, doctor, labName, date, result, normalRange, units, status, remarks, photos } = req.body;

        // Validate required fields
        if (!patientId || !testName || !category || !doctor || !labName || !date || !result || !normalRange || !units) {
            return res.status(400).json({ success: false, message: 'Missing required fields' });
        }

        // CRITICAL: Verify patient exists and user owns it with retry and timeout
        const patient = await withDatabaseRetry(
            () => withMongooseTimeout(
                Patient.findOne({ _id: patientId, createdBy: userId }).lean(),
                5000,
                'createLab.verifyPatient'
            ),
            'createLab.verifyPatient'
        );
        if (!patient) {
            return res.status(404).json({ success: false, message: 'Patient not found or access denied' });
        }

        // Validate photos parameter
        if (photos !== undefined && photos !== null && !Array.isArray(photos)) {
            return res.status(400).json({ 
                success: false, 
                message: 'Invalid photos: must be an array. Received: ' + typeof photos 
            });
        }

        // Validate photo count limit
        if (photos && photos.length > 10) {
            return res.status(400).json({
                success: false,
                message: 'Maximum 10 images allowed per lab test'
            });
        }

        // Validate individual photo size
        if (photos && Array.isArray(photos)) {
            for (const photo of photos) {
                if (photo.data) {
                    const sizeInMB = Buffer.byteLength(photo.data) / (1024 * 1024);
                    if (sizeInMB > 5) {
                        return res.status(400).json({
                            success: false,
                            message: `Image "${photo.filename}" is too large (${sizeInMB.toFixed(2)}MB). Maximum 5MB per image.`
                        });
                    }
                }
            }
        }

        // Process photos - Upload to Cloudinary
        const processedPhotos = [];
        
        if (photos && Array.isArray(photos)) {
            for (const photo of photos) {
                try {
                    const uploadResult = await uploadToCloudinary(photo.data, photo.filename);
                    processedPhotos.push({
                        filename: photo.filename,
                        url: uploadResult.url,
                        cloudinaryId: uploadResult.cloudinaryId,
                        uploadedAt: new Date(),
                    });
                } catch (error) {
                    logger.error('Photo upload failed', { filename: photo.filename, error: error.message });
                }
            }
        }

        // Create new lab with user ownership
        const lab = new Lab({
            patientId,
            testName,
            category,
            doctor,
            labName,
            date: new Date(date),
            result,
            normalRange,
            units,
            status: status || 'pending',
            remarks,
            photos: processedPhotos,
            createdBy: userId, // CRITICAL: Set lab ownership
        });

        await withDatabaseRetry(
            () => withMongooseTimeout(
                Promise.resolve(lab.save()),
                5000,
                'createLab.saveLab'
            ),
            'createLab.saveLab'
        );

        // Clear list cache for this patient
        await clearCacheByPattern(`labs:patient:${patientId}:${userId}:*`);

        // Return minimal response for creation (don't include photos to reduce payload)
        const responseData = {
            _id: lab._id?.toString?.() || lab._id,
            patientId: lab.patientId?.toString?.() || lab.patientId,
            testName: lab.testName,
            category: lab.category,
            doctor: lab.doctor,
            labName: lab.labName,
            date: lab.date?.toISOString?.() || lab.date,
            result: lab.result,
            normalRange: lab.normalRange,
            units: lab.units,
            status: lab.status,
            remarks: lab.remarks,
            createdBy: lab.createdBy?.toString?.() || lab.createdBy,
            photoCount: processedPhotos.length, // Include count instead of full objects
        };

        res.status(201).json({
             success: true,
             message: 'Lab test created successfully',
             data: responseData,
         });
    }),

    // Update lab test
    updateLab: asyncHandler(async (req, res) => {
        const userId = req.user.userId;
        const { id } = req.params;
        const { testName, category, doctor, labName, date, result, normalRange, units, status, remarks, photos } = req.body;

        // CRITICAL: Verify user owns this lab before updating with retry and timeout
        const existingLab = await withDatabaseRetry(
            () => withMongooseTimeout(
                Lab.findOne({ _id: id, createdBy: userId }).lean(),
                5000,
                'updateLab.verifyOwnership'
            ),
            'updateLab.verifyOwnership'
        );
        if (!existingLab) {
            return res.status(404).json({ success: false, message: 'Lab not found or access denied' });
        }

        // Validate photos parameter
        if (photos !== undefined && photos !== null && !Array.isArray(photos)) {
            return res.status(400).json({ 
                success: false, 
                message: 'Invalid photos: must be an array. Received: ' + typeof photos 
            });
        }

        // Validate photo count limit
        if (photos && photos.length > 10) {
            return res.status(400).json({
                success: false,
                message: 'Maximum 10 images allowed per lab test'
            });
        }

        // Validate individual photo size (only for new uploads)
        if (photos && Array.isArray(photos)) {
            for (const photo of photos) {
                if (photo.data && typeof photo.data === 'string') {
                    const sizeInMB = Buffer.byteLength(photo.data) / (1024 * 1024);
                    if (sizeInMB > 5) {
                        return res.status(400).json({
                            success: false,
                            message: `Image "${photo.filename}" is too large (${sizeInMB.toFixed(2)}MB). Maximum 5MB per image.`
                        });
                    }
                }
            }
        }

        // Process photos if provided - Upload new photos to Cloudinary
        let updatePhotos = undefined;
        if (photos && Array.isArray(photos)) {
            updatePhotos = [];
            
            // Process each photo
            for (const photo of photos) {
                // Validate photo object
                if (!photo || typeof photo !== 'object') {
                    continue;
                }

                // Keep existing photos from database (they have url and cloudinaryId)
                if (photo.url && photo.cloudinaryId) {
                    // Only include schema-defined fields, remove extra properties like isExisting
                    const cleanPhoto = {
                        filename: photo.filename,
                        url: photo.url,
                        cloudinaryId: photo.cloudinaryId,
                    };
                    // Only add uploadedAt if it's a valid date
                    if (photo.uploadedAt && typeof photo.uploadedAt === 'string') {
                        cleanPhoto.uploadedAt = new Date(photo.uploadedAt);
                    } else if (photo.uploadedAt instanceof Date) {
                        cleanPhoto.uploadedAt = photo.uploadedAt;
                    }
                    updatePhotos.push(cleanPhoto);
                } 
                // Upload new photos (they have base64 data)
                else if (photo.data && typeof photo.data === 'string') {
                    try {
                        const uploadResult = await uploadToCloudinary(photo.data, photo.filename);
                        updatePhotos.push({
                            filename: photo.filename,
                            url: uploadResult.url,
                            cloudinaryId: uploadResult.cloudinaryId,
                            uploadedAt: new Date(),
                        });
                    } catch (error) {
                        logger.error('Photo upload failed', { filename: photo.filename, error: error.message });
                    }
                }
            }
        }

        // Find and update lab
        const updateData = {};
        
        // Only include fields that are provided in the request
        if (testName !== undefined) updateData.testName = testName;
        if (category !== undefined) updateData.category = category;
        if (doctor !== undefined) updateData.doctor = doctor;
        if (labName !== undefined) updateData.labName = labName;
        if (date !== undefined) updateData.date = new Date(date);
        if (result !== undefined) updateData.result = result;
        if (normalRange !== undefined) updateData.normalRange = normalRange;
        if (units !== undefined) updateData.units = units;
        if (status !== undefined) updateData.status = status;
        if (remarks !== undefined) updateData.remarks = remarks;
        if (updatePhotos !== undefined) updateData.photos = updatePhotos;

        const lab = await withDatabaseRetry(
            () => withMongooseTimeout(
                Lab.findByIdAndUpdate(
                    id,
                    updateData,
                    { new: true, runValidators: true }
                )
                .select('patientId testName category doctor labName date result normalRange units status remarks photos _id createdBy')
                .lean(),
                10000,
                'updateLab.update'
            ),
            'updateLab.update'
        );

        // Clear caches
        await deleteCache(`lab:${id}:${userId}`);
        await clearCacheByPattern(`labs:patient:${existingLab.patientId}:${userId}:*`);

        // Return minimal response for update (exclude photos array to reduce payload)
        const responseData = {
            _id: lab._id?.toString?.() || lab._id,
            patientId: lab.patientId?.toString?.() || lab.patientId,
            testName: lab.testName,
            category: lab.category,
            doctor: lab.doctor,
            labName: lab.labName,
            date: lab.date?.toISOString?.() || lab.date,
            result: lab.result,
            normalRange: lab.normalRange,
            units: lab.units,
            status: lab.status,
            remarks: lab.remarks,
            createdBy: lab.createdBy?.toString?.() || lab.createdBy,
            photoCount: lab.photos?.length || 0, // Include count instead of full objects
        };

        res.json({
            success: true,
            message: 'Lab test updated successfully',
            data: responseData,
        });
    }),

    // Delete lab test
    deleteLab: asyncHandler(async (req, res) => {
        const userId = req.user.userId;
        const { id } = req.params;

        // CRITICAL: Verify user owns this lab before deleting with retry and timeout
        const lab = await withDatabaseRetry(
            () => withMongooseTimeout(
                Lab.findOne({ _id: id, createdBy: userId }).lean(),
                5000,
                'deleteLab.verifyOwnership'
            ),
            'deleteLab.verifyOwnership'
        );
        if (!lab) {
            return res.status(404).json({ success: false, message: 'Lab not found or access denied' });
        }

        // Delete photos from Cloudinary
        if (lab.photos && Array.isArray(lab.photos)) {
            for (const photo of lab.photos) {
                if (photo.cloudinaryId) {
                    try {
                        await deleteFromCloudinary(photo.cloudinaryId);
                    } catch (error) {
                        logger.error('Photo deletion failed', { cloudinaryId: photo.cloudinaryId, error: error.message });
                    }
                }
            }
        }

        await withDatabaseRetry(
            () => withMongooseTimeout(
                Lab.findByIdAndDelete(id),
                5000,
                'deleteLab.delete'
            ),
            'deleteLab.delete'
        );

        // Clear caches
        await deleteCache(`lab:${id}:${userId}`);
        await clearCacheByPattern(`labs:patient:${lab.patientId}:${userId}:*`);

        res.json({ success: true, message: 'Lab test deleted successfully', data: serializeLab(lab) });
    }),

    // Get lab statistics for a patient
    getLabStats: asyncHandler(async (req, res) => {
        const userId = req.user.userId;
        const { patientId } = req.params;
        const cacheKey = `labs:stats:${patientId}:${userId}`;

        // CRITICAL: Verify patient exists and user owns it with retry and timeout
        const patient = await withDatabaseRetry(
            () => withMongooseTimeout(
                Patient.findOne({ _id: patientId, createdBy: userId }).lean(),
                5000,
                'getLabStats.verifyPatient'
            ),
            'getLabStats.verifyPatient'
        );
        if (!patient) {
            return res.status(404).json({ success: false, message: 'Patient not found or access denied' });
        }

        const stats = await getOrSetCache(
            cacheKey,
            async () => {
                const result = await withDatabaseRetry(
                    () => withMongooseTimeout(
                        Lab.aggregate([
                    { $match: { patientId: new mongoose.Types.ObjectId(patientId), createdBy: new mongoose.Types.ObjectId(userId) } },
                    {
                        $group: {
                            _id: null,
                            totalTests: { $sum: 1 },
                            completedTests: {
                                $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
                            },
                            pendingTests: {
                                $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] },
                            },
                            categoryCounts: {
                                $push: {
                                    category: '$category',
                                    count: 1,
                                },
                            },
                        },
                    },
                ]),
                        15000,
                        'getLabStats.aggregate'
                    ),
                    'getLabStats.aggregate'
                );

                return result[0] || { totalTests: 0, completedTests: 0, pendingTests: 0 };
            },
            300 // 5 minute cache
        );

        res.json({
            success: true,
            data: stats,
        });
    }),

    // Get labs by category
    getLabsByCategory: asyncHandler(async (req, res) => {
        const userId = req.user.userId;
        const { patientId, category } = req.params;
        const { page = 1, limit = 20 } = req.query;

        // Validate pagination parameters
        const pageNum = Math.max(1, parseInt(page) || 1);
        const pageSize = Math.min(parseInt(limit) || 20, 100); // Cap at 100 for performance
        const skip = (pageNum - 1) * pageSize;

        // CRITICAL: Verify patient exists and user owns it with retry and timeout
        const patient = await withDatabaseRetry(
            () => withMongooseTimeout(
                Patient.findOne({ _id: patientId, createdBy: userId }).lean(),
                5000,
                'getLabsByCategory.verifyPatient'
            ),
            'getLabsByCategory.verifyPatient'
        );
        if (!patient) {
            return res.status(404).json({ success: false, message: 'Patient not found or access denied' });
        }

        // Generate cache key
        const cacheKey = `labs:patient:${patientId}:${userId}:category:${category}:${pageNum}:${pageSize}`;

        // Try to get from cache
        const cached = await getOrSetCache(
            cacheKey,
            async () => {
                const labs = await withDatabaseRetry(
                    () => withMongooseTimeout(
                        Lab.find({ patientId, category, createdBy: userId })
                            .select('patientId testName category doctor labName date result normalRange units status remarks _id createdBy')
                            .sort({ date: -1 })
                            .skip(skip)
                            .limit(pageSize)
                            .lean(),
                        10000,
                        'getLabsByCategory.findLabs'
                    ),
                    'getLabsByCategory.findLabs'
                );

                const total = await withDatabaseRetry(
                    () => withMongooseTimeout(
                        Lab.countDocuments({ patientId, category, createdBy: userId }),
                        5000,
                        'getLabsByCategory.countLabs'
                    ),
                    'getLabsByCategory.countLabs'
                );

                return {
                    data: serializeLab(labs),
                    total,
                    page: pageNum,
                    limit: pageSize,
                    pages: Math.ceil(total / pageSize),
                };
            },
            300 // 5 minute cache
        );

        res.json({
            success: true,
            ...cached,
        });
    }),
};

export default labController;
