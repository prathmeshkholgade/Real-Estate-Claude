import { commonMessages } from '@real-estate/shared';

/**
 * Maps an RTK Query error with the API error contract onto react-hook-form.
 * error.data.error.fields = { 'dotted.path': [message] } -> setError(path, { message }).
 * Messages are shown exactly as the API sent them (they come from shared).
 * Returns the form-level message to show in the form alert.
 */
export const applyServerErrors = (error, setError) => {
  const apiError = error?.data?.error;
  if (!apiError) {
    return error?.status === 'FETCH_ERROR'
      ? commonMessages.networkError
      : commonMessages.internalError;
  }
  const fields = apiError.fields ?? {};
  let first = true;
  for (const [path, messages] of Object.entries(fields)) {
    const message = Array.isArray(messages) ? messages[0] : messages;
    if (!message) continue;
    setError(path, { type: 'server', message }, { shouldFocus: first });
    first = false;
  }
  return apiError.message ?? commonMessages.internalError;
};
