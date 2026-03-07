/**
 * OPTIMIZED PRODUCTION SERVER
 * 
 * Pure Node.js Performance Optimizations:
 * 1. In-memory caching (no external dependencies)
 * 2. Compression middleware (gzip)
 * 3. Connection pooling for MongoDB
 * 4. Rate limiting to prevent abuse
 * 5. Database indexing for fast queries
 * 6. Query optimization (.lean(), .select(), .limit())
 * 7. Proper error handling and logging
 * 8. Security headers (helmet)
 * 9. Request timeout handling
 * 10. Graceful shutdown
 */

// ⚠️ CRITICAL: Load environment variables BEFORE any other imports
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, '.env');
('📁 Loading .env from:', envPath);

const result = dotenv.config({ path: envPath });
if (result.error) {
    console.error('❌ Error loading .env file:', result.error.message);
} else {
    ('✅ .env file loaded successfully');
}

// ⚠️ CRITICAL: Verify environment variables loaded before proceeding
('\n📋 Environment Variables Verification:');
('PORT:', process.env.PORT || '5000');
('NODE_ENV:', process.env.NODE_ENV || 'development');
('MONGODB_URI:', process.env.MONGODB_URI ? '✅ Set' : '❌ NOT SET');
('CLOUDINARY_CLOUD_NAME:', process.env.CLOUDINARY_CLOUD_NAME ? '✅ Set' : '❌ NOT SET');
('CLOUDINARY_API_KEY:', process.env.CLOUDINARY_API_KEY ? '✅ Set' : '❌ NOT SET');
('CLOUDINARY_API_SECRET:', process.env.CLOUDINARY_API_SECRET ? '✅ Set' : '❌ NOT SET');
('JWT_SECRET:', process.env.JWT_SECRET ? '✅ Set' : '❌ NOT SET');
('---\n');

import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';

// Import utilities and middleware
import logger from './utils/logger.js';
import { startCacheCleanup, logCacheMemory } from './utils/cacheMemory.js';
import { errorHandler } from './middleware/errorHandler.js';
import { responseTime, sanitizeResponse } from './middleware/responseFormatter.js';
import { configureCloudinary } from './utils/cloudinary.js';

// ⚠️ CRITICAL: Configure Cloudinary NOW - after dotenv.config() but before routes
configureCloudinary();

// Import routes (after dotenv.config() and Cloudinary config)
import patientRoutes from './routes/patients.js';
import authRoutes from './routes/auth.js';
import labRoutes from './routes/labs.js';
import employeeRoutes from './routes/employees.js';
import invoiceRoutes from './routes/invoices.js';
import roomRoutes from './routes/rooms.js';
import appointmentRoutes from './routes/appointments.js';
import medicineRoutes from './routes/medicines.js';
import leaveRoutes from './routes/leaves.js';

const PORT = process.env.PORT || 5000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// Cache CORS allowlist parsing - do once at startup instead of per-request
const ALLOWED_ORIGINS_LIST = NODE_ENV === 'production'
    ? (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',')
    : null;

const app = express();

// ==================== SECURITY HEADERS ====================
// Helmet sets various HTTP headers for security
app.use(
    helmet({
        contentSecurityPolicy: false,
        frameguard: { action: 'deny' },
        xssFilter: true,
        noSniff: true,
    })
);

// ==================== COMPRESSION ====================
// Enable gzip compression for responses
// Reduces payload size by 70-90%
app.use(
    compression({
        level: 6, // Balance between compression ratio and speed (1-9, default 6)
        threshold: 1000, // Only compress responses larger than 1KB
        filter: (req, res) => {
            // Don't compress these types
            if (req.headers['x-no-compression']) {
                return false;
            }
            return compression.filter(req, res);
        },
        type: ['application/json', 'text/html', 'text/css', 'text/javascript', 'application/javascript'],
    })
);

// ==================== CORS ====================
// Allow all origins in development, restrict in production
app.use(
    cors({
        origin: function (origin, callback) {
            // Allow requests with no origin (Postman, curl, mobile apps)
            if (!origin) {
                return callback(null, true);
            }

            // In production, check whitelist (using pre-parsed allowlist)
            if (NODE_ENV === 'production') {
                if (ALLOWED_ORIGINS_LIST.includes(origin)) {
                    callback(null, true);
                } else {
                    callback(new Error('Not allowed by CORS'));
                }
            } else {
                // In development, allow all origins
                callback(null, true);
            }
        },
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
        credentials: true,
        maxAge: 86400,
    })
);

// ==================== RESPONSE FORMATTING ====================
// Track response times and sanitize responses
app.use(responseTime);
app.use(sanitizeResponse);

// ==================== BODY PARSERS ====================
// Limit request size - 50MB for JSON, images handled separately
// Prevents memory bloat from oversized requests
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// ==================== REQUEST LOGGING ====================
// Lightweight logging middleware
app.use((req, res, next) => {
    logger.debug(`${req.method} ${req.path}`);
    next();
});

// ==================== REQUEST TIMEOUT ====================
// Set timeout for all requests (30 seconds)
app.use((req, res, next) => {
    req.setTimeout(30000);
    res.setTimeout(30000);
    next();
});

// ==================== RATE LIMITING ====================
// Apply rate limiting to prevent abuse
// Rate limiting disabled - removed for development

// ==================== DATABASE CONNECTION ====================
const connectDB = async () => {
    try {
        const mongoURL = process.env.MONGODB_URI || 'mongodb://localhost:27017/healthcare-db';

        // MongoDB Connection Options
        const connectOptions = {
            useNewUrlParser: true,
            useUnifiedTopology: true,
            // Connection pooling - optimized for production
            maxPoolSize: 10, // Max number of connections to maintain
            minPoolSize: 5, // Min connections to maintain at all times
            serverSelectionTimeoutMS: 5000, // How long to wait for server selection
            socketTimeoutMS: 45000, // Socket timeout
            // Performance settings
            retryWrites: true, // Automatic retry for write operations
            retryReads: true, // Automatic retry for read operations
        };

        await mongoose.connect(mongoURL, connectOptions);

        logger.info('✅ MongoDB connected successfully', {
            host: mongoURL.split('@')[1] || mongoURL,
        });

        return true;
    } catch (error) {
        logger.error('❌ MongoDB connection failed', { error: error.message });
        // Retry connection after 5 seconds
        setTimeout(connectDB, 5000);
        return false;
    }
};

// ==================== IN-MEMORY CACHE SETUP ====================
const initializeCache = () => {
    // Start automatic cache cleanup every 1 minute
    startCacheCleanup(60000);
    logger.info('✅ In-memory cache initialized');

    // Log cache memory usage every 5 minutes in development
    if (NODE_ENV === 'development') {
        setInterval(() => {
            logCacheMemory();
        }, 5 * 60 * 1000);
    }

    // Rate limiter cleanup removed - rate limiting disabled
};

// ==================== ROUTES ====================
// Health check endpoint (doesn't require auth)
app.get('/api/health', (req, res) => {
    res.status(200).json({
        success: true,
        message: 'Server is running',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: NODE_ENV,
    });
});

// API routes with auth
app.use('/api/auth', authRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/labs', labRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/medicines', medicineRoutes);
app.use('/api/leaves', leaveRoutes);

// ==================== 404 HANDLER ====================
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Route not found',
        statusCode: 404,
    });
});

// ==================== ERROR HANDLER ====================
// Must be last middleware
app.use(errorHandler);

// ==================== STATIC FILES (Frontend) ====================
// Serve built React app from ../frontend/build
const __frontenDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../frontend/build');

// Serve static files with cache headers for assets
app.use('/static', express.static(path.join(__frontenDir, 'static'), {
    maxAge: '1y', // Cache static assets for 1 year (they have hash in filename)
    etag: false, // Disable ETag to prevent 304 responses
}));

// Serve favicon and public assets
app.use(express.static(__frontenDir, {
    maxAge: 0, // Don't cache HTML files
    etag: false,
}));

// SPA fallback - redirect all non-API routes to index.html
app.get('*', (req, res) => {
    res.sendFile(path.join(__frontenDir, 'index.html'));
});

// ==================== SERVER STARTUP ====================
const startServer = async () => {
    try {
        // Connect to database
        await connectDB();

        // Initialize caching and cleanup
        initializeCache();

        // Start server
        const server = app.listen(PORT, () => {
            logger.info(`
╔════════════════════════════════════════╗
║   HEALTHCARE API SERVER STARTED        ║
╠════════════════════════════════════════╣
║ Port: ${PORT}
║ Environment: ${NODE_ENV}
║ Node Version: ${process.version}
║ Compression: Enabled (gzip)
║ Caching: In-Memory Cache
║ Rate Limiting: Disabled
║ Cluster Mode: Single Process
╚════════════════════════════════════════╝
      `);
        });

        // ==================== GRACEFUL SHUTDOWN ====================
        const gracefulShutdown = async (signal) => {
            logger.info(`${signal} received, starting graceful shutdown`, {
                pid: process.pid,
            });

            // Stop accepting new requests
            server.close(async () => {
                try {
                    // Close database connection
                    await mongoose.disconnect();
                    logger.info('✅ MongoDB disconnected');

                    logger.info('✅ Server shutdown complete', { pid: process.pid });
                    process.exit(0);
                } catch (error) {
                    logger.error('❌ Error during graceful shutdown', { error: error.message });
                    process.exit(1);
                }
            });

            // Force shutdown after 30 seconds
            setTimeout(() => {
                logger.error('❌ Forced shutdown after timeout');
                process.exit(1);
            }, 30000);
        };

        // Handle shutdown signals
        process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
        process.on('SIGINT', () => gracefulShutdown('SIGINT'));

        // ==================== MEMORY MONITORING ====================
        if (NODE_ENV === 'production') {
            setInterval(() => {
                const memUsage = process.memoryUsage();
                const heapPercent = Math.round((memUsage.heapUsed / memUsage.heapTotal) * 100);

                logger.debug('Memory usage', {
                    heapUsed: `${Math.round(memUsage.heapUsed / 1024 / 1024)}MB`,
                    heapTotal: `${Math.round(memUsage.heapTotal / 1024 / 1024)}MB`,
                    heapPercent: `${heapPercent}%`,
                    rss: `${Math.round(memUsage.rss / 1024 / 1024)}MB`,
                });

                // Alert if heap usage is too high
                if (heapPercent > 90) {
                    logger.warn('⚠️ High heap memory usage', {
                        heapPercent,
                    });
                }
            }, 60000); // Every minute
        }

        // Handle uncaught exceptions
        process.on('uncaughtException', (error) => {
            logger.error('❌ Uncaught exception', { error: error.message, stack: error.stack });
            process.exit(1);
        });

        process.on('unhandledRejection', (reason, promise) => {
            logger.error('❌ Unhandled rejection', { reason });
        });
    } catch (error) {
        logger.error('❌ Server startup failed', { error: error.message });
        process.exit(1);
    }
};

startServer();

export default app;
