import { sendSuccess } from '../../utils/response.js';
import * as schoolsService from './schools.service.js';

// GET /api/schools/current/branding
export const getCurrentBranding = async (req, res) => {
  sendSuccess(res, await schoolsService.getBranding(req.portal));
};
