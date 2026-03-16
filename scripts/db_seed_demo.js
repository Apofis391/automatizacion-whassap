require('dotenv').config();

const { query, sql } = require('../src/db');

const seed = {
  adminPhone: '0998012988',
  teacherPhone: '0983998043',
  teacherName: 'FABRICIO BORJA',
  courseName: 'Inteligencia Artificial 1',
  uploadLink: null,
  templateLink: 'https://www.canva.com/design/DAHBydCG-I8/8_D4m3uHj-PKX_Bhqn5Kww/edit?utm_content=DAHBydCG-I8&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton',
  dueDate: '2026-03-30',
  dailyReset: false,
  active: true,
  window: {
    timezone: 'America/Guayaquil',
    startHour: 9,
    endHour: 21,
    reminderEveryHours: 2
  },
  checklists: [
    {
      checklistKey: 'IA1',
      pollTitle: 'Checklist Material Didáctico - Inteligencia Artificial 1 (FABRICIO BORJA)',
      items: [
        'Semana 1: Presentación + Video',
        'Semana 2: Presentación + Video',
        'Semana 3: Presentación + Video',
        'Semana 4: Presentación + Video',
        'Semana 5: Presentación + Video',
        'Semana 6: Presentación + Video',
        'Semana 7: Presentación + Video',
        'Semana 8: Presentación + Video',
        'Video introductorio de la materia (4 a 8 min)',
        'Exámenes (2 parciales + 1 final)',
        'Documentos adm.: Sílabo + Planificaciones',
        'Bibliografía actualizada'
      ],
      active: true
    },
    {
      checklistKey: 'IA1_ADM',
      pollTitle: 'Checklist Documentos Adm. - Inteligencia Artificial 1 (FABRICIO BORJA)',
      items: [],
      active: false
    }
  ]
};

async function upsertChecklist({ adminId, teacherId, courseId, checklistKey, pollTitle, items, active }) {
  await query(process.env, (r) => {
    r.input('admin_id', sql.Int, adminId);
    r.input('teacher_id', sql.Int, teacherId);
    r.input('course_id', sql.Int, courseId);
    r.input('checklist_key', sql.NVarChar(80), checklistKey);
    r.input('poll_title', sql.NVarChar(200), pollTitle);
    r.input('poll_recipient_phone', sql.VarChar(20), seed.adminPhone);
    r.input('reminder_target_phone', sql.VarChar(20), seed.teacherPhone);
    r.input('upload_link', sql.NVarChar(400), seed.uploadLink);
    r.input('template_link', sql.NVarChar(400), seed.templateLink);
    r.input('due_date', sql.Date, seed.dueDate);
    r.input('daily_reset', sql.Bit, seed.dailyReset ? 1 : 0);
    r.input('active', sql.Bit, active ? 1 : 0);

    return r.query(`
      MERGE wa.checklists AS c
      USING (
        SELECT @admin_id AS admin_id, @checklist_key AS checklist_key, @poll_recipient_phone AS poll_recipient_phone
      ) AS s
      ON c.admin_id = s.admin_id AND c.checklist_key = s.checklist_key AND c.poll_recipient_phone = s.poll_recipient_phone
      WHEN MATCHED THEN
        UPDATE SET
          teacher_id = @teacher_id,
          course_id = @course_id,
          poll_title = @poll_title,
          reminder_target_phone = @reminder_target_phone,
          upload_link = @upload_link,
          template_link = @template_link,
          due_date = @due_date,
          daily_reset = @daily_reset,
          active = @active
      WHEN NOT MATCHED THEN
        INSERT (
          admin_id, teacher_id, course_id, checklist_key, poll_title,
          poll_recipient_phone, reminder_target_phone,
          upload_link, template_link, due_date,
          daily_reset, active
        )
        VALUES (
          @admin_id, @teacher_id, @course_id, @checklist_key, @poll_title,
          @poll_recipient_phone, @reminder_target_phone,
          @upload_link, @template_link, @due_date,
          @daily_reset, @active
        );
    `);
  });

  const checklistIdRes = await query(process.env, (r) => {
    r.input('admin_id', sql.Int, adminId);
    r.input('checklist_key', sql.NVarChar(80), checklistKey);
    r.input('poll_recipient_phone', sql.VarChar(20), seed.adminPhone);
    return r.query(`
      SELECT TOP 1 checklist_id
      FROM wa.checklists
      WHERE admin_id = @admin_id AND checklist_key = @checklist_key AND poll_recipient_phone = @poll_recipient_phone;
    `);
  });
  const checklistId = checklistIdRes.recordset?.[0]?.checklist_id;
  if (!checklistId) throw new Error(`No se pudo obtener checklist_id para checklist_key=${checklistKey}`);

  if (!active) {
    await query(process.env, (r) => {
      r.input('checklist_id', sql.Int, checklistId);
      return r.query(`
        UPDATE wa.checklist_items
        SET active = 0
        WHERE checklist_id = @checklist_id;
      `);
    });
    return { checklistId, itemsCount: 0 };
  }

  // items 1..12 (Poll límite: 12)
  const finalItems = Array.isArray(items) ? items.slice(0, 12) : [];
  for (let i = 0; i < finalItems.length; i++) {
    const order = i + 1;
    const title = finalItems[i];
    await query(process.env, (r) => {
      r.input('checklist_id', sql.Int, checklistId);
      r.input('item_order', sql.TinyInt, order);
      r.input('title', sql.NVarChar(300), title);
      r.input('active', sql.Bit, 1);
      return r.query(`
        MERGE wa.checklist_items AS t
        USING (SELECT @checklist_id AS checklist_id, @item_order AS item_order) AS s
        ON t.checklist_id = s.checklist_id AND t.item_order = s.item_order
        WHEN MATCHED THEN
          UPDATE SET title = @title, active = @active
        WHEN NOT MATCHED THEN
          INSERT (checklist_id, item_order, title, active)
          VALUES (@checklist_id, @item_order, @title, @active);
      `);
    });
  }

  await query(process.env, (r) => {
    r.input('checklist_id', sql.Int, checklistId);
    r.input('max_order', sql.TinyInt, finalItems.length);
    return r.query(`
      UPDATE wa.checklist_items
      SET active = 0
      WHERE checklist_id = @checklist_id AND item_order > @max_order;
    `);
  });

  return { checklistId, itemsCount: finalItems.length };
}

async function main() {
  // admin_settings
  await query(process.env, (r) => {
    r.input('admin_phone', sql.VarChar(20), seed.adminPhone);
    r.input('timezone', sql.VarChar(64), seed.window.timezone);
    r.input('start_hour', sql.TinyInt, seed.window.startHour);
    r.input('end_hour', sql.TinyInt, seed.window.endHour);
    r.input('reminder_every_hours', sql.TinyInt, seed.window.reminderEveryHours);

    return r.query(`
      MERGE wa.admin_settings AS t
      USING (SELECT @admin_phone AS admin_phone) AS s
      ON t.admin_phone = s.admin_phone
      WHEN MATCHED THEN
        UPDATE SET
          timezone = @timezone,
          start_hour = @start_hour,
          end_hour = @end_hour,
          reminder_every_hours = @reminder_every_hours
      WHEN NOT MATCHED THEN
        INSERT (admin_phone, timezone, start_hour, end_hour, reminder_every_hours)
        VALUES (@admin_phone, @timezone, @start_hour, @end_hour, @reminder_every_hours);
    `);
  });

  const adminIdRes = await query(process.env, (r) => {
    r.input('admin_phone', sql.VarChar(20), seed.adminPhone);
    return r.query('SELECT TOP 1 admin_id FROM wa.admin_settings WHERE admin_phone = @admin_phone;');
  });
  const adminId = adminIdRes.recordset?.[0]?.admin_id;
  if (!adminId) throw new Error('No se pudo obtener admin_id desde wa.admin_settings');

  // teacher
  await query(process.env, (r) => {
    r.input('phone', sql.VarChar(20), seed.teacherPhone);
    r.input('name', sql.NVarChar(120), seed.teacherName);
    return r.query(`
      MERGE wa.teachers AS t
      USING (SELECT @phone AS phone) AS s
      ON t.phone = s.phone
      WHEN MATCHED THEN
        UPDATE SET full_name = @name, active = 1
      WHEN NOT MATCHED THEN
        INSERT (full_name, phone, active) VALUES (@name, @phone, 1);
    `);
  });

  const teacherIdRes = await query(process.env, (r) => {
    r.input('phone', sql.VarChar(20), seed.teacherPhone);
    return r.query('SELECT TOP 1 teacher_id FROM wa.teachers WHERE phone = @phone;');
  });
  const teacherId = teacherIdRes.recordset?.[0]?.teacher_id;
  if (!teacherId) throw new Error('No se pudo obtener teacher_id desde wa.teachers');

  // course
  await query(process.env, (r) => {
    r.input('course_name', sql.NVarChar(200), seed.courseName);
    return r.query(`
      MERGE wa.courses AS c
      USING (SELECT @course_name AS course_name) AS s
      ON c.course_name = s.course_name
      WHEN MATCHED THEN
        UPDATE SET active = 1
      WHEN NOT MATCHED THEN
        INSERT (course_name, course_code, active) VALUES (@course_name, NULL, 1);
    `);
  });

  const courseIdRes = await query(process.env, (r) => {
    r.input('course_name', sql.NVarChar(200), seed.courseName);
    return r.query('SELECT TOP 1 course_id FROM wa.courses WHERE course_name = @course_name;');
  });
  const courseId = courseIdRes.recordset?.[0]?.course_id;
  if (!courseId) throw new Error('No se pudo obtener course_id desde wa.courses');

  const created = [];
  for (const ch of seed.checklists) {
    const info = await upsertChecklist({
      adminId,
      teacherId,
      courseId,
      checklistKey: ch.checklistKey,
      pollTitle: ch.pollTitle,
      items: ch.items,
      active: ch.active !== undefined ? Boolean(ch.active) : Boolean(seed.active)
    });
    created.push({ checklistKey: ch.checklistKey, ...info });
  }

  console.log('✅ Seed listo:', { adminId, teacherId, courseId, checklists: created });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
