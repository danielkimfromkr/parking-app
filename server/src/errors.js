export class HttpError extends Error {
  constructor(status, error, message) {
    super(message || error);
    this.status = status;
    this.error = error;
  }
}
export const bad = (message) => new HttpError(400, 'invalid_input', message);
