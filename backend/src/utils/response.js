// Success shape: { success: true, data, meta? }
export const sendSuccess = (res, data, { status = 200, meta } = {}) =>
  res.status(status).json(meta ? { success: true, data, meta } : { success: true, data });

// Error shape: { success: false, error: { code, message, fields? } }
export const sendError = (res, { status, code, message, fields }) =>
  res.status(status).json({
    success: false,
    error: fields ? { code, message, fields } : { code, message },
  });
