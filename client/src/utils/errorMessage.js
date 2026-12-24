/** Normalize Axios / API error payloads into a clean user-facing message. */
export function extractErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const errors = err?.response?.data?.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    return errors
      .map((e) => (e.field ? `${e.field}: ${e.message}` : e.message))
      .filter(Boolean)
      .join('; ');
  }
  if (err?.response?.data?.message) {
    return err.response.data.message;
  }
  if (err?.code === 'ERR_NETWORK' || err?.message?.toLowerCase?.().includes('network')) {
    return 'Cannot reach the server. Please check your connection and try again.';
  }
  return fallback;
}
