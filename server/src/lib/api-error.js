export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function notFound(resource) {
  return new ApiError(404, "NOT_FOUND", `${resource} not found.`);
}

export function validationError(message, details) {
  return new ApiError(400, "VALIDATION_ERROR", message, details);
}
