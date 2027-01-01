import type { Config, Context } from '@netlify/functions';
import ownerInquiriesHandler from './owner-inquiries.js';

export default async function handler(request: Request, context: Context) {
  return ownerInquiriesHandler(request, context);
}

export const config: Config = {
  path: [
    '/api/inquiries',
    '/api/inquiries/:id',
    '/api/inquiries/:id/decision',
    '/api/inquiries/:id/action',
    '/api/inquiries/:id/trust',
    '/api/inquiries/:id/proof',
    '/.netlify/functions/inquiries',
    '/.netlify/functions/inquiries/:id',
  ],
};
