import { v2 as cloudinary } from 'cloudinary';

// Flag to ensure configuration is only called once
let isConfigured = false;

// Configure Cloudinary with environment variables (run once at startup)
export const configureCloudinary = () => {
    // Prevent duplicate configuration calls
    if (isConfigured) {
        return;
    }
    isConfigured = true;

    console.log('\n🔍 Cloudinary Configuration Debug:');
    console.log('CLOUDINARY_CLOUD_NAME:', process.env.CLOUDINARY_CLOUD_NAME ? '✅ Set' : '❌ NOT SET');
    console.log('CLOUDINARY_API_KEY:', process.env.CLOUDINARY_API_KEY ? '✅ Set' : '❌ NOT SET');
    console.log('CLOUDINARY_API_SECRET:', process.env.CLOUDINARY_API_SECRET ? '✅ Set' : '❌ NOT SET');
    console.log('NODE_ENV:', process.env.NODE_ENV);
    console.log('All env keys:', Object.keys(process.env).filter(k => k.includes('CLOUD')));
    console.log('---\n');

    if (!process.env.CLOUDINARY_CLOUD_NAME) {
        console.warn('⚠️ CLOUDINARY_CLOUD_NAME not set in .env');
    }
    if (!process.env.CLOUDINARY_API_KEY) {
        console.warn('⚠️ CLOUDINARY_API_KEY not set in .env');
    }
    if (!process.env.CLOUDINARY_API_SECRET) {
        console.warn('⚠️ CLOUDINARY_API_SECRET not set in .env');
    }

    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
    });

    if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY) {
        console.log('✅ Cloudinary configured successfully');
    }
};

// Upload image to Cloudinary from base64
export const uploadToCloudinary = async (base64Data, filename) => {
    // Verify credentials are set before attempting upload
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY) {
        console.error('Cloudinary credentials not configured');
        throw new Error('Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY to .env');
    }

    try {
        console.log(`📤 Uploading to Cloudinary: ${filename}`);
        const result = await cloudinary.uploader.upload(`data:image/png;base64,${base64Data}`, {
            folder: 'doctor-app/labs',
            public_id: filename.replace(/\.[^/.]+$/, ''), // Remove file extension
            resource_type: 'auto',
        });

        console.log(`✅ Uploaded successfully: ${result.secure_url}`);
        return {
            success: true,
            url: result.secure_url,
            publicId: result.public_id,
            cloudinaryId: result.public_id,
        };
    } catch (error) {
        console.error('❌ Cloudinary upload error:', error);
        console.error('Error details:', {
            message: error?.message,
            http_code: error?.http_code,
            status: error?.status,
            fullError: error?.toString(),
        });
        throw new Error(`Cloudinary upload failed: ${error?.message || error?.toString() || 'Unknown error'}`);
    }
};

// Delete image from Cloudinary
export const deleteFromCloudinary = async (publicId) => {
    try {
        await cloudinary.uploader.destroy(publicId);
        return { success: true };
    } catch (error) {
        console.error('Cloudinary delete error:', error);
        throw new Error('Failed to delete image from Cloudinary');
    }
};

export default cloudinary;
