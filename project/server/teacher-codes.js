import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);

export function normalizeTeacherCode(value) {
  return typeof value === 'string' ? value.trim()
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x6f0)) : '';
}

export async function installTeacherCodeSchema(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS teacher_code_settings (
        singleton boolean PRIMARY KEY CHECK (singleton), salt text NOT NULL
      );
      ALTER TABLE invites ADD COLUMN IF NOT EXISTS login_code_hash text;
      CREATE UNIQUE INDEX IF NOT EXISTS invites_login_code_unique ON invites(login_code_hash);
    `);
    await client.query('INSERT INTO teacher_code_settings VALUES (true,$1) ON CONFLICT DO NOTHING', [randomBytes(32).toString('hex')]);
    // The legacy email column still links permissions to accounts. Give teachers
    // synthetic keys while keeping their UUIDs and all session and device rows.
    await client.query(`
      UPDATE invites i SET email=u.id::text || '@teachers.invalid', code_hash=NULL
      FROM users u WHERE i.email=u.email AND u.role='teacher' AND u.email NOT LIKE '%@teachers.invalid';
      UPDATE users SET email=id::text || '@teachers.invalid', password_hash=''
      WHERE role='teacher' AND email NOT LIKE '%@teachers.invalid';
      WITH pending AS MATERIALIZED (
        SELECT i.email, i.name, gen_random_uuid() AS id FROM invites i
        WHERE NOT EXISTS (SELECT 1 FROM users u WHERE i.email=u.email AND u.role='teacher')
      ), created AS (
        INSERT INTO users (id,email,name,password_hash,role)
        SELECT id,id::text || '@teachers.invalid',name,'','teacher' FROM pending RETURNING id,email
      )
      UPDATE invites i SET email=c.email, code_hash=NULL
      FROM pending p JOIN created c ON c.id=p.id WHERE i.email=p.email;
    `);
    const { rows: [settings] } = await client.query('SELECT salt FROM teacher_code_settings WHERE singleton');
    await client.query('COMMIT');
    return code => derive(code, settings.salt, 32).then(hash => hash.toString('hex'));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
