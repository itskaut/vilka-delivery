import {openIdentityRoutes} from './identity-routes.mjs';
import {serve} from './http.mjs';

const identity = await openIdentityRoutes();
serve(Number(process.env.IDENTITY_PORT || process.env.AUTH_PORT || 4103), identity.route);
