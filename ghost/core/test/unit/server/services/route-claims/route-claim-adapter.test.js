const {expect} = require('chai');
const sinon = require('sinon');
const {RouteClaimAdapter} = require('../../../../../core/server/services/route-claims/route-claim-adapter');

describe('RouteClaimAdapter', function () {
    const configured = {
        GHOST_ROUTE_CLAIM_URL: 'https://suffix.org/api/internal/route-claims',
        GHOST_ROUTE_CLAIM_TOKEN: 'secret-token',
        GHOST_ROUTE_CLAIM_HOSTNAME: 'chief.sc'
    };

    it('is a no-op when coordination is entirely disabled', async function () {
        const fetch = sinon.stub();
        const adapter = new RouteClaimAdapter({env: {}, fetchImpl: fetch});
        await adapter.claim({path: 'launch', ownerRef: 'post:1', resource: 'post'});
        expect(fetch.called).to.be.false;
    });

    it('fails closed when configuration is partial', async function () {
        const adapter = new RouteClaimAdapter({env: {GHOST_ROUTE_CLAIM_URL: configured.GHOST_ROUTE_CLAIM_URL}, fetchImpl: sinon.stub()});
        try {
            await adapter.claim({path: 'launch', ownerRef: 'post:1', resource: 'post'});
            expect.fail('expected partial configuration to fail');
        } catch (error) {
            expect(error.message).to.match(/partially configured/);
        }
    });

    it('moves a finalized slug with the scoped credential', async function () {
        const fetch = sinon.stub().resolves({ok: true, json: sinon.stub().resolves({claim: {path: 'release'}})});
        const adapter = new RouteClaimAdapter({env: configured, fetchImpl: fetch});
        await adapter.claim({path: 'release', previousPath: 'launch', ownerRef: 'post:1', resource: 'post'});
        const [url, request] = fetch.firstCall.args;
        expect(url).to.equal(configured.GHOST_ROUTE_CLAIM_URL);
        expect(request.headers.authorization).to.equal(`Bearer ${configured.GHOST_ROUTE_CLAIM_TOKEN}`);
        expect(JSON.parse(request.body)).to.deep.include({
            action: 'move', hostname: 'chief.sc', path: 'release', oldPath: 'launch', owner: 'ghost', ownerRef: 'post:1', resource: 'post'
        });
    });

    it('surfaces an atomic collision as a slug validation error', async function () {
        const fetch = sinon.stub().resolves({ok: false, status: 409, json: sinon.stub().resolves({error: 'route_taken'})});
        const adapter = new RouteClaimAdapter({env: configured, fetchImpl: fetch});
        try {
            await adapter.claim({path: 'launch', ownerRef: 'post:1', resource: 'post'});
            expect.fail('expected collision');
        } catch (error) {
            expect(error.message).to.match(/already reserved by a short link/);
            expect(error.property).to.equal('slug');
        }
    });

    it('tombstones deletion and fails closed on an outage', async function () {
        const fetch = sinon.stub();
        fetch.onFirstCall().resolves({ok: true, json: sinon.stub().resolves({})});
        fetch.onSecondCall().rejects(new Error('offline'));
        const adapter = new RouteClaimAdapter({env: configured, fetchImpl: fetch});
        await adapter.release({path: 'launch', ownerRef: 'post:1', resource: 'post'});
        expect(JSON.parse(fetch.firstCall.args[1].body).action).to.equal('release');
        try {
            await adapter.claim({path: 'other', ownerRef: 'post:2', resource: 'post'});
            expect.fail('expected outage');
        } catch (error) {
            expect(error.message).to.match(/could not be verified/);
        }
    });
});
