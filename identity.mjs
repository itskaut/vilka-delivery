import {openAuth} from './auth.mjs';
import {serve} from './http.mjs';

const auth = await openAuth();
serve(Number(process.env.AUTH_PORT || 4103), auth.route);
