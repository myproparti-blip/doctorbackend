/**
 * Response Formatter Middleware
 * Standardizes API responses and minimizes payload size
 */

/**
 * Middleware to track response time
 */
export const responseTime = (req, res, next) => {
  req.startTime = Date.now();
  
  const originalJson = res.json;
  res.json = function (data) {
    const duration = Date.now() - req.startTime;
    res.set('X-Response-Time', `${duration}ms`);
    return originalJson.call(this, data);
  };

  next();
};

/**
 * Middleware to remove sensitive fields from responses
 */
export const sanitizeResponse = (req, res, next) => {
  const originalJson = res.json;

  res.json = function (data) {
    if (data && typeof data === 'object') {
      // Remove sensitive fields with circular reference detection
      const seen = new WeakSet();
      
      const sanitize = (obj) => {
        if (Array.isArray(obj)) {
          return obj.map(item => sanitize(item));
        }

        if (obj !== null && typeof obj === 'object') {
          // Prevent infinite recursion on circular references
          if (seen.has(obj)) {
            return undefined;
          }
          seen.add(obj);

          const sanitized = { ...obj };
          
          // Remove sensitive fields
          delete sanitized.password;
          delete sanitized.__v;
          
          // Recursively sanitize nested objects
          for (const key in sanitized) {
            if (sanitized[key] !== null && typeof sanitized[key] === 'object') {
              sanitized[key] = sanitize(sanitized[key]);
            }
          }

          return sanitized;
        }

        return obj;
      };

      data = sanitize(data);
    }

    return originalJson.call(this, data);
  };

  next();
};

export default { responseTime, sanitizeResponse };
