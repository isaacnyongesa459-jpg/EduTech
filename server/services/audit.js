const { query } = require('../db/query');

async function audit(administratorId, action, entityType, entityId, metadata = {}, ipAddress = null) {
  const safeMetadata = { ...metadata };
  for (const key of Object.keys(safeMetadata)) {
    if (/password|token|secret|file.?content/i.test(key)) delete safeMetadata[key];
  }
  return query(
    `INSERT INTO audit_logs(administrator_id,action,entity_type,entity_id,metadata,ip_address)
     VALUES($1,$2,$3,$4,$5::jsonb,$6::inet)`,
    [administratorId,action,entityType,entityId,JSON.stringify(safeMetadata),ipAddress || null]
  );
}

module.exports={audit};
