import { validUUID } from './attendance-policy.js';

const loginKey = expression => `lower(btrim(regexp_replace(${expression}, '[[:space:]]+', ' ', 'g')))`;

export async function migrateStudentAccounts(query) {
  // Run as one PostgreSQL transaction so older email logins are never removed
  // before every student has a unique name for signing in.
  await query(`
    ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
    DO $$
    DECLARE duplicate record; candidate text; suffix integer;
    BEGIN
      FOR duplicate IN
        SELECT id, name FROM (
          SELECT id, name, row_number() OVER (
            PARTITION BY ${loginKey('name')} ORDER BY created_at NULLS LAST, id
          ) AS position FROM users WHERE role = 'student'
        ) AS ranked WHERE position > 1
      LOOP
        suffix := 2;
        LOOP
          candidate := left(btrim(duplicate.name), 56) || ' (' || suffix || ')';
          EXIT WHEN NOT EXISTS (
            SELECT 1 FROM users WHERE role = 'student'
              AND ${loginKey('name')} = ${loginKey('candidate')}
          );
          suffix := suffix + 1;
        END LOOP;
        UPDATE users SET name = candidate WHERE id = duplicate.id;
      END LOOP;
    END $$;
    CREATE UNIQUE INDEX IF NOT EXISTS users_student_login_name_idx
      ON users ((${loginKey('name')})) WHERE role = 'student';
    UPDATE users SET email = NULL WHERE role = 'student' AND email IS NOT NULL;
  `);
}

function accountName(value, fail) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  if (!name || name.length > 70) throw fail(400, 'اكتب اسمًا من ١ إلى ٧٠ حرفًا.');
  return name;
}

export async function registerStudent({ query, hash, fail, userId, body }) {
  const name = accountName(body?.name, fail);
  const { password, groupId } = body ?? {};
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    throw fail(400, 'اختر كلمة مرور بين ١٠ و١٢٨ حرفًا.');
  }
  if (!validUUID(groupId)) throw fail(400, 'اختر شعبتك.');
  try {
    const result = await query(`
      WITH chosen AS (SELECT id FROM student_groups WHERE id=$4 FOR KEY SHARE),
      enrolled AS (
        INSERT INTO users(id,name,password_hash,role)
        SELECT $1,$2,$3,'student' FROM chosen
        RETURNING id
      )
      INSERT INTO student_group_members(group_id,student_id)
      SELECT chosen.id,enrolled.id FROM chosen,enrolled
    `, [userId, name, await hash(password), groupId]);
    if (!result.rowCount) throw fail(400, 'الشعبة غير موجودة. اختر شعبة أخرى.');
  } catch (error) {
    if (error.constraint === 'users_student_login_name_idx') throw fail(409, 'هذا الاسم مستخدم. اكتب اسمك الكامل أو أضف جزءًا يميّزه.');
    throw error;
  }
}

export async function findLoginAccount(query, body) {
  const byName = Object.hasOwn(body ?? {}, 'name');
  const identifier = byName ? body.name : body?.email;
  if (typeof identifier !== 'string' || !identifier.trim() || identifier.length > (byName ? 70 : 254)) return;
  const value = byName ? identifier.trim().replace(/\s+/gu, ' ') : identifier.trim().toLowerCase();
  const { rows } = await query(byName
    ? `SELECT id,email,role,password_hash FROM users WHERE role='student' AND ${loginKey('name')}=${loginKey('$1::text')}`
    : "SELECT id,email,role,password_hash FROM users WHERE role IN ('admin','representative') AND email=$1", [value]);
  return rows[0];
}

export function installAccountProfileRoutes(app, { query, requireUser, wrap, fail, admin }) {
  app.get('/api/auth/student-groups', wrap(async (_req, res) => {
    const { rows } = await query('SELECT id,name FROM student_groups ORDER BY name,id');
    res.json(rows);
  }));

  async function rename(id, value, studentOnly = false) {
    const name = accountName(value, fail);
    try {
      const { rows: [user] } = await query(`
        WITH changed AS (
          UPDATE users SET name=$2 WHERE id=$1 AND (NOT $3::boolean OR role='student')
          RETURNING id,name,email,role
        ), teachers AS (
          UPDATE invites i SET name=c.name FROM changed c WHERE c.role='teacher' AND i.email=c.email
        ), representatives AS (
          UPDATE representative_invites i SET name=c.name FROM changed c
          WHERE c.role='representative' AND i.email=c.email
        )
        SELECT id,name FROM changed
      `, [id, name, studentOnly]);
      if (!user) throw fail(studentOnly ? 403 : 404, 'الحساب غير متاح للتعديل.');
      return user;
    } catch (error) {
      if (error.constraint === 'users_student_login_name_idx') throw fail(409, 'هذا الاسم مستخدم لطالب آخر. اختر اسمًا يميّز الحساب.');
      throw error;
    }
  }

  app.patch('/api/me/name', requireUser, wrap(async (req, res) => {
    if (req.actor.role !== 'student') throw fail(403, 'تعديل الاسم من الحساب متاح للطالب.');
    res.json(await rename(req.actor.id, req.body?.name, true));
  }));

  app.patch('/api/me/group', requireUser, wrap(async (req, res) => {
    if (req.actor.role !== 'student') throw fail(403, 'اختيار الشعبة متاح للطالب.');
    const groupId = req.body?.groupId;
    if (!validUUID(groupId)) throw fail(400, 'اختر شعبتك.');
    const { rowCount } = await query(`
      INSERT INTO student_group_members(group_id,student_id)
      SELECT g.id,u.id FROM student_groups g CROSS JOIN users u
      WHERE g.id=$1 AND u.id=$2 AND u.role='student'
      ON CONFLICT(student_id) DO UPDATE SET group_id=EXCLUDED.group_id
    `, [groupId, req.actor.id]);
    if (!rowCount) throw fail(404, 'الشعبة غير موجودة.');
    res.json({ groupId });
  }));

  app.get('/api/admin/accounts', requireUser, wrap(async (req, res) => {
    admin(req);
    const { rows } = await query(`
      SELECT u.id,CASE WHEN u.role='teacher' THEN NULL ELSE u.email END AS email,COALESCE(i.name,ri.name,u.name) AS name,u.role,g.name AS "groupName"
      FROM users u LEFT JOIN invites i ON u.role='teacher' AND i.email=u.email
      LEFT JOIN representative_invites ri ON u.role='representative' AND ri.email=u.email
      LEFT JOIN student_group_members gm ON gm.student_id=u.id
      LEFT JOIN student_groups g ON g.id=gm.group_id
      ORDER BY name,u.id
    `);
    res.json(rows);
  }));

  app.patch('/api/admin/accounts/:id/name', requireUser, wrap(async (req, res) => {
    admin(req);
    if (!validUUID(req.params.id)) throw fail(400, 'الحساب غير صالح.');
    res.json(await rename(req.params.id, req.body?.name));
  }));
}
