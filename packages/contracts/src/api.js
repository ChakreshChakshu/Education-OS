class ApiResponse {
  constructor(success, data = null, error = null, meta = null) {
    this.success = Boolean(success);
    this.data = data;
    this.error = error;
    if (meta !== null && meta !== undefined) {
      this.meta = meta;
    }
    this.timestamp = new Date().toISOString();
  }

  static success(data, meta = null) {
    return new ApiResponse(true, data, null, meta);
  }

  static failure(error, code = null, details = null) {
    const meta = code || details ? { ...(code ? { code } : {}), ...(details ? { details } : {}) } : null;
    return new ApiResponse(false, null, error, meta);
  }
}

function isApiError(response) {
  return Boolean(!response || response.success === false);
}

module.exports = { ApiResponse, isApiError };
