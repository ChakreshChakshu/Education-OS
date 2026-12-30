const shortText = { type: 'string', maxLength: 255 };
const longText = { type: 'string', maxLength: 2000 };
const color = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' };
const webUrl = { type: 'string', maxLength: 2048, pattern: '^(?:$|https?://[^\\s/][^\\s]*|/uploads/[^\\s]+)$' };
const branding = {
  primaryColor: color,
  accentColor: color,
  logoUrl: webUrl,
  bannerUrl: webUrl,
  tagline: shortText,
  description: longText,
  supportEmail: { anyOf: [{ type: 'string', format: 'email', maxLength: 255 }, { const: '' }] },
  socialProof: {
    type: 'object', additionalProperties: false,
    properties: { studentsCount: shortText, coursesCount: shortText, completionRate: shortText }
  }
};

const tenantSettingsSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    ...branding,
    branch: shortText,
    branding: { type: 'object', additionalProperties: false, properties: branding },
    campus: {
      type: 'object', additionalProperties: false,
      properties: { branchName: shortText, address: longText, academicTerm: shortText, timezone: shortText }
    }
  }
};

module.exports = { tenantSettingsSchema };
