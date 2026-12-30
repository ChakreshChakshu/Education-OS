const auditLogQuerySchema = {
  querystring: {
    type: 'object',
    properties: {
      action: { type: 'string', maxLength: 100 },
      entityType: { type: 'string', maxLength: 100 },
      limit: { type: 'integer', minimum: 1, maximum: 200 },
      offset: { type: 'integer', minimum: 0 }
    }
  }
};

function createPlatformSchemas() {
  return {
    auditLogQuerySchema
  };
}

module.exports = {
  auditLogQuerySchema,
  createPlatformSchemas
};
