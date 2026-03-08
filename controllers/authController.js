import User from '../models/User.js';
import jwt from 'jsonwebtoken';
import { asyncHandler } from '../middleware/errorHandler.js';
import { setCache, getCache, deleteCache } from '../utils/cacheMemory.js';
import logger from '../utils/logger.js';
import { withDatabaseRetry } from '../utils/retryHandler.js';
import { withMongooseTimeout } from '../utils/queryTimeout.js';

// Generate Access Token (1 day)
const generateAccessToken = (userId, role) => {
  return jwt.sign(
    { 
      userId: userId.toString(), 
      role,
      type: 'access'
    }, 
    process.env.JWT_SECRET || 'your-secret-key', 
    {
      expiresIn: '1d', // 1 day access token
    }
  );
};

// Generate Refresh Token (1 year)
const generateRefreshToken = (userId) => {
  return jwt.sign(
    { 
      userId: userId.toString(),
      type: 'refresh'
    }, 
    process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'your-refresh-secret-key', 
    {
      expiresIn: '365d', // 1 year refresh token
    }
  );
};

// Generate both tokens
const generateTokens = (userId, role) => {
  const accessToken = generateAccessToken(userId, role);
  const refreshToken = generateRefreshToken(userId);
  return { accessToken, refreshToken };
};

// Register user - OPTIMIZED
const register = asyncHandler(async (req, res) => {
  const { name, email, password, role, specialty, licenseNumber, phone, department } = req.body;

  // Validate required fields
  if (!name || !email || !password) {
    return res.status(400).json({
      success: false,
      message: 'Please provide all required fields',
    });
  }

  // Check if user already exists - use .lean() for faster check with retry and timeout
  const existingUser = await withDatabaseRetry(
    () => withMongooseTimeout(
      User.findOne({ email }).lean(),
      5000,
      'register.checkDuplicate'
    ),
    'register.checkDuplicate'
  );
  if (existingUser) {
    return res.status(400).json({
      success: false,
      message: 'Email already in use',
    });
  }

  const user = new User({
    name,
    email,
    password,
    role: role || 'doctor',
    specialty,
    licenseNumber,
    phone,
    department,
  });

  await withDatabaseRetry(
    () => withMongooseTimeout(
      Promise.resolve(user.save()),
      5000,
      'register.saveUser'
    ),
    'register.saveUser'
  );

  // Generate both access and refresh tokens
  const { accessToken, refreshToken } = generateTokens(user._id, user.role);

  // Cache refresh token for quick validation (1 year)
  const userIdString = user._id.toString();
  setCache(`refresh:${userIdString}`, { token: refreshToken, email }, 365 * 24 * 60 * 60);
  logger.debug('Refresh token cached', { userId: userIdString, key: `refresh:${userIdString}` });

  res.status(201).json({
    success: true,
    message: 'User registered successfully',
    accessToken,
    refreshToken,
    expiresIn: 86400, // 1 day in seconds
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
  });
});

// Login user - OPTIMIZED
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  // Validate required fields
  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: 'Please provide email and password',
    });
  }

  // Check if user exists with retry and timeout
  const user = await withDatabaseRetry(
    () => withMongooseTimeout(
      User.findOne({ email }),
      5000,
      'login.findUser'
    ),
    'login.findUser'
  );
  if (!user) {
    return res.status(401).json({
      success: false,
      message: 'Invalid credentials',
    });
  }

  // Check password
  const isPasswordValid = await user.matchPassword(password);
  if (!isPasswordValid) {
    return res.status(401).json({
      success: false,
      message: 'Invalid credentials',
    });
  }

  // Update last login with retry and timeout
  user.lastLogin = new Date();
  await withDatabaseRetry(
    () => withMongooseTimeout(
      Promise.resolve(user.save()),
      5000,
      'login.updateLastLogin'
    ),
    'login.updateLastLogin'
  );

  // Generate both tokens
  const { accessToken, refreshToken } = generateTokens(user._id, user.role);

  // Cache refresh token for quick validation (1 year)
  const userIdString = user._id.toString();
  setCache(`refresh:${userIdString}`, { token: refreshToken, email }, 365 * 24 * 60 * 60);
  logger.debug('Refresh token cached', { userId: userIdString, key: `refresh:${userIdString}` });

  res.status(200).json({
    success: true,
    message: 'Login successful',
    accessToken,
    refreshToken,
    expiresIn: 86400, // 1 day in seconds
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      specialty: user.specialty,
    },
  });
});

// Get current user
const getCurrentUser = asyncHandler(async (req, res) => {
  const user = await withDatabaseRetry(
    () => withMongooseTimeout(
      User.findById(req.user.userId),
      5000,
      'getCurrentUser'
    ),
    'getCurrentUser'
  );

  if (!user) {
    return res.status(404).json({
      success: false,
      message: 'User not found',
    });
  }

  res.status(200).json({
    success: true,
    data: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      specialty: user.specialty,
      phone: user.phone,
      department: user.department,
    },
  });
});

// Update user profile
const updateProfile = asyncHandler(async (req, res) => {
  const { name, phone, specialty, department, profileImage } = req.body;
  const userId = req.user.userId;

  const user = await withDatabaseRetry(
    () => withMongooseTimeout(
      User.findByIdAndUpdate(
        userId,
        {
          name: name || undefined,
          phone: phone || undefined,
          specialty: specialty || undefined,
          department: department || undefined,
          profileImage: profileImage || undefined,
        },
        { new: true, runValidators: true }
      ),
      5000,
      'updateProfile'
    ),
    'updateProfile'
  );

  if (!user) {
    return res.status(404).json({
      success: false,
      message: 'User not found',
    });
  }

  res.status(200).json({
    success: true,
    message: 'Profile updated successfully',
    data: user,
  });
});

// Change password
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const userId = req.user.userId;

  // Validate required fields
  if (!currentPassword || !newPassword) {
    return res.status(400).json({
      success: false,
      message: 'Please provide current and new password',
    });
  }

  const user = await withDatabaseRetry(
    () => withMongooseTimeout(
      User.findById(userId),
      5000,
      'changePassword.findUser'
    ),
    'changePassword.findUser'
  );

  if (!user) {
    return res.status(404).json({
      success: false,
      message: 'User not found',
    });
  }

  // Check current password
  const isPasswordValid = await user.matchPassword(currentPassword);
  if (!isPasswordValid) {
    return res.status(401).json({
      success: false,
      message: 'Current password is incorrect',
    });
  }

  // Update password with retry and timeout
  user.password = newPassword;
  await withDatabaseRetry(
    () => withMongooseTimeout(
      Promise.resolve(user.save()),
      5000,
      'changePassword.updatePassword'
    ),
    'changePassword.updatePassword'
  );

  res.status(200).json({
    success: true,
    message: 'Password changed successfully',
  });
});

// Refresh Access Token - OPTIMIZED
const refreshAccessToken = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;

  // Validate refresh token provided
  if (!refreshToken) {
    return res.status(400).json({
      success: false,
      message: 'Refresh token is required',
    });
  }

  try {
    // Verify refresh token signature and expiry
    const decoded = jwt.verify(
      refreshToken, 
      process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'your-refresh-secret-key'
    );

    // Verify it's a refresh token
    if (decoded.type !== 'refresh') {
      return res.status(401).json({
        success: false,
        message: 'Invalid token type',
      });
    }

    // Get user for role information with retry and timeout
    const user = await withDatabaseRetry(
      () => withMongooseTimeout(
        User.findById(decoded.userId).select('role email').lean(),
        5000,
        'refreshAccessToken.getUser'
      ),
      'refreshAccessToken.getUser'
    );
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Generate new access token
    const accessToken = generateAccessToken(decoded.userId, user.role);

    res.status(200).json({
      success: true,
      message: 'Access token refreshed successfully',
      accessToken,
      expiresIn: 86400, // 1 day in seconds (matches generateAccessToken)
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Refresh token has expired',
      });
    }

    logger.error('Refresh token error', { error: error.message });
    res.status(401).json({
      success: false,
      message: 'Invalid refresh token',
    });
  }
});

// Logout - OPTIMIZED
const logout = asyncHandler(async (req, res) => {
  const userId = req.user?.userId;

  if (userId) {
    // Clear cached refresh token
    deleteCache(`refresh:${userId}`);
    logger.debug('User logged out', { userId });
  }

  res.status(200).json({
    success: true,
    message: 'Logout successful',
  });
});

export default { register, login, getCurrentUser, updateProfile, changePassword, refreshAccessToken, logout };
