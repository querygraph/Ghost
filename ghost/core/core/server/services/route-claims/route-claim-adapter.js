const errors = require('@tryghost/errors');

const REQUIRED = ['GHOST_ROUTE_CLAIM_URL', 'GHOST_ROUTE_CLAIM_TOKEN', 'GHOST_ROUTE_CLAIM_HOSTNAME'];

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
        try {
            response = await this.fetch(this.env.GHOST_ROUTE_CLAIM_URL, {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${this.env.GHOST_ROUTE_CLAIM_TOKEN}`,
                    'content-type': 'application/json'
                },
                body: JSON.stringify({...payload, hostname: this.env.GHOST_ROUTE_CLAIM_HOSTNAME, owner: 'ghost'}),
                signal: AbortSignal.timeout(Number(this.env.GHOST_ROUTE_CLAIM_TIMEOUT_MS || 3000))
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

module.exports = new RouteClaimAdapter();
module.exports.RouteClaimAdapter = RouteClaimAdapter;
