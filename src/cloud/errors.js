/** An error whose message is safe and useful to show to the person. */
export class CloudError extends Error {
    constructor(status, message, details = {}) {
        super(message);
        this.status = status;
        this.details = details;
    }
}
