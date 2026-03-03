import Patient from '../models/patients/patient.js';
import Medication from '../models/patients/Medication.js';
import Address from '../models/patients/Address.js';
import Allergy from '../models/patients/Allergy.js';
import EmergencyContact from '../models/patients/emergencyContact.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { getOrSetCache, deleteCache, clearCacheByPattern } from '../utils/cacheMemory.js';
import { withDatabaseRetry } from '../utils/retryHandler.js';
import { withMongooseTimeout } from '../utils/queryTimeout.js';

// Helper function to serialize MongoDB documents for JSON response (full data)
const serializePatient = (patient) => {
    if (!patient) return patient;

    // Handle allergies - could be array of strings or objects
    let allergies = [];
    if (Array.isArray(patient.allergies)) {
        allergies = patient.allergies.map(a => {
            if (typeof a === 'string') {
                return a;
            } else if (a && a.name) {
                return a;
            }
            return a;
        });
    }

    return {
        ...patient,
        _id: patient._id?.toString ? patient._id.toString() : String(patient._id),
        lastCheckup: patient.lastCheckup ? new Date(patient.lastCheckup).toISOString() : null,
        joinDate: patient.joinDate ? new Date(patient.joinDate).toISOString().split('T')[0] : null,
        relievedDate: patient.relievedDate ? new Date(patient.relievedDate).toISOString().split('T')[0] : null,
        createdAt: patient.createdAt ? new Date(patient.createdAt).toISOString() : null,
        updatedAt: patient.updatedAt ? new Date(patient.updatedAt).toISOString() : null,
        address: patient.address ? {
            ...patient.address,
            _id: patient.address._id?.toString ? patient.address._id.toString() : String(patient.address._id),
            createdAt: patient.address.createdAt ? new Date(patient.address.createdAt).toISOString() : null,
            updatedAt: patient.address.updatedAt ? new Date(patient.address.updatedAt).toISOString() : null,
        } : null,
        allergies: allergies,
        emergencyContact: patient.emergencyContact ? {
            ...patient.emergencyContact,
            _id: patient.emergencyContact._id?.toString ? patient.emergencyContact._id.toString() : String(patient.emergencyContact._id),
            createdAt: patient.emergencyContact.createdAt ? new Date(patient.emergencyContact.createdAt).toISOString() : null,
            updatedAt: patient.emergencyContact.updatedAt ? new Date(patient.emergencyContact.updatedAt).toISOString() : null,
        } : null,
    };
};

// Helper function for list API (minimal data)
const serializePatientList = (patient) => {
    if (!patient) return patient;

    return {
        _id: patient._id?.toString ? patient._id.toString() : String(patient._id),
        name: patient.name,
        email: patient.email,
        phone: patient.phone,
        condition: patient.condition,
        risk: patient.risk,
        status: patient.status || 'active',
        lastCheckup: patient.lastCheckup ? new Date(patient.lastCheckup).toISOString() : null,
        joinDate: patient.joinDate ? new Date(patient.joinDate).toISOString().split('T')[0] : null,
        relievedDate: patient.relievedDate ? new Date(patient.relievedDate).toISOString().split('T')[0] : null,
        city: patient.address?.city || 'N/A',
        state: patient.address?.state || 'N/A',
    };
};

// Get all patients
const getAllPatients = asyncHandler(async (req, res) => {
    const { search, searchTerm, filterStatus, status, page = 1, limit = 20 } = req.query;
    const userId = req.user.userId; // Get logged-in user

    // Validate pagination parameters
    const pageNum = Math.max(1, parseInt(page) || 1);
    const pageSize = Math.min(parseInt(limit) || 20, 100); // Cap at 100 for performance
    const skip = (pageNum - 1) * pageSize;

    // Validate page number to prevent abuse
    if (pageNum > 10000) {
        return res.status(400).json({
            success: false,
            message: 'Page number too large. Maximum 10000 pages allowed.',
        });
    }

    // Build query - CRITICAL: Filter by user ownership
    let query = { createdBy: userId };

    // Support both 'search' (from frontend) and 'searchTerm' parameter names
    const searchQuery = search || searchTerm;
    
    // Use regex search like employees do for consistency
    if (searchQuery && searchQuery.trim().length > 0) {
        query.$or = [
            { name: { $regex: searchQuery.trim(), $options: 'i' } },
            { email: { $regex: searchQuery.trim(), $options: 'i' } },
            { phone: { $regex: searchQuery.trim(), $options: 'i' } },
            { condition: { $regex: searchQuery.trim(), $options: 'i' } },
        ];
    }

    // Handle status filter - prefer filterStatus over status parameter
    const statusValue = filterStatus || status;
    if (statusValue && statusValue !== 'all') {
        query.status = statusValue;
    }

    // Generate optimized cache key
    const statusKey = statusValue || 'all';
    const searchKey = searchQuery ? `search:${searchQuery.trim()}` : 'all';
    const cacheKey = `patients:list:${userId}:${statusKey}:${searchKey}:${pageNum}:${pageSize}`;

    // Determine cache duration based on filters
    const cacheDuration = searchQuery ? 300 : 600; // 5 min for search, 10 min for list

    // Try to get from cache
    const cached = await getOrSetCache(
        cacheKey,
        async () => {
            // Wrap database queries with retry logic and timeout
            const patients = await withDatabaseRetry(
                () => withMongooseTimeout(
                    Patient.find(query)
                        .select('name email phone condition risk lastCheckup joinDate relievedDate status _id address')
                        .populate('address', 'city state')
                        .sort({ createdAt: -1 })
                        .skip(skip)
                        .limit(pageSize)
                        .lean(),
                    10000,
                    'getAllPatients.findPatients'
                ),
                'getAllPatients.findPatients'
            );

            const total = await withDatabaseRetry(
                () => withMongooseTimeout(
                    Patient.countDocuments(query),
                    5000,
                    'getAllPatients.countDocuments'
                ),
                'getAllPatients.countDocuments'
            );

            const totalPages = Math.ceil(total / pageSize);

            return {
                count: patients.length,
                total,
                page: pageNum,
                pages: totalPages,
                hasMore: pageNum < totalPages,
                nextPage: pageNum < totalPages ? pageNum + 1 : null,
                prevPage: pageNum > 1 ? pageNum - 1 : null,
                data: patients.map(serializePatientList),
            };
        },
        cacheDuration
    );

    res.status(200).json({
        success: true,
        ...cached,
    });
});

// Get single patient by ID
const getPatientById = asyncHandler(async (req, res) => {
    const userId = req.user.userId;
    const patientId = req.params.id;
    const cacheKey = `patient:${patientId}:${userId}`;

    const patient = await getOrSetCache(
        cacheKey,
        async () => {
            return await withDatabaseRetry(
                () => withMongooseTimeout(
                    Patient.findOne({ _id: patientId, createdBy: userId })
                        .populate('address')
                        .populate('allergies')
                        .populate('emergencyContact')
                        .lean(),
                    10000,
                    'getPatientById'
                ),
                'getPatientById'
            );
        },
        1800 // 30 minute cache
    );

    if (!patient) {
        return res.status(404).json({ success: false, message: 'Patient not found or access denied' });
    }

    res.status(200).json({ success: true, data: serializePatient(patient) });
});

// Create new patient
const createPatient = asyncHandler(async (req, res) => {
    const userId = req.user.userId; // Get logged-in user
    const {
        name,
        age,
        email,
        phone,
        condition,
        risk,
        status,
        address,
        bloodType,
        healthScore,
        lastCheckup,
        joinDate,
        relievedDate,
        allergies,
        notes,
        emergencyContact,
    } = req.body;

    // Validate required fields
    if (!name || !age || !email || !phone || !condition) {
        return res.status(400).json({ success: false, message: 'Please provide all required fields' });
    }

    // Use findOne with lean for checking existence (faster) + retry + timeout
    const existingPatient = await withDatabaseRetry(
        () => withMongooseTimeout(
            Patient.findOne({ email }).lean(),
            5000,
            'createPatient.checkDuplicate'
        ),
        'createPatient.checkDuplicate'
    );
    if (existingPatient) {
        return res.status(400).json({ success: false, message: 'Patient already exists' });
    }

    const patient = new Patient({
        name,
        age: parseInt(age),
        email,
        phone,
        condition,
        risk: risk || 'Medium',
        status: status || 'active',
        bloodType,
        healthScore: healthScore ? parseInt(healthScore) : 5,
        lastCheckup: lastCheckup ? new Date(lastCheckup) : null,
        joinDate: joinDate ? new Date(joinDate) : null,
        relievedDate: relievedDate ? new Date(relievedDate) : null,
        notes,
        createdBy: userId, // CRITICAL: Set patient ownership
    });

    if (address) {
        const newAddress = new Address(address);
        await newAddress.save();
        patient.address = newAddress._id;
    }

    if (allergies?.length > 0) {
        const allergyList = Array.isArray(allergies) ? allergies : [allergies];
        const createdAllergies = await Allergy.insertMany(
            allergyList.map((a) => ({ patient: patient._id, name: a }))
        );
        patient.allergies = createdAllergies.map((a) => a._id);
    }

    if (emergencyContact) {
        const newContact = new EmergencyContact({ ...emergencyContact, patient: patient._id });
        await newContact.save();
        patient.emergencyContact = newContact._id;
    }

    await patient.save();

    // Clear cache for patient lists
    await clearCacheByPattern('patients:list:*');

    // Fetch created patient with populated references and convert to plain object
    const createdPatient = await withDatabaseRetry(
        () => withMongooseTimeout(
            Patient.findById(patient._id)
                .populate('address')
                .populate('allergies')
                .populate('emergencyContact')
                .lean(),
            10000,
            'createPatient.fetchCreated'
        ),
        'createPatient.fetchCreated'
    );

    res.status(201).json({
        success: true,
        message: 'Patient created successfully',
        data: serializePatient(createdPatient),
    });
});

// Update patient
const updatePatient = asyncHandler(async (req, res) => {
    const userId = req.user.userId;
    const { id } = req.params;
    const updates = req.body;

    // CRITICAL: Verify ownership before update with retry and timeout
    const patient = await withDatabaseRetry(
        () => withMongooseTimeout(
            Patient.findOne({ _id: id, createdBy: userId }),
            5000,
            'updatePatient.verifyOwnership'
        ),
        'updatePatient.verifyOwnership'
    );
    if (!patient) {
        return res.status(403).json({ success: false, message: 'Access denied: Cannot update this patient' });
    }

    // Convert date strings to Date objects
    if (updates.lastCheckup) {
        updates.lastCheckup = new Date(updates.lastCheckup);
    }
    if (updates.joinDate) {
        updates.joinDate = new Date(updates.joinDate);
    }
    if (updates.relievedDate) {
        updates.relievedDate = new Date(updates.relievedDate);
    } else if (updates.relievedDate === null || updates.relievedDate === '') {
        updates.relievedDate = null;
    }

    // Handle nested address object
    if (updates.address && typeof updates.address === 'object' && !updates.address._id) {
        try {
            const addressData = {
                street: updates.address.street,
                city: updates.address.city,
                state: updates.address.state,
                postalCode: updates.address.postalCode,
                country: updates.address.country,
            };

            if (patient.address) {
                // Update existing address
                await Address.findByIdAndUpdate(patient.address, addressData, { new: true, runValidators: true });
            } else {
                // Create new address
                const newAddress = new Address(addressData);
                await newAddress.save();
                updates.address = newAddress._id;
            }
        } catch (addressError) {
            console.error('Address update error:', addressError);
            return res.status(400).json({ success: false, message: `Invalid address: ${addressError.message}` });
        }
        // Remove address from updates after handling separately
        delete updates.address;
    }

    // Handle nested emergencyContact object
    if (updates.emergencyContact && typeof updates.emergencyContact === 'object' && !updates.emergencyContact._id) {
        try {
            const contactData = {
                name: updates.emergencyContact.name,
                relationship: updates.emergencyContact.relationship,
                phone: updates.emergencyContact.phone,
            };

            if (patient.emergencyContact) {
                // Update existing contact
                await EmergencyContact.findByIdAndUpdate(patient.emergencyContact, contactData, { new: true, runValidators: true });
            } else {
                // Create new contact
                const newContact = new EmergencyContact({ ...contactData, patient: id });
                await newContact.save();
                updates.emergencyContact = newContact._id;
            }
        } catch (contactError) {
            console.error('EmergencyContact update error:', contactError);
            return res.status(400).json({ success: false, message: `Invalid emergency contact: ${contactError.message}` });
        }
        // Remove emergencyContact from updates after handling separately
        delete updates.emergencyContact;
    }

    // Update allergies if provided
    if (Array.isArray(updates.allergies) && updates.allergies.length > 0) {
        try {
            // Filter to only string values (allergy names)
            const allergyNames = updates.allergies.filter(a => typeof a === 'string' && a.trim().length > 0);

            // Remove old allergies
            if (patient.allergies && patient.allergies.length > 0) {
                await Allergy.deleteMany({ _id: { $in: patient.allergies } });
            }

            // Create new allergies
            if (allergyNames.length > 0) {
                const allergyList = allergyNames.map(name => ({ patient: id, name: name.trim() }));
                const createdAllergies = await Allergy.insertMany(allergyList);
                updates.allergies = createdAllergies.map(a => a._id);
            } else {
                updates.allergies = [];
            }
        } catch (allergyError) {
            console.error('Allergy update error:', allergyError);
            return res.status(400).json({ success: false, message: `Invalid allergies: ${allergyError.message}` });
        }
    } else {
        // If allergies is empty array, just set it
        updates.allergies = [];
    }

    // Fetch updated patient directly from update query to avoid double fetch with retry and timeout
    const updatedPatient = await withDatabaseRetry(
        () => withMongooseTimeout(
            Patient.findByIdAndUpdate(id, updates, {
                new: true,
                runValidators: true,
            })
                .populate('address')
                .populate('allergies')
                .populate('emergencyContact')
                .lean(),
            10000,
            'updatePatient.update'
        ),
        'updatePatient.update'
    );

    // Clear both specific and list caches
    // Clear cache for this specific patient (include userId in the key)
    await deleteCache(`patient:${id}:${userId}`);
    // CRITICAL: Only clear cache for this user, not all users
    await clearCacheByPattern(`patients:list:${userId}:*`);

    res.status(200).json({
        success: true,
        message: 'Patient updated successfully',
        data: serializePatient(updatedPatient),
    });
});

// Delete patient
const deletePatient = asyncHandler(async (req, res) => {
    const userId = req.user.userId;
    const { id } = req.params;

    // CRITICAL: Verify ownership before delete with retry and timeout
    const patient = await withDatabaseRetry(
        () => withMongooseTimeout(
            Patient.findOne({ _id: id, createdBy: userId }),
            5000,
            'deletePatient.verifyOwnership'
        ),
        'deletePatient.verifyOwnership'
    );
    if (!patient) {
        return res.status(403).json({ success: false, message: 'Access denied: Cannot delete this patient' });
    }

    await withDatabaseRetry(
        () => withMongooseTimeout(
            Patient.findByIdAndDelete(id),
            5000,
            'deletePatient.delete'
        ),
        'deletePatient.delete'
    );

    // Clear caches
    await deleteCache(`patient:${id}:${userId}`);
    // CRITICAL: Only clear cache for this user, not all users
    await clearCacheByPattern(`patients:list:${userId}:*`);

    res.status(200).json({
        success: true,
        message: 'Patient deleted successfully',
    });
});

// Add medication to patient
const addMedication = asyncHandler(async (req, res) => {
    const userId = req.user.userId;
    const { id } = req.params;
    const { name, dosage, frequency, startDate, endDate } = req.body;

    // CRITICAL: Verify ownership before adding medication with retry and timeout
    const patient = await withDatabaseRetry(
        () => withMongooseTimeout(
            Patient.findOne({ _id: id, createdBy: userId }),
            5000,
            'addMedication.verifyOwnership'
        ),
        'addMedication.verifyOwnership'
    );

    if (!patient) {
        return res.status(403).json({ success: false, message: 'Access denied: Cannot add medication to this patient' });
    }

    const medication = new Medication({
        patient: id,
        name,
        dosage,
        frequency,
        startDate,
        endDate,
    });

    await withDatabaseRetry(
        () => withMongooseTimeout(
            Promise.resolve(medication.save()),
            5000,
            'addMedication.saveMedication'
        ),
        'addMedication.saveMedication'
    );

    patient.medications.push(medication._id);
    await withDatabaseRetry(
        () => withMongooseTimeout(
            Promise.resolve(patient.save()),
            5000,
            'addMedication.updatePatient'
        ),
        'addMedication.updatePatient'
    );

    // Clear cache for this patient
    await deleteCache(`patient:${id}:${userId}`);

    res.status(200).json({
        success: true,
        message: 'Medication added successfully',
        data: medication,
    });
});

// Get patient statistics
const getPatientStats = asyncHandler(async (req, res) => {
    const userId = req.user.userId; // CRITICAL: Filter by user ownership
    const cacheKey = `patient:stats:${userId}`; // CRITICAL: Per-user cache key

    const stats = await getOrSetCache(
        cacheKey,
        async () => {
            // Use $facet to get all stats in a single aggregation pass with retry and timeout
            const result = await withDatabaseRetry(
                () => withMongooseTimeout(
                    Patient.aggregate([
                {
                    $facet: {
                        summary: [
                            {
                                $group: {
                                    _id: null,
                                    totalPatients: { $sum: 1 },
                                    activePatients: {
                                        $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] },
                                    },
                                    inactivePatients: {
                                        $sum: { $cond: [{ $eq: ['$status', 'inactive'] }, 1, 0] },
                                    },
                                    dischargedPatients: {
                                        $sum: { $cond: [{ $eq: ['$status', 'discharged'] }, 1, 0] },
                                    },
                                },
                            },
                        ],
                        riskData: [
                            { $group: { _id: '$risk', count: { $sum: 1 } } },
                            { $sort: { _id: 1 } },
                        ],
                        conditionData: [
                            { $group: { _id: '$condition', count: { $sum: 1 } } },
                            { $sort: { count: -1 } },
                        ],
                        healthScoreData: [
                            {
                                $group: {
                                    _id: null,
                                    avgHealthScore: { $avg: '$healthScore' },
                                    minHealthScore: { $min: '$healthScore' },
                                    maxHealthScore: { $max: '$healthScore' },
                                },
                            },
                        ],
                    },
                },
            ]),
                    15000,
                    'getPatientStats.aggregate'
                ),
                'getPatientStats.aggregate'
            );

            const totals = result[0]?.summary[0] || {
                totalPatients: 0,
                activePatients: 0,
                inactivePatients: 0,
                dischargedPatients: 0,
            };

            const riskData = result[0]?.riskData || [];
            const conditionData = result[0]?.conditionData || [];
            const healthScoreData = result[0]?.healthScoreData[0] || {
                avgHealthScore: 0,
                minHealthScore: 0,
                maxHealthScore: 0,
            };

            // Build risk distribution with all risk levels
            const riskDistribution = {
                low: riskData.find((r) => r._id === 'Low')?.count || 0,
                medium: riskData.find((r) => r._id === 'Medium')?.count || 0,
                high: riskData.find((r) => r._id === 'High')?.count || 0,
                critical: riskData.find((r) => r._id === 'Critical')?.count || 0,
            };

            // Build condition distribution
            const conditionDistribution = {};
            conditionData.forEach((cond) => {
                if (cond._id) {
                    conditionDistribution[cond._id.toLowerCase().replace(/\s+/g, '_')] = cond.count;
                }
            });

            return {
                timestamp: new Date().toISOString(),
                summary: {
                    totalPatients: totals.totalPatients,
                    activePatients: totals.activePatients,
                    inactivePatients: totals.inactivePatients,
                    dischargedPatients: totals.dischargedPatients,
                },
                riskDistribution,
                conditionDistribution,
                healthScores: {
                    average: Math.round(healthScoreData.avgHealthScore * 100) / 100,
                    minimum: healthScoreData.minHealthScore,
                    maximum: healthScoreData.maxHealthScore,
                },
            };
        },
        300 // 5 minute cache per user
    );

    res.status(200).json({
        success: true,
        data: stats,
    });
});

export default { getAllPatients, getPatientById, createPatient, updatePatient, deletePatient, addMedication, getPatientStats };
