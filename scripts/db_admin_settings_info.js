require('dotenv').config();

const { query } = require('../src/db');

async function main() {
  const result = await query(process.env, (r) =>
    r.query(`
      SELECT
        COLUMNPROPERTY(OBJECT_ID('wa.admin_settings'), 'admin_id', 'IsIdentity') AS admin_id_is_identity,
        COLUMNPROPERTY(OBJECT_ID('wa.checklists'), 'checklist_id', 'IsIdentity') AS checklist_id_is_identity,
        COLUMNPROPERTY(OBJECT_ID('wa.teachers'), 'teacher_id', 'IsIdentity') AS teacher_id_is_identity,
        COLUMNPROPERTY(OBJECT_ID('wa.courses'), 'course_id', 'IsIdentity') AS course_id_is_identity;
    `)
  );

  console.table(result.recordset || []);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
