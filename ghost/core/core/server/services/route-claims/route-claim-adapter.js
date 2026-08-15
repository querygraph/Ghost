const errors = require('@tryghost/errors');

const REQUIRED = ['CURTAIL_ROUTE_API_URL', 'CURTAIL_ROUTE_TOKEN', 'CURTAIL_ROUTE_HOSTNAME'];

class RouteClaimAdapter {
    constructor({env = process.env, fetchImpl = globalThis.fetch} = {}) {
        this.env = env;
        this.fetch = fetchImpl;
    }

    get enabled() {
        return REQUIRED.every(key => Boolean(this.env[key]?.trim()));
    }

    get partiallyConfigured() {
        return REQUIRED.some(key => Boolean(this.env[key]?.trim())) && !this.enabled;
    }

    async reserve({path, previousPath, ownerRef, resource}) {
        if (this.partiallyConfigured) {
            throw this.configurationError();
        }
        if (!this.enabled) {
            return;
        }
        const response = await this.request({action: 'reserve', path, oldPath: previousPath, ownerRef, resource});
        return response?.claim;
    }

    async finalize({path, ownerRef, resource, reservationToken}) {
        if (!reservationToken) {
            return;
        }
        return this.request({action: 'finalize', path, ownerRef, resource, reservationToken});
    }

    async cancel({path, ownerRef, resource, reservationToken}) {
        if (!reservationToken) {
            return;
        }
        return this.request({action: 'cancel', path, ownerRef, resource, reservationToken});
    }

    async release({path, ownerRef, resource}) {
        if (this.partiallyConfigured) {
            throw this.configurationError();
        }
        if (!this.enabled) {
            return;
        }
        return this.request({action: 'release', path, ownerRef, resource});
    }

    async request(payload) {
        let response;
        const publicPayload = {
            ...payload,
            path: absolutePath(payload.path),
            ...(payload.oldPath ? {oldPath: absolutePath(payload.oldPath)} : {})
        };
        try {
            response = await this.fetch(this.env.CURTAIL_ROUTE_API_URL, {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${this.env.CURTAIL_ROUTE_TOKEN}`,
                    'content-type': 'application/json'
                },
                body: JSON.stringify({...publicPayload, hostname: this.env.CURTAIL_ROUTE_HOSTNAME, owner: 'ghost'}),
                signal: AbortSignal.timeout(Number(this.env.CURTAIL_ROUTE_TIMEOUT_MS || 3000))
            });
        } catch (error) {
            throw new errors.MaintenanceError({
                message: 'Route ownership could not be verified. Try saving again.',
                context: error?.name === 'TimeoutError' ? 'The route service timed out.' : 'The route service is unavailable.'
            });
        }
        if (response.ok) {
            return response.json();
        }
        let body = {};
        try {
            body = await response.json();
        } catch {
            // The HTTP status remains authoritative if the upstream body is malformed.
        }
        if (response.status === 409 && body.error === 'route_taken') {
            throw new errors.ValidationError({
                message: `The URL /${payload.path}/ is already reserved by a short link.`,
                property: 'slug'
            });
        }
        throw new errors.MaintenanceError({
            message: 'Route ownership could not be verified. Try saving again.',
            context: `The route service returned HTTP ${response.status}.`
        });
    }

    configurationError() {
        return new errors.IncorrectUsageError({message: 'Ghost route coordination is only partially configured.'});
    }
}

function absolutePath(value) {
    return `/${String(value).replace(/^\/+|\/+$/g, '')}`;
}

module.exports = new RouteClaimAdapter();
module.exports.RouteClaimAdapter = RouteClaimAdapter;
