import { validUUID } from './attendance-policy.js';

const studentRoles = "('student', 'representative')";

export function installChannelMemberRoutes(app, { query, requireUser, wrap, fail, admin, owner }) {
  const members = '/api/channels/:id/members';

  async function requireChannelManager(req) {
    if (!['admin', 'teacher', 'representative'].includes(req.actor.role)) {
      throw fail(403, 'إدارة أعضاء القناة للمخوّلين فقط.');
    }
    if (!validUUID(req.params.id)) throw fail(400, 'معرّف القناة غير صالح.');
    await owner(req, 'channels', req.params.id);
  }

  app.get(members, requireUser, wrap(async (req, res) => {
    await requireChannelManager(req);
    const { rows } = await query(
      `SELECT u.id, u.name, u.role, g.name AS "groupName",
              CASE WHEN $2 THEN u.email END AS email
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN student_group_members gm ON gm.student_id = u.id
       LEFT JOIN student_groups g ON g.id = gm.group_id
       WHERE m.channel_id = $1 AND u.role IN ${studentRoles}
       ORDER BY u.name, u.id`,
      [req.params.id, req.actor.role === 'admin'],
    );
    res.json(rows);
  }));

  app.get(members + '/available', requireUser, wrap(async (req, res) => {
    admin(req);
    await requireChannelManager(req);
    const { rows } = await query(
      `SELECT u.id, u.name, u.email, u.role, g.name AS "groupName"
       FROM users u
       LEFT JOIN student_group_members gm ON gm.student_id = u.id
       LEFT JOIN student_groups g ON g.id = gm.group_id
       WHERE u.role IN ${studentRoles}
         AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id AND m.channel_id = $1)
       ORDER BY u.name, u.email`,
      [req.params.id],
    );
    res.json(rows);
  }));

  app.post(members, requireUser, wrap(async (req, res) => {
    admin(req);
    await requireChannelManager(req);
    const { studentIds } = req.body ?? {};
    if (!Array.isArray(studentIds) || !studentIds.length || studentIds.length > 500 || !studentIds.every(validUUID)) {
      throw fail(400, 'اختر من طالب واحد إلى ٥٠٠ طالب.');
    }
    const ids = [...new Set(studentIds.map(id => id.toLowerCase()))];
    const { rows: [result] } = await query(
      `WITH eligible AS (
         SELECT id FROM users WHERE id = ANY($2::uuid[]) AND role IN ${studentRoles}
       ), added AS (
         INSERT INTO memberships (user_id, channel_id)
         SELECT id, $1 FROM eligible
         WHERE (SELECT count(*) FROM eligible) = cardinality($2::uuid[])
         ON CONFLICT DO NOTHING
         RETURNING user_id
       )
       SELECT (SELECT count(*)::int FROM eligible) AS eligible,
              (SELECT count(*)::int FROM added) AS added`,
      [req.params.id, ids],
    );
    if (result.eligible !== ids.length) throw fail(404, 'أحد الحسابات المختارة غير موجود في سجل الطلاب.');
    res.json({ added: result.added });
  }));

  app.delete(members + '/:studentId', requireUser, wrap(async (req, res) => {
    await requireChannelManager(req);
    if (!validUUID(req.params.studentId)) throw fail(400, 'معرّف الطالب غير صالح.');
    await query(
      `DELETE FROM memberships m USING users u
       WHERE u.id = m.user_id AND m.channel_id = $1 AND m.user_id = $2
         AND u.role IN ${studentRoles}`,
      [req.params.id, req.params.studentId],
    );
    res.json({ ok: true });
  }));
}
