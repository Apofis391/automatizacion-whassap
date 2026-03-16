-- Esquema mínimo esperado por este bot cuando DB_ENGINE=mssql
-- Crea tablas bajo el esquema [wa] para:
-- - Definir checklists por docente/materia
-- - Guardar estado (poll_message_id, completado, timestamps)
-- - Guardar selección por item (is_done)

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'wa')
BEGIN
  EXEC('CREATE SCHEMA wa');
END
GO

IF OBJECT_ID('wa.admin_settings', 'U') IS NULL
BEGIN
  CREATE TABLE wa.admin_settings (
    admin_id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_wa_admin_settings PRIMARY KEY,
    admin_phone VARCHAR(20) NOT NULL,
    timezone VARCHAR(64) NOT NULL CONSTRAINT DF_wa_admin_settings_timezone DEFAULT ('America/Guayaquil'),
    start_hour TINYINT NOT NULL CONSTRAINT DF_wa_admin_settings_start_hour DEFAULT (9),
    end_hour TINYINT NOT NULL CONSTRAINT DF_wa_admin_settings_end_hour DEFAULT (21),
    reminder_every_hours TINYINT NOT NULL CONSTRAINT DF_wa_admin_settings_reminder_every_hours DEFAULT (2),
    created_at DATETIME2(0) NOT NULL CONSTRAINT DF_wa_admin_settings_created_at DEFAULT (SYSDATETIME())
  );

  CREATE UNIQUE INDEX UX_wa_admin_settings_admin_phone
  ON wa.admin_settings(admin_phone);
END
GO

IF OBJECT_ID('wa.teachers', 'U') IS NULL
BEGIN
  CREATE TABLE wa.teachers (
    teacher_id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_wa_teachers PRIMARY KEY,
    full_name NVARCHAR(120) NOT NULL,
    phone VARCHAR(20) NULL,
    active BIT NOT NULL CONSTRAINT DF_wa_teachers_active DEFAULT (1)
  );
END
GO

IF OBJECT_ID('wa.courses', 'U') IS NULL
BEGIN
  CREATE TABLE wa.courses (
    course_id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_wa_courses PRIMARY KEY,
    course_name NVARCHAR(200) NOT NULL,
    active BIT NOT NULL CONSTRAINT DF_wa_courses_active DEFAULT (1)
  );
END
GO

IF OBJECT_ID('wa.checklists', 'U') IS NULL
BEGIN
  CREATE TABLE wa.checklists (
    checklist_id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_wa_checklists PRIMARY KEY,
    admin_id INT NOT NULL,
    checklist_key NVARCHAR(80) NOT NULL,
    poll_title NVARCHAR(200) NULL,
    poll_recipient_phone VARCHAR(20) NOT NULL,
    reminder_target_phone VARCHAR(20) NULL,
    teacher_id INT NOT NULL,
    course_id INT NOT NULL,
    upload_link NVARCHAR(400) NULL,
    template_link NVARCHAR(400) NULL,
    due_date DATE NULL,
    daily_reset BIT NOT NULL CONSTRAINT DF_wa_checklists_daily_reset DEFAULT (1),
    active BIT NOT NULL CONSTRAINT DF_wa_checklists_active DEFAULT (1),
    created_at DATETIME2(0) NOT NULL CONSTRAINT DF_wa_checklists_created_at DEFAULT (SYSDATETIME()),

    CONSTRAINT FK_wa_checklists_teachers FOREIGN KEY (teacher_id) REFERENCES wa.teachers(teacher_id),
    CONSTRAINT FK_wa_checklists_courses FOREIGN KEY (course_id) REFERENCES wa.courses(course_id),
    CONSTRAINT FK_wa_checklists_admin_settings FOREIGN KEY (admin_id) REFERENCES wa.admin_settings(admin_id)
  );

  CREATE UNIQUE INDEX UX_wa_checklists_admin_recipient_key
  ON wa.checklists(admin_id, poll_recipient_phone, checklist_key);
END
GO

IF OBJECT_ID('wa.checklist_items', 'U') IS NULL
BEGIN
  CREATE TABLE wa.checklist_items (
    item_id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_wa_checklist_items PRIMARY KEY,
    checklist_id INT NOT NULL,
    item_order TINYINT NOT NULL,
    title NVARCHAR(300) NOT NULL,
    active BIT NOT NULL CONSTRAINT DF_wa_checklist_items_active DEFAULT (1),

    CONSTRAINT FK_wa_checklist_items_checklists FOREIGN KEY (checklist_id) REFERENCES wa.checklists(checklist_id),
    CONSTRAINT UX_wa_checklist_items_order UNIQUE (checklist_id, item_order)
  );
END
GO

IF OBJECT_ID('wa.checklist_state', 'U') IS NULL
BEGIN
  CREATE TABLE wa.checklist_state (
    checklist_id INT NOT NULL CONSTRAINT PK_wa_checklist_state PRIMARY KEY,
    poll_message_id NVARCHAR(120) NULL,
    poll_option_count TINYINT NULL,
    intro_sent_at DATETIME2(0) NULL,
    intro_target_phone VARCHAR(20) NULL,
    last_poll_sent_at DATETIME2(0) NULL,
    last_reminder_at DATETIME2(0) NULL,
    completed_at DATETIME2(0) NULL,

    CONSTRAINT FK_wa_checklist_state_checklists FOREIGN KEY (checklist_id) REFERENCES wa.checklists(checklist_id)
  );
END
GO

IF OBJECT_ID('wa.checklist_item_status', 'U') IS NULL
BEGIN
  CREATE TABLE wa.checklist_item_status (
    checklist_id INT NOT NULL,
    item_id INT NOT NULL,
    is_done BIT NOT NULL CONSTRAINT DF_wa_checklist_item_status_is_done DEFAULT (0),
    done_at DATETIME2(0) NULL,

    CONSTRAINT PK_wa_checklist_item_status PRIMARY KEY (checklist_id, item_id),
    CONSTRAINT FK_wa_checklist_item_status_checklists FOREIGN KEY (checklist_id) REFERENCES wa.checklists(checklist_id),
    CONSTRAINT FK_wa_checklist_item_status_items FOREIGN KEY (item_id) REFERENCES wa.checklist_items(item_id)
  );
END
GO
