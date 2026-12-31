import { initCurriculumLibrary, installCurriculumLibrary } from './curriculum-library.js';
import { installTeacherCodeSchema, normalizeTeacherCode, openTeacherCode, sealTeacherCode } from './teacher-codes.js';
import { migrateStudentAccounts, registerStudent, findLoginAccount, installAccountProfileRoutes } from './student-accounts.js';
import { installChannelMemberRoutes } from './channel-members.js';
import { initLectureStudy, installLectureStudyRoutes, startLectureStudyWorker } from './lecture-study.js';
import {validUUID} from './attendance-policy.js';
import {canRepresentativeManageChannel} from './representative-policy.js';
import { validateChannelPoll, validatePollChoice } from './channel-poll-policy.js';
import { getPushPublicKey, validSubscription, sendWebPush } from './web-push.js';
import { sendMedia } from './media-response.js';
import { createLectureAudioStore } from './lecture-audio-store.js';
import { provisionAdmins } from './admin-bootstrap.js';
import { createQuestionsRouter, initQuestionTables } from './questions.js';
import { createAttendanceRouter, initAttendanceTables } from './attendance.js';
import { applyJumada1448Correction } from './hijri-calendar.js';
import express from 'express';
import pg from 'pg';
import multer from 'multer';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, randomUUID, scrypt as rawScrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scrypt = promisify(rawScrypt);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
const app = express();
const audioStore = createLectureAudioStore();
app.disable('x-powered-by');
// Railway terminates HTTPS at its proxy and forwards the original scheme.
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '128kb' }));
const id = () => randomUUID();
const fail = (status, message) => Object.assign(new Error(message), { status });
const emailKey = value => String(value || '').trim().toLowerCase();
const clean = (value, max) => String(value || '').trim().slice(0, max + 1);
const valid = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const hash = async password => { const salt = randomBytes(16).toString('hex'); return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`; };
const verify = async (password, stored) => { const [salt, digest] = stored.split(':'); const actual = await scrypt(password, salt, 64); const expected = Buffer.from(digest, 'hex'); return actual.length === expected.length && timingSafeEqual(actual, expected); };
const digestToken = token => createHash('sha256').update(token).digest('hex');
const query = (sql, args=[]) => pool.query(sql,args);
const wrap = handler => async (req,res,next) => { try { await handler(req,res,next); } catch (error) { next(error); } };
const authLimit = rateLimit({ windowMs: 15*60*1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/api/auth/login', authLimit);
app.use(['/api/auth/teacher-login','/api/auth/representative-login'], rateLimit({ windowMs: 15*60*1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api/auth/register', authLimit);
app.use('/api/auth/account', authLimit);
app.use('/api/auth', (req,res,next) => { if (req.method !== 'GET') { const origin=req.get('origin'); if (origin && origin !== `${req.protocol}://${req.get('host')}` && origin !== process.env.PUBLIC_ORIGIN) return next(fail(403,'مصدر الطلب غير مسموح.')); } next(); });
app.use('/api', (req,res,next) => { if (req.method !== 'GET' && req.method !== 'HEAD') { const origin=req.get('origin'); if (origin && origin !== `${req.protocol}://${req.get('host')}` && origin !== process.env.PUBLIC_ORIGIN) return next(fail(403,'مصدر الطلب غير مسموح.')); } next(); });
function namedCookie(req,name) { return String(req.headers.cookie || '').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1); }
function cookie(req) { return namedCookie(req,'school_session'); }
const deviceToken=req=>namedCookie(req,'school_device');
const cookieOptions={httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',maxAge:30*86400000};
async function addDeviceAccount(req,res,userId){
 let token=deviceToken(req);
 // If a browser has no registered device, its first account establishes its device identity.
 if(!token){ token=randomBytes(32).toString('hex');res.cookie('school_device',token,cookieOptions); }
 await query(`INSERT INTO device_accounts(device_hash,user_id,expires_at) VALUES($1,$2,now()+interval '30 days') ON CONFLICT(device_hash,user_id) DO UPDATE SET expires_at=EXCLUDED.expires_at`,[digestToken(token),userId]);
 return token;
}
async function linkedAccounts(req, overrideToken){
 const token=overrideToken||deviceToken(req);if(!token)return [];
 const {rows}=await query(`SELECT u.id,u.name,CASE WHEN u.role IN ('teacher','representative') THEN NULL ELSE u.email END AS email,u.role FROM device_accounts d JOIN users u ON u.id=d.user_id WHERE d.device_hash=$1 AND d.expires_at>now() AND (u.role NOT IN ('teacher','representative') OR (u.role='teacher' AND EXISTS(SELECT 1 FROM invites i WHERE i.email=u.email AND i.active)) OR (u.role='representative' AND EXISTS(SELECT 1 FROM representative_invites r WHERE r.email=u.email AND r.active))) ORDER BY u.name,u.email`,[digestToken(token)]);return rows;
}
async function actor(req) { const token=cookie(req); if (!token) return null; const {rows}=await query(`SELECT u.id,u.email,u.name,u.role,i.name AS invited_name,i.subjects,i.active,gm.group_id AS "groupId" FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN invites i ON i.email=u.email LEFT JOIN student_group_members gm ON gm.student_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now()`,[digestToken(token)]); const user=rows[0]; if(!user) return null; if(user.role==='admin') return { ...user, role:'admin', subjects:[] }; if(user.role==='representative'){ const {rows:rep}=await query('SELECT group_id AS "groupId", active FROM representative_invites WHERE email=$1',[user.email]);if(!rep[0]?.active)return null;return {...user,role:'representative',groupId:rep[0].groupId,subjects:[]}; } if(user.role==='teacher' && user.invited_name && user.active) return {...user,role:'teacher',name:user.invited_name,subjects:user.subjects}; return {...user,role:'student',subjects:[]}; }
const requireUser = wrap(async (req,res,next) => { req.actor=await actor(req); if(!req.actor) throw fail(401,'سجّل الدخول أولاً.'); next(); });
const admin = req => { if(req.actor.role!=='admin') throw fail(403,'هذه العملية للمدير فقط.'); };
const teaches = (req,subject) => { if(req.actor.role!=='teacher' || !req.actor.subjects.includes(subject)) throw fail(403,'هذه المادة غير معتمدة لحسابك.'); };
async function representativeCanManage(req,channelId){return canRepresentativeManageChannel(req.actor,channelId,query);}
async function owner(req,table,resource) { const {rows}=await query(`SELECT * FROM ${table} WHERE id=$1`,[resource]); const item=rows[0]; if(!item) throw fail(404,'العنصر غير موجود.'); if(req.actor.role!=='admin') { const channelId=table==='lectures'?item.channel_id:item.id; if(!(await representativeCanManage(req,channelId))){if(item.owner_id!==req.actor.id) throw fail(403,'ليست لديك صلاحية على هذا العنصر.'); teaches(req,item.subject);} } return item; }
async function session(res,userId) { const token=randomBytes(32).toString('hex'); await query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'30 days\')',[digestToken(token),userId]); res.cookie('school_session',token,cookieOptions); }
let hashTeacherCode;
async function init() {
 if(!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
 await query(`CREATE TABLE IF NOT EXISTS users(id uuid PRIMARY KEY,email text UNIQUE NOT NULL,name text NOT NULL,password_hash text NOT NULL,role text NOT NULL DEFAULT 'student',created_at timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS sessions(token_hash text PRIMARY KEY,user_id uuid REFERENCES users(id) ON DELETE CASCADE,expires_at timestamptz NOT NULL);
 CREATE TABLE IF NOT EXISTS device_accounts(device_hash text NOT NULL,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at timestamptz NOT NULL,PRIMARY KEY(device_hash,user_id));
 CREATE TABLE IF NOT EXISTS device_push_endpoints(device_hash text NOT NULL,endpoint text NOT NULL,PRIMARY KEY(device_hash,endpoint));
 CREATE TABLE IF NOT EXISTS invites(email text PRIMARY KEY,name text NOT NULL,subjects jsonb NOT NULL,active boolean NOT NULL DEFAULT true,code_hash text);
 CREATE TABLE IF NOT EXISTS channels(id uuid PRIMARY KEY,handle text UNIQUE NOT NULL,name text NOT NULL,subject text NOT NULL,book text NOT NULL,description text NOT NULL DEFAULT '',owner_id uuid REFERENCES users(id),teacher_name text NOT NULL,created_at timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS memberships(user_id uuid REFERENCES users(id) ON DELETE CASCADE,channel_id uuid REFERENCES channels(id) ON DELETE CASCADE,PRIMARY KEY(user_id,channel_id));
 CREATE TABLE IF NOT EXISTS posts(id uuid PRIMARY KEY,channel_id uuid REFERENCES channels(id) ON DELETE CASCADE,owner_id uuid REFERENCES users(id),text text NOT NULL DEFAULT '',image bytea,image_type text,created_at timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS channel_polls(post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,question text NOT NULL,options jsonb NOT NULL);
 CREATE TABLE IF NOT EXISTS channel_poll_votes(post_id uuid NOT NULL REFERENCES channel_polls(post_id) ON DELETE CASCADE,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,option_index smallint NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(post_id,user_id));
 CREATE INDEX IF NOT EXISTS channel_poll_votes_post_idx ON channel_poll_votes(post_id);
 CREATE TABLE IF NOT EXISTS lectures(id uuid PRIMARY KEY,title text NOT NULL,subject text NOT NULL,book text NOT NULL,description text NOT NULL DEFAULT '',owner_id uuid REFERENCES users(id),teacher_name text NOT NULL,created_at timestamptz DEFAULT now());
 ALTER TABLE lectures ADD COLUMN IF NOT EXISTS channel_id uuid REFERENCES channels(id) ON DELETE SET NULL;
 CREATE INDEX IF NOT EXISTS lectures_channel_id_idx ON lectures(channel_id);
 CREATE TABLE IF NOT EXISTS media(id uuid PRIMARY KEY,lecture_id uuid REFERENCES lectures(id) ON DELETE CASCADE,kind text NOT NULL,mime text NOT NULL,content bytea NOT NULL,UNIQUE(lecture_id,kind)); ALTER TABLE invites ADD COLUMN IF NOT EXISTS code_hash text;`);
 await query(`CREATE TABLE IF NOT EXISTS notifications(id uuid PRIMARY KEY,student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,sender_id uuid REFERENCES users(id) ON DELETE SET NULL,message text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),read_at timestamptz);
 CREATE TABLE IF NOT EXISTS push_subscriptions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,endpoint text NOT NULL UNIQUE,subscription jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id);
 CREATE TABLE IF NOT EXISTS student_groups(id uuid PRIMARY KEY,name text NOT NULL UNIQUE,created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS student_group_members(group_id uuid NOT NULL REFERENCES student_groups(id) ON DELETE CASCADE,student_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(group_id,student_id));
 CREATE TABLE IF NOT EXISTS representative_invites(email text PRIMARY KEY,name text NOT NULL,group_id uuid NOT NULL REFERENCES student_groups(id) ON DELETE RESTRICT,active boolean NOT NULL DEFAULT true,code_hash text NOT NULL);`);
 await query(`ALTER TABLE media ADD COLUMN IF NOT EXISTS object_key text;
 CREATE TABLE IF NOT EXISTS lecture_audio_cleanup (object_key text PRIMARY KEY, available_at timestamptz NOT NULL DEFAULT now() + interval '3 hours');
 CREATE OR REPLACE FUNCTION enqueue_lecture_audio_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  IF OLD.object_key IS NOT NULL THEN
    IF TG_OP = 'DELETE' THEN
      INSERT INTO lecture_audio_cleanup(object_key) VALUES (OLD.object_key) ON CONFLICT DO NOTHING;
    ELSIF OLD.object_key IS DISTINCT FROM NEW.object_key THEN
      INSERT INTO lecture_audio_cleanup(object_key) VALUES (OLD.object_key) ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  RETURN NULL;
 END;
 $$;
 DROP TRIGGER IF EXISTS enqueue_lecture_audio_cleanup ON media;
 CREATE TRIGGER enqueue_lecture_audio_cleanup AFTER UPDATE OF object_key OR DELETE ON media
 FOR EACH ROW EXECUTE FUNCTION enqueue_lecture_audio_cleanup();`);
 await migrateStudentAccounts(query);
 // The same web-push endpoint can belong to several separate accounts on one device.
 await query('ALTER TABLE push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_endpoint_key');
 await query('CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_user_idx ON push_subscriptions(endpoint,user_id)');
 // Representatives are students for roster/attendance purposes, while retaining their limited role.
 await query(`INSERT INTO student_group_members(group_id,student_id)
 SELECT ri.group_id,u.id FROM users u JOIN representative_invites ri ON ri.email=u.email
 WHERE u.role='representative' AND ri.active
 ON CONFLICT(student_id) DO UPDATE SET group_id=EXCLUDED.group_id`);
 await provisionAdmins({ query, hash, verify, id });
 await query(`ALTER TABLE representative_invites ADD COLUMN IF NOT EXISTS login_code_hash text;
 ALTER TABLE representative_invites ADD COLUMN IF NOT EXISTS login_code_sealed text;
 CREATE UNIQUE INDEX IF NOT EXISTS representative_login_code_unique ON representative_invites(login_code_hash);`);
 hashTeacherCode = await installTeacherCodeSchema(pool);
 await initQuestionTables(query);
 await initAttendanceTables(query);
 await initLectureStudy(query);
 await initCurriculumLibrary(query);
 await applyJumada1448Correction(pool);
}
// Delivery is best effort: publishing content must never fail because a push provider is offline.
async function pushToStudents(studentIdsSql, params, notification) {
  if (!getPushPublicKey()) return;
  try {
    const {rows}=await query(`SELECT ps.id,ps.subscription,ps.user_id AS "userId",u.name AS "studentName" FROM push_subscriptions ps JOIN users u ON u.id=ps.user_id WHERE u.role='student' AND ps.user_id IN (${studentIdsSql})`,params);
    await Promise.allSettled(rows.map(async item => {
      try {
        const url=new URL(notification.url||'/', 'https://school.local');url.searchParams.set('account',item.userId);const result=await sendWebPush(item.subscription,{...notification,title:`${item.studentName} • ${notification.title||'إشعار المدرسة'}`,url:url.pathname+url.search});
        if(result.gone) await query('DELETE FROM push_subscriptions WHERE id=$1',[item.id]);
        else if(!result.ok && !result.disabled) console.warn('Push provider returned',result.status);
      } catch(e) { console.warn('Push delivery failed:',e.message); }
    }));
  } catch(e) { console.warn('Push lookup failed:',e.message); }
}
function pushChannel(channelId,notification) {
  void pushToStudents('SELECT user_id FROM memberships WHERE channel_id=$1',[channelId],notification);
}
function pushStudent(studentId,notification) { void pushToStudents('SELECT $1::uuid',[studentId],notification); }
app.get('/api/push/key', requireUser,wrap(async(req,res)=>res.json({publicKey:(await linkedAccounts(req)).some(a=>a.role==='student')||req.actor.role==='student'?getPushPublicKey():null})));
app.post('/api/push/subscriptions',requireUser,wrap(async(req,res)=>{
  if(!getPushPublicKey())throw fail(503,'الإشعارات غير مفعلة على الخادم.');
  if(!validSubscription(req.body))throw fail(400,'بيانات الاشتراك غير صالحة.');
  const ids=[...new Set((await linkedAccounts(req)).filter(a=>a.role==='student').map(a=>a.id))];
  if(req.actor.role==='student'&&!ids.includes(req.actor.id))ids.push(req.actor.id);
  if(!ids.length)throw fail(403,'أضف حساب طالب أولاً لتفعيل إشعاراته.');
  for(const studentId of ids)await query(`INSERT INTO push_subscriptions(id,user_id,endpoint,subscription) VALUES($1,$2,$3,$4)
    ON CONFLICT(endpoint,user_id) DO UPDATE SET subscription=EXCLUDED.subscription`,[id(),studentId,req.body.endpoint,JSON.stringify(req.body)]);
  if(deviceToken(req))await query('INSERT INTO device_push_endpoints(device_hash,endpoint) VALUES($1,$2) ON CONFLICT DO NOTHING',[digestToken(deviceToken(req)),req.body.endpoint]);
  // Remove outdated device associations when an account was removed from this device.
  await query('DELETE FROM push_subscriptions WHERE endpoint=$1 AND NOT(user_id=ANY($2::uuid[]))',[req.body.endpoint,ids]);
  res.status(201).json({ok:true,accounts:ids.length});
}));
app.delete('/api/push/subscriptions',requireUser,wrap(async(req,res)=>{
  const endpoint=String(req.body?.endpoint||'');
  if(endpoint){const ids=(await linkedAccounts(req)).map(a=>a.id);if(!ids.includes(req.actor.id))ids.push(req.actor.id);await query('DELETE FROM push_subscriptions WHERE endpoint=$1 AND user_id=ANY($2::uuid[])',[endpoint,ids]);}
  res.json({ok:true});
}));
installCurriculumLibrary(app, { query, requireUser, wrap, fail, admin });
app.get('/api/health',(_req,res)=>res.json({ok:true}));
app.post('/api/auth/register',wrap(async(req,res)=>{
 const userId = id();
 await registerStudent({ query, hash, fail, userId, body: req.body });
 await addDeviceAccount(req,res,userId); await session(res,userId);
 res.status(201).json({ok:true});
}));
app.post('/api/auth/teacher-login', wrap(async (req, res) => {
 const code = normalizeTeacherCode(req.body?.code);
 const { rows } = /^[0-9]{6,20}$/.test(code) ? await query(`
   SELECT u.id FROM invites i JOIN users u ON u.email=i.email
   WHERE i.login_code_hash=$1 AND i.active AND u.role='teacher'
 `, [await hashTeacherCode(code)]) : { rows: [] };
 if (!rows.length) throw fail(401, 'رمز الأستاذ غير صحيح.');
 await addDeviceAccount(req,res,rows[0].id);
 await session(res,rows[0].id);
 res.set('Cache-Control','no-store').json({ok:true});
}));
app.post('/api/auth/representative-login', wrap(async (req, res) => {
 const code = normalizeTeacherCode(req.body?.code);
 const {rows} = /^[0-9]{6,20}$/.test(code) ? await query(`
  SELECT u.id FROM representative_invites ri JOIN users u USING(email)
  WHERE ri.login_code_hash=$1 AND ri.active AND u.role='representative'
 `,[await hashTeacherCode(code)]) : {rows:[]};
 if(!rows.length)throw fail(401,'رمز الممثل غير صحيح.');
 await addDeviceAccount(req,res,rows[0].id);
 await session(res,rows[0].id);
 res.set('Cache-Control','no-store').json({ok:true});
}));
app.post('/api/auth/login',wrap(async(req,res)=>{
 const password=req.body?.password;
 const account=typeof password==='string' && password.length>0 && password.length<=128
   ? await findLoginAccount(query,req.body) : null;
 if(!account || !(await verify(password,account.password_hash))) throw fail(401,'تحقّق من بيانات تسجيل الدخول وكلمة المرور.');
 if(account.role==='representative')throw fail(401,'سجّل الدخول برمز ممثل الشعبة المعطى من الإدارة.');
 await addDeviceAccount(req,res,account.id); await session(res,account.id); res.json({ok:true});
}));
installAccountProfileRoutes(app, { query, requireUser, wrap, fail, admin });
app.get('/api/auth/accounts',wrap(async(req,res)=>{
  const current=await actor(req);const token=current&&!deviceToken(req)?await addDeviceAccount(req,res,current.id):deviceToken(req);res.json({activeId:current?.id||null,accounts:await linkedAccounts(req,token)});
}));
app.post('/api/auth/switch',wrap(async(req,res)=>{
  const target=String(req.body?.accountId||'');
  if(!validUUID(target))throw fail(400,'الحساب غير صالح.');
  const accounts=await linkedAccounts(req);
  if(!accounts.some(a=>a.id===target))throw fail(403,'الحساب غير مضاف على هذا الجهاز أو انتهت صلاحيته.');
  const old=cookie(req);if(old)await query('DELETE FROM sessions WHERE token_hash=$1',[digestToken(old)]);
  await session(res,target);res.json({ok:true});
}));
app.post('/api/auth/logout',wrap(async(req,res)=>{
  const token=cookie(req);let userId=null;
  if(token){const {rows}=await query('DELETE FROM sessions WHERE token_hash=$1 RETURNING user_id',[digestToken(token)]);userId=rows[0]?.user_id;}
  if(userId&&deviceToken(req)){await query('DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint IN (SELECT endpoint FROM device_push_endpoints WHERE device_hash=$2)',[userId,digestToken(deviceToken(req))]);await query('DELETE FROM device_accounts WHERE device_hash=$1 AND user_id=$2',[digestToken(deviceToken(req)),userId]);}
  res.clearCookie('school_session',{path:'/'});res.json({ok:true});
}));
app.post('/api/auth/logout-all',requireUser,wrap(async(req,res)=>{
  const token=deviceToken(req);if(token){const ids=(await linkedAccounts(req)).map(a=>a.id);if(ids.length)await query('DELETE FROM push_subscriptions WHERE user_id=ANY($1::uuid[]) AND endpoint IN (SELECT endpoint FROM device_push_endpoints WHERE device_hash=$2)',[ids,digestToken(token)]);await query('DELETE FROM device_push_endpoints WHERE device_hash=$1',[digestToken(token)]);await query('DELETE FROM device_accounts WHERE device_hash=$1',[digestToken(token)]);}
  const active=cookie(req);if(active)await query('DELETE FROM sessions WHERE token_hash=$1',[digestToken(active)]);
  res.clearCookie('school_session',{path:'/'});res.clearCookie('school_device',{path:'/'});res.json({ok:true});
}));
app.delete('/api/auth/account',requireUser,wrap(async(req,res)=>{
 const password=req.body?.password;
 if(typeof password!=='string'||!password) throw fail(400,'أدخل كلمة المرور لتأكيد حذف الحساب.');
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  if(req.actor.role==='representative') await client.query('SELECT email FROM representative_invites WHERE email=$1 FOR UPDATE',[req.actor.email]);
  const {rows}=await client.query('SELECT email,role,password_hash FROM users WHERE id=$1 FOR UPDATE',[req.actor.id]);
  if(!rows.length) throw fail(401,'سجّل الدخول أولاً.');
  if(rows[0].role==='admin') throw fail(403,'هذا الحساب تتحكم به إدارة المدرسة.');
  if (rows[0].role === 'teacher' || rows[0].role === 'representative') {
    const table = rows[0].role === 'teacher' ? 'invites' : 'representative_invites';
    const code = normalizeTeacherCode(password);
    const { rowCount } = /^[0-9]{6,20}$/.test(code)
      ? await client.query(`SELECT 1 FROM ${table} WHERE email=$1 AND active AND login_code_hash=$2`, [rows[0].email,await hashTeacherCode(code)])
      : { rowCount: 0 };
    if (!rowCount) throw fail(401,'رمز الدخول غير صحيح.');
  } else if (!(await verify(password,rows[0].password_hash))) throw fail(401,'كلمة المرور غير صحيحة.');
  if(rows[0].role==='teacher') await client.query('DELETE FROM invites WHERE email=$1',[rows[0].email]);
  if(rows[0].role==='representative') await client.query('DELETE FROM representative_invites WHERE email=$1',[rows[0].email]);
  await deleteAccountRecords(client,req.actor.id);
  await client.query('COMMIT');
 } catch(error) { await client.query('ROLLBACK'); throw error; }
 finally { client.release(); }
 res.clearCookie('school_session',{path:'/'});
 res.json({ok:true});
}));
app.get('/api/me',requireUser,wrap(async(req,res)=>{ const {id,email,name,role,subjects,groupId}=req.actor; res.json({id,email:['teacher','representative'].includes(role) ? null : email,name,role,subjects,groupId}); }));
app.get('/api/data',requireUser,wrap(async(req,res)=>{ const user=req.actor; const [c,l,j,i,n]=await Promise.all([query(`SELECT id,handle,name,subject,book,description,owner_id AS "ownerId",teacher_name AS "teacherName",created_at AS "createdAt",(CASE WHEN $1::text='admin' OR owner_id=$2 OR EXISTS(SELECT 1 FROM memberships WHERE user_id=$2 AND channel_id=channels.id) THEN COALESCE(counts.total,0) ELSE 0 END) AS "postCount" FROM channels LEFT JOIN (SELECT channel_id,count(*)::int AS total FROM posts GROUP BY channel_id) counts ON counts.channel_id=channels.id ORDER BY created_at DESC`,[user.role,user.id]),query(`SELECT l.id,l.title,l.subject,l.book,l.description,l.owner_id AS "ownerId",l.teacher_name AS "teacherName",l.channel_id AS "channelId",c.name AS "channelName",l.created_at AS "createdAt",EXISTS(SELECT 1 FROM media m WHERE m.lecture_id=l.id AND kind='audio') AS "hasAudio",EXISTS(SELECT 1 FROM media m WHERE m.lecture_id=l.id AND kind='pdf') AS "hasPdf" FROM lectures l LEFT JOIN channels c ON c.id=l.channel_id WHERE ($1::text='admin' OR ($1::text='teacher' AND (l.owner_id=$2 OR c.owner_id=$2)) OR ($1::text IN ('student','representative') AND l.channel_id IS NOT NULL AND EXISTS(SELECT 1 FROM memberships mb WHERE mb.user_id=$2 AND mb.channel_id=l.channel_id))) ORDER BY l.created_at DESC`,[user.role,user.id]),query('SELECT channel_id FROM memberships WHERE user_id=$1',[user.id]),user.role==='admin'?query(`SELECT u.id,i.name,i.active,i.login_code_hash IS NOT NULL AS "hasCode" FROM invites i JOIN users u ON u.email=i.email AND u.role='teacher' WHERE i.active ORDER BY i.name`):Promise.resolve({rows:[]}),query('SELECT id,message,created_at AS "createdAt",read_at AS "readAt" FROM notifications WHERE student_id=$1 ORDER BY created_at DESC LIMIT 100',[user.id])]); res.json({channels:c.rows,lectures:l.rows.map(x=>({...x,audioUrl:x.hasAudio?`/api/lectures/${x.id}/media/audio`:'',pdfUrl:x.hasPdf?`/api/lectures/${x.id}/media/pdf`:''})),joined:j.rows.map(x=>x.channel_id),invites:i.rows,notifications:n.rows}); }));
app.use('/api/attendance',requireUser,createAttendanceRouter({query,pool,id}));
app.get('/api/admin/representatives',requireUser,wrap(async(req,res)=>{
 admin(req);
 const {rows}=await query(`SELECT COALESCE(ri.email,u.email) AS email, COALESCE(ri.name,u.name) AS name,
 COALESCE(ri.group_id,gm.group_id) AS "groupId",g.name AS "groupName",COALESCE(ri.active,false) AS active,u.id AS "userId",ri.login_code_hash,ri.login_code_sealed
 FROM representative_invites ri FULL JOIN (SELECT id,email,name FROM users WHERE role='representative') u ON u.email=ri.email
 LEFT JOIN student_group_members gm ON gm.student_id=u.id
 LEFT JOIN student_groups g ON g.id=COALESCE(ri.group_id,gm.group_id)
 ORDER BY name,email`);
 res.set('Cache-Control','private, no-store').json(rows.map(({login_code_hash,login_code_sealed,...row}) => ({
  ...row, hasCode:Boolean(login_code_hash), code:openTeacherCode(login_code_sealed,login_code_hash),
 })));
}));
app.post('/api/admin/representatives',requireUser,wrap(async(req,res)=>{
 admin(req);
 const {groupId,active,identifier}=req.body;
 const name=clean(req.body.name,70),code=normalizeTeacherCode(req.body.code);
 if(!valid(name,70)||!validUUID(groupId)||((!identifier||code)&&!/^\d{6,20}$/.test(code))) {
  throw fail(400,'أدخل اسم الممثل وشعبته ورمزًا من ٦ إلى ٢٠ رقمًا.');
 }
 const codeHash=code?await hashTeacherCode(code):null;
 const sealed=codeHash?sealTeacherCode(code,codeHash):null;
 if(codeHash&&!sealed)throw fail(503,'تهيئة مفتاح عرض رموز الدخول مطلوبة.');
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const {rowCount:group}=await client.query('SELECT 1 FROM student_groups WHERE id=$1 FOR KEY SHARE',[groupId]);
  if(!group)throw fail(400,'الشعبة غير موجودة.');
  const userId=id();
  const email=identifier?emailKey(identifier):`${userId}@representatives.invalid`;
  const {rows:[invite]}=await client.query('SELECT login_code_hash FROM representative_invites WHERE email=$1 FOR UPDATE',[email]);
  const {rows:[account]}=await client.query('SELECT id,role FROM users WHERE email=$1 FOR UPDATE',[email]);
  if(account&&account.role!=='representative')throw fail(409,'هذا المعرّف تابع لحساب آخر.');
  if(identifier&&!account&&!invite)throw fail(404,'حساب الممثل غير موجود.');
  if(!codeHash&&!invite?.login_code_hash)throw fail(400,'عيّن رمز الدخول لهذا الممثل.');
  if(account)await client.query('UPDATE users SET name=$2 WHERE id=$1',[account.id,name]);
  else await client.query("INSERT INTO users (id,email,name,password_hash,role) VALUES($1,$2,$3,'','representative')",[userId,email,name]);
  await client.query(`INSERT INTO representative_invites(email,name,group_id,active,code_hash,login_code_hash,login_code_sealed)
   VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(email) DO UPDATE SET name=EXCLUDED.name,group_id=EXCLUDED.group_id,
   active=EXCLUDED.active,login_code_hash=COALESCE(EXCLUDED.login_code_hash,representative_invites.login_code_hash),
   login_code_sealed=COALESCE(EXCLUDED.login_code_sealed,representative_invites.login_code_sealed)`,
   [email,name,groupId,active!==false,digestToken(userId),codeHash,sealed]);
  await client.query(`INSERT INTO student_group_members(group_id,student_id) VALUES($1,$2)
   ON CONFLICT(student_id) DO UPDATE SET group_id=EXCLUDED.group_id`,[groupId,account?.id||userId]);
  await client.query('COMMIT');
 }catch(error){
  await client.query('ROLLBACK');
  if(error.constraint==='representative_login_code_unique')throw fail(409,'هذا الرمز مستخدم لممثل آخر.');
  throw error;
 }finally{client.release();}
 res.set('Cache-Control','no-store').json({ok:true});
}));
app.delete('/api/admin/representatives/:email',requireUser,wrap(async(req,res)=>{
 admin(req);
 const email=emailKey(req.params.email);
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const {rowCount:invites}=await client.query('SELECT email FROM representative_invites WHERE email=$1 FOR UPDATE',[email]);
  const {rows:[account]}=await client.query('SELECT id,role FROM users WHERE email=$1 FOR UPDATE',[email]);
  if(account&&account.role!=='representative')throw fail(409,'هذا البريد تابع لحساب آخر.');
  if(!invites&&!account)throw fail(404,'الممثل غير موجود.');
  if(account)await deleteAccountRecords(client,account.id);
  await client.query('DELETE FROM representative_invites WHERE email=$1',[email]);
  await client.query('COMMIT');
 } catch(error){await client.query('ROLLBACK');throw error;} finally{client.release();}
 res.json({ok:true});
}));
app.get('/api/admin/channel-teachers',requireUser,wrap(async(req,res)=>{ admin(req); const {rows}=await query(`SELECT u.id,i.name,i.subjects FROM users u JOIN invites i ON i.email=u.email WHERE u.role='teacher' AND i.active=true ORDER BY i.name,u.email`); res.json(rows); }));
app.get('/api/admin/students',requireUser,wrap(async(req,res)=>{ admin(req); const {rows}=await query(`SELECT u.id,u.name,u.email,u.created_at AS "createdAt",u.role,g.id AS "groupId",g.name AS "groupName",COALESCE(json_agg(DISTINCT c.subject) FILTER(WHERE c.subject IS NOT NULL),'[]'::json) AS subjects,COUNT(DISTINCT m.channel_id)::int AS "channelCount" FROM users u LEFT JOIN memberships m ON m.user_id=u.id LEFT JOIN channels c ON c.id=m.channel_id LEFT JOIN student_group_members gm ON gm.student_id=u.id LEFT JOIN student_groups g ON g.id=gm.group_id WHERE u.role IN ('student','representative') GROUP BY u.id,g.id ORDER BY u.created_at DESC`); res.json(rows); }));
app.get('/api/admin/student-groups',requireUser,wrap(async(req,res)=>{ admin(req); const {rows}=await query(`SELECT g.id,g.name,g.created_at AS "createdAt",COUNT(gm.student_id)::int AS "studentCount" FROM student_groups g LEFT JOIN student_group_members gm ON gm.group_id=g.id GROUP BY g.id ORDER BY g.created_at DESC`);res.json(rows); }));
app.post('/api/admin/student-groups',requireUser,wrap(async(req,res)=>{ admin(req);const name=clean(req.body?.name,80);if(!valid(name,80))throw fail(400,'اكتب اسم المجموعة بحد أقصى ٨٠ حرفًا.');try{const {rows}=await query('INSERT INTO student_groups(id,name) VALUES($1,$2) RETURNING id,name,created_at AS "createdAt"',[id(),name]);res.status(201).json({...rows[0],studentCount:0});}catch(e){if(e.code==='23505')throw fail(409,'توجد مجموعة بهذا الاسم مسبقًا.');throw e;} }));
app.get('/api/admin/student-groups/unassigned',requireUser,wrap(async(req,res)=>{admin(req);const {rows}=await query(`SELECT u.id,u.name,u.email,u.created_at AS "createdAt" FROM users u LEFT JOIN student_group_members gm ON gm.student_id=u.id WHERE u.role='student' AND gm.student_id IS NULL ORDER BY u.name`);res.json(rows);}));
app.get('/api/admin/student-groups/:id/students',requireUser,wrap(async(req,res)=>{admin(req);const {rows:groups}=await query('SELECT id,name FROM student_groups WHERE id=$1',[req.params.id]);if(!groups.length)throw fail(404,'المجموعة غير موجودة.');const {rows:students}=await query(`SELECT u.id,u.name,u.email,u.role,gm.created_at AS "addedAt",
 COALESCE(subjects.items,'[]'::json) AS subjects
 FROM student_group_members gm JOIN users u ON u.id=gm.student_id
 LEFT JOIN LATERAL (
   SELECT json_agg(DISTINCT c.subject ORDER BY c.subject) AS items
   FROM memberships m JOIN channels c ON c.id=m.channel_id WHERE m.user_id=u.id
 ) subjects ON true
 WHERE gm.group_id=$1 ORDER BY u.name`,[req.params.id]);res.json({group:groups[0],students});}));
app.post('/api/admin/student-groups/:id/members', requireUser, wrap(async (req, res) => {
 admin(req);
 const { id: groupId } = req.params;
 const { studentIds } = req.body ?? {};
 if (!validUUID(groupId)) throw fail(400, 'معرّف المجموعة غير صالح.');
 if (!Array.isArray(studentIds) || !studentIds.length || studentIds.length > 500 || !studentIds.every(validUUID)) {
  throw fail(400, 'اختر من طالب واحد إلى ٥٠٠ طالب.');
 }
 const ids = [...new Set(studentIds.map(studentId => studentId.toLowerCase()))];
 const client = await pool.connect();
 try {
  await client.query('BEGIN');
  const group = await client.query('SELECT id FROM student_groups WHERE id=$1 FOR KEY SHARE', [groupId]);
  if (!group.rowCount) throw fail(404, 'المجموعة غير موجودة.');
  const students = await client.query(
   "SELECT id FROM users WHERE id=ANY($1::uuid[]) AND role='student' ORDER BY id FOR UPDATE", [ids],
  );
  if (students.rowCount !== ids.length) throw fail(400, 'بعض الحسابات المحددة غير موجودة أو ليست حسابات طلاب.');
  const result = await client.query(`
   INSERT INTO student_group_members (group_id, student_id)
   SELECT $1, student_id FROM unnest($2::uuid[]) AS students(student_id)
   ON CONFLICT (student_id) DO UPDATE SET group_id=EXCLUDED.group_id, created_at=now()
   WHERE student_group_members.group_id IS DISTINCT FROM EXCLUDED.group_id
  `, [groupId, ids]);
  await client.query('COMMIT');
  res.json({ ok:true, added:result.rowCount });
 } catch (error) {
  await client.query('ROLLBACK');
  throw error;
 } finally {
  client.release();
 }
}));

app.delete('/api/admin/student-groups/:groupId/members/:studentId',requireUser,wrap(async(req,res)=>{admin(req);const {rows:member}=await query('SELECT role FROM users WHERE id=$1',[req.params.studentId]);if(member[0]?.role==='representative')throw fail(403,'شعبة الممثل تتغير من قائمة ممثلي الشعب فقط.');const {rowCount}=await query('DELETE FROM student_group_members WHERE group_id=$1 AND student_id=$2',[req.params.groupId,req.params.studentId]);if(!rowCount)throw fail(404,'الطالب غير موجود في هذه المجموعة.');res.json({ok:true});}));
app.delete('/api/admin/student-groups/:id',requireUser,wrap(async(req,res)=>{admin(req);const {rowCount:hasLessons}=await query('SELECT 1 FROM attendance_lessons WHERE group_id=$1 LIMIT 1',[req.params.id]);if(hasLessons)throw fail(409,'لا يمكن حذف شعبة لها سجلات حضور؛ احتفظ بها لأجل التقارير السابقة.');const {rowCount}=await query('DELETE FROM student_groups WHERE id=$1',[req.params.id]);if(!rowCount)throw fail(404,'المجموعة غير موجودة.');res.json({ok:true});}));
app.get('/api/admin/students/:id',requireUser,wrap(async(req,res)=>{ admin(req); const {rows}=await query(`SELECT u.id,u.name,u.email,u.role,u.created_at AS "createdAt",g.name AS "groupName"
 FROM users u LEFT JOIN student_group_members gm ON gm.student_id=u.id
 LEFT JOIN student_groups g ON g.id=gm.group_id
 WHERE u.id=$1 AND u.role IN ('student','representative')`,[req.params.id]);if(!rows.length)throw fail(404,'الطالب غير موجود.');const {rows:channels}=await query(`SELECT c.id,c.name,c.subject,c.book,c.handle FROM memberships m JOIN channels c ON c.id=m.channel_id WHERE m.user_id=$1 ORDER BY c.subject,c.name`,[req.params.id]);res.json({...rows[0],channels}); }));
async function deleteAccountRecords(client,userId){
 await client.query('DELETE FROM posts WHERE owner_id=$1',[userId]);
 await client.query('DELETE FROM channels WHERE owner_id=$1',[userId]);
 await client.query('DELETE FROM lectures WHERE owner_id=$1',[userId]);
 await client.query('DELETE FROM users WHERE id=$1',[userId]);
}
app.delete('/api/admin/students/:id',requireUser,wrap(async(req,res)=>{
 admin(req);
 const client=await pool.connect();
 try { await client.query('BEGIN');
  const {rows}=await client.query('SELECT id,name FROM users WHERE id=$1 AND role=$2 FOR UPDATE',[req.params.id,'student']);
  if(!rows.length)throw fail(404,'حساب الطالب غير موجود.');
  if(req.body?.confirmName!==rows[0].name)throw fail(400,'اكتب اسم الطالب نفسه لتأكيد الحذف.');
  await deleteAccountRecords(client,rows[0].id);
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 res.json({ok:true});
}));
app.delete('/api/admin/teachers/:email',requireUser,wrap(async(req,res)=>{
 admin(req);
 const email=emailKey(req.params.email);
 if(emailKey(req.body?.confirmEmail)!==email)throw fail(400,'اكتب بريد الأستاذ نفسه لتأكيد الحذف.');
 const client=await pool.connect();
 try {await client.query('BEGIN');
  const {rows:invites}=await client.query('SELECT email FROM invites WHERE email=$1 FOR UPDATE',[email]);
  if(!invites.length)throw fail(404,'الأستاذ غير موجود في قائمة الدعوات.');
  const {rows:users}=await client.query('SELECT id,role FROM users WHERE email=$1 FOR UPDATE',[email]);
  if(users.length&&users[0].role!=='teacher')throw fail(409,'هذا البريد تابع لحساب آخر؛ لم يُحذف شيء.');
  if(users.length)await deleteAccountRecords(client,users[0].id);
  await client.query('DELETE FROM invites WHERE email=$1',[email]);
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 res.json({ok:true});
}));
app.post('/api/admin/students/:id/notifications',requireUser,wrap(async(req,res)=>{ admin(req);const message=String(req.body.message||'').trim();if(message.length<1||message.length>1000)throw fail(400,'اكتب إشعارًا من ١ إلى ١٠٠٠ حرف.');const {rowCount}=await query(`SELECT 1 FROM users WHERE id=$1 AND role IN ('student','representative')`,[req.params.id]);if(!rowCount)throw fail(404,'الطالب غير موجود.');await query(`INSERT INTO notifications(id,student_id,sender_id,message) VALUES($1,$2,$3,$4)`,[id(),req.params.id,req.actor.id,message]);pushStudent(req.params.id,{title:'إشعار من إدارة المدرسة',body:message,url:'/?page=notifications'});res.status(201).json({ok:true}); }));
app.patch('/api/notifications/:id/read',requireUser,wrap(async(req,res)=>{ const {rowCount}=await query(`UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND student_id=$2`,[req.params.id,req.actor.id]);if(!rowCount)throw fail(404,'الإشعار غير موجود.');res.json({ok:true}); }));
app.get('/api/channels/:id/posts',requireUser,wrap(async(req,res)=>{ const {rows:channels}=await query('SELECT owner_id FROM channels WHERE id=$1',[req.params.id]); if(!channels.length) throw fail(404,'القناة غير موجودة.'); if(req.actor.role!=='admin' && channels[0].owner_id!==req.actor.id) { const {rowCount}=await query('SELECT 1 FROM memberships WHERE user_id=$1 AND channel_id=$2',[req.actor.id,req.params.id]); if(!rowCount) throw fail(403,'انضم إلى القناة أولاً.'); } const {rows}=await query('SELECT p.id,p.text,p.created_at AS "createdAt",p.image IS NOT NULL AS "hasImage",COALESCE(u.name,c.teacher_name) AS "authorName" FROM posts p JOIN channels c ON c.id=p.channel_id LEFT JOIN users u ON u.id=p.owner_id WHERE p.channel_id=$1 ORDER BY p.created_at ASC,p.id ASC',[req.params.id]);
 const {rows:pollRows}=await query(`SELECT cp.post_id AS "postId",cp.question,cp.options,v.user_id AS "voterId",v.option_index AS "optionIndex" FROM channel_polls cp JOIN posts p ON p.id=cp.post_id LEFT JOIN channel_poll_votes v ON v.post_id=cp.post_id WHERE p.channel_id=$1`,[req.params.id]);
 const polls=new Map();for(const vote of pollRows){let poll=polls.get(vote.postId);if(!poll){poll={question:vote.question,options:vote.options,counts:vote.options.map(()=>0),total:0,myVote:null};polls.set(vote.postId,poll);}if(vote.voterId && Number.isInteger(vote.optionIndex) && poll.counts[vote.optionIndex]!==undefined){poll.counts[vote.optionIndex]++;poll.total++;if(vote.voterId===req.actor.id)poll.myVote=vote.optionIndex;}}
 res.json(rows.map(x=>({...x,imageUrl:x.hasImage?`/api/posts/${x.id}/image`:'',poll:polls.get(x.id)||null}))); }));
app.get('/api/admin/teacher-codes', requireUser, wrap(async (req, res) => {
 admin(req);
 const { rows } = await query(`
   SELECT u.id, i.login_code_hash, i.login_code_sealed
   FROM invites i JOIN users u ON u.email=i.email AND u.role='teacher'
   WHERE i.active AND i.login_code_sealed IS NOT NULL
 `);
 res.set('Cache-Control','private, no-store').json(Object.fromEntries(
   rows.map(row => [row.id, openTeacherCode(row.login_code_sealed,row.login_code_hash)])
 ));
}));

app.post('/api/admin/teacher-codes', requireUser, wrap(async (req, res) => {
 admin(req);
 const { teacherId, name } = req.body ?? {};
 const code = normalizeTeacherCode(req.body?.code);
 if (!valid(name,70) || (teacherId && !validUUID(teacherId)) ||
     ((!teacherId || code) && !/^[0-9]{6,20}$/.test(code))) {
   throw fail(400,'أدخل اسم الأستاذ ورمزًا من ٦ إلى ٢٠ رقمًا.');
 }
 const codeHash = code ? await hashTeacherCode(code) : null;
 const sealedCode = codeHash ? sealTeacherCode(code,codeHash) : null;
 if (codeHash && !sealedCode) throw fail(503,'عرض رمز الأستاذ يحتاج إلى تهيئة مفتاح التشفير على الخادم.');
 try {
   if (teacherId) {
     const result = await query(`
       WITH updated AS (
         UPDATE invites i SET name=$2, login_code_hash=COALESCE($3,i.login_code_hash), login_code_sealed=COALESCE($4,i.login_code_sealed)
         FROM users u WHERE u.id=$1 AND u.role='teacher' AND i.email=u.email AND i.active RETURNING u.id
       ) UPDATE users SET name=$2 WHERE id IN (SELECT id FROM updated)
     `, [teacherId,name.trim(),codeHash,sealedCode]);
     if (!result.rowCount) throw fail(404,'حساب الأستاذ غير موجود.');
   } else {
     const teacher = id();
     await query(`
       WITH created AS (
         INSERT INTO users(id,email,name,password_hash,role)
         VALUES($1,$2,$3,'','teacher') RETURNING email
       ) INSERT INTO invites(email,name,subjects,active,login_code_hash,login_code_sealed)
         SELECT email,$3,'[]'::jsonb,true,$4,$5 FROM created
     `, [teacher,`${teacher}@teachers.invalid`,name.trim(),codeHash,sealedCode]);
   }
 } catch (error) {
   if (error.constraint === 'invites_login_code_unique') throw fail(409,'هذا الرمز مستخدم لأستاذ آخر.');
   throw error;
 }
 res.set('Cache-Control','no-store').json({ok:true});
}));
app.post('/api/channels',requireUser,wrap(async(req,res)=>{
 const {name,subject,book,description='',handle,teacherId}=req.body;
 if(!valid(name,70)||!valid(subject,80)||!valid(book,100)||typeof description!=='string'||description.length>180||!/^([a-z][a-z0-9_]{3,23})$/.test(handle)) throw fail(400,'تحقق من اسم القناة والكتاب والمعرّف.');
 let assignedId=req.actor.id,assignedName=req.actor.name;
 if(req.actor.role==='admin') {
  if(teacherId===null || teacherId===undefined || teacherId==='') { assignedId=req.actor.id; assignedName=req.actor.name; } else {
  if(typeof teacherId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(teacherId)) throw fail(400,'اختر الأستاذ صاحب القناة.');
  const {rows}=await query(`SELECT u.id,i.name,i.subjects FROM users u JOIN invites i ON i.email=u.email WHERE u.id=$1 AND u.role='teacher' AND i.active=true`,[teacherId]);
  const teacher=rows[0];
  if(!teacher) throw fail(400,'الأستاذ غير مسجّل أو حسابه غير مفعّل.');
  assignedId=teacher.id;assignedName=teacher.name;
  }
 } else { teaches(req,subject); }
 const channelId=id();
 try { await query(`
   WITH granted AS (
     UPDATE invites i SET subjects=i.subjects || jsonb_build_array($4::text)
     FROM users u WHERE $9::boolean AND u.id=$7 AND u.role='teacher' AND i.email=u.email AND NOT (i.subjects ? $4)
   ) INSERT INTO channels(id,handle,name,subject,book,description,owner_id,teacher_name)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8)
 `,[channelId,handle,name.trim(),subject,book.trim(),description.trim(),assignedId,assignedName,req.actor.role==='admin']); }
 catch(e){if(e.code==='23505')throw fail(409,'هذا المعرّف مستخدم لقناة أخرى.');throw e;}
 res.status(201).json({id:channelId});
}));
app.patch('/api/channels/:id',requireUser,wrap(async(req,res)=>{
 const {name,handle,book}=req.body||{};
 const description=req.body?.description??'';
 const normalized=typeof handle==='string'?handle.trim().replace(/^@/,'').toLowerCase():'';
 if(!valid(name,70)||!valid(book,100)||typeof description!=='string'||description.length>180||!/^([a-z][a-z0-9_]{3,23})$/.test(normalized))throw fail(400,'تحقق من اسم القناة والكتاب والمعرّف.');
 const {rows}=await query('SELECT id,owner_id FROM channels WHERE id=$1',[req.params.id]);
 if(!rows.length)throw fail(404,'القناة غير موجودة.');
 if(req.actor.role!=='admin' && !(req.actor.role==='teacher'&&rows[0].owner_id===req.actor.id))throw fail(403,'تعديل معلومات القناة متاح للإدارة أو للأستاذ صاحب القناة فقط.');
 try {await query('UPDATE channels SET name=$1,handle=$2,book=$3,description=$4 WHERE id=$5',[name.trim(),normalized,book.trim(),description.trim(),req.params.id]);}
 catch(error){if(error.code==='23505')throw fail(409,'هذا المعرّف مستخدم لقناة أخرى.');throw error;}
 res.json({ok:true});
}));
app.delete('/api/channels/:id',requireUser,wrap(async(req,res)=>{ if(req.actor.role==='representative')throw fail(403,'الممثل لا يستطيع حذف القناة.'); await owner(req,'channels',req.params.id); await query('DELETE FROM channels WHERE id=$1',[req.params.id]); res.json({ok:true}); }));
installChannelMemberRoutes(app, { query, requireUser, wrap, fail, admin, owner });

app.post('/api/channels/:id/join',requireUser,wrap(async(req,res)=>{ const {rowCount}=await query('SELECT 1 FROM channels WHERE id=$1',[req.params.id]); if(!rowCount) throw fail(404,'القناة غير موجودة.'); await query('INSERT INTO memberships(user_id,channel_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[req.actor.id,req.params.id]); res.json({ok:true}); }));
app.delete('/api/channels/:id/join',requireUser,wrap(async(req,res)=>{ await query('DELETE FROM memberships WHERE user_id=$1 AND channel_id=$2',[req.actor.id,req.params.id]); res.json({ok:true}); }));
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:25*1024*1024,files:1}});
const lectureUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:100*1024*1024,files:1}});
app.post('/api/channels/:id/posts',requireUser,upload.single('image'),wrap(async(req,res)=>{ if(!(await representativeCanManage(req,req.params.id)))await owner(req,'channels',req.params.id); const body=clean(req.body.text,3000),file=req.file; if(body.length>3000 || (!body&&!file) || (file && (!['image/png','image/jpeg','image/webp'].includes(file.mimetype)||file.size>5*1024*1024))) throw fail(400,'تحقّق من محتوى المنشور والصورة المرفقة.'); await query('INSERT INTO posts(id,channel_id,owner_id,text,image,image_type) VALUES($1,$2,$3,$4,$5,$6)',[id(),req.params.id,req.actor.id,body,file?.buffer||null,file?.mimetype||null]); pushChannel(req.params.id,{title:'منشور جديد في قناة',body:body.slice(0,150)||'نشر الأستاذ صورة جديدة في القناة',url:'/?page=channels'});res.status(201).json({ok:true}); }));
app.post('/api/channels/:id/polls',requireUser,wrap(async(req,res)=>{
 if(!(await representativeCanManage(req,req.params.id)))await owner(req,'channels',req.params.id);
 const {question,options}=validateChannelPoll(req.body);
 const client=await pool.connect();const postId=id();
 try{await client.query('BEGIN');await client.query('INSERT INTO posts(id,channel_id,owner_id,text) VALUES($1,$2,$3,$4)',[postId,req.params.id,req.actor.id,'']);await client.query('INSERT INTO channel_polls(post_id,question,options) VALUES($1,$2,$3::jsonb)',[postId,question,JSON.stringify(options)]);await client.query('COMMIT');}
 catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 pushChannel(req.params.id,{title:'استفتاء جديد في القناة',body:question.slice(0,150),url:'/?page=channels'});
 res.status(201).json({ok:true,id:postId});
}));
app.post('/api/polls/:id/vote',requireUser,wrap(async(req,res)=>{
 const {rows}=await query(`SELECT cp.options,p.channel_id,c.owner_id FROM channel_polls cp JOIN posts p ON p.id=cp.post_id JOIN channels c ON c.id=p.channel_id WHERE cp.post_id=$1`,[req.params.id]);
 const poll=rows[0];if(!poll)throw fail(404,'الاستفتاء غير موجود.');
 if(req.actor.role!=='admin' && poll.owner_id!==req.actor.id){const {rowCount}=await query('SELECT 1 FROM memberships WHERE user_id=$1 AND channel_id=$2',[req.actor.id,poll.channel_id]);if(!rowCount)throw fail(403,'يجب الانضمام إلى القناة أولاً.');}
 const choice=validatePollChoice(req.body?.optionIndex,poll.options);
 await query(`INSERT INTO channel_poll_votes(post_id,user_id,option_index) VALUES($1,$2,$3) ON CONFLICT(post_id,user_id) DO UPDATE SET option_index=EXCLUDED.option_index,created_at=now()`,[req.params.id,req.actor.id,choice]);
 res.json({ok:true});
}));
app.delete('/api/posts/:id',requireUser,wrap(async(req,res)=>{ const {rows}=await query('SELECT c.* FROM posts p JOIN channels c ON c.id=p.channel_id WHERE p.id=$1',[req.params.id]); if(!rows.length) throw fail(404,'المنشور غير موجود.'); if(req.actor.role!=='admin' && !(await representativeCanManage(req,rows[0].id))){if(rows[0].owner_id!==req.actor.id)throw fail(403,'غير مسموح.');teaches(req,rows[0].subject);} await query('DELETE FROM posts WHERE id=$1',[req.params.id]); res.json({ok:true}); }));
app.get('/api/posts/:id/image',requireUser,wrap(async(req,res)=>{ const {rows}=await query('SELECT p.image,p.image_type,p.channel_id,c.owner_id FROM posts p JOIN channels c ON c.id=p.channel_id WHERE p.id=$1',[req.params.id]); const p=rows[0]; if(!p?.image) throw fail(404,'الصورة غير موجودة.'); if(req.actor.role!=='admin' && p.owner_id!==req.actor.id){ const {rowCount}=await query('SELECT 1 FROM memberships WHERE user_id=$1 AND channel_id=$2',[req.actor.id,p.channel_id]);if(!rowCount)throw fail(403,'غير مسموح.');}res.type(p.image_type);res.set('Cache-Control','private, no-store');res.send(p.image); }));
async function lectureChannel(req,channelId){ if(!channelId) throw fail(400,'اختر القناة التي تريد نشر المحاضرة فيها.'); const {rows}=await query('SELECT id,subject,book,owner_id FROM channels WHERE id=$1',[channelId]); const channel=rows[0]; if(!channel) throw fail(404,'القناة المحددة غير موجودة.'); if(req.actor.role!=='admin' && !(await representativeCanManage(req,channel.id))){ if(req.actor.role!=='teacher'||channel.owner_id!==req.actor.id) throw fail(403,'يمكنك نشر المحاضرة في قنواتك أنت فقط.'); teaches(req,channel.subject); } return channel; }
async function authorizeLectureRead(req,lecture){ if(req.actor.role==='admin'||lecture.owner_id===req.actor.id)return; if(req.actor.role==='teacher' && lecture.channel_id && (await query('SELECT 1 FROM channels WHERE id=$1 AND owner_id=$2',[lecture.channel_id,req.actor.id])).rowCount)return; if(['student','representative'].includes(req.actor.role)&&lecture.channel_id){ const {rowCount}=await query('SELECT 1 FROM memberships WHERE user_id=$1 AND channel_id=$2',[req.actor.id,lecture.channel_id]); if(rowCount)return; } throw fail(403,'هذه المحاضرة مخصصة لطلاب القناة المنضمّين إليها.'); }
app.post('/api/lectures',requireUser,wrap(async(req,res)=>{ const {title,channelId,book,description=''}=req.body; const channel=await lectureChannel(req,channelId); if(!valid(title,100)||!valid(book,100)||typeof description!=='string'||description.length>500)throw fail(400,'بيانات المحاضرة غير مكتملة.');const lectureId=id();await query('INSERT INTO lectures(id,title,subject,book,description,owner_id,teacher_name,channel_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[lectureId,title.trim(),channel.subject,book.trim(),description.trim(),req.actor.id,req.actor.name,channel.id]);pushChannel(channel.id,{title:'محاضرة جديدة',body:title.trim(),url:`/?page=lectures&lecture=${lectureId}`});res.status(201).json({id:lectureId}); }));
app.put('/api/lectures/:id',requireUser,wrap(async(req,res)=>{ const item=await owner(req,'lectures',req.params.id); const channel=await lectureChannel(req,req.body.channelId);if(!valid(req.body.title,100)||!valid(req.body.book,100)||typeof req.body.description!=='string'||req.body.description.length>500)throw fail(400,'بيانات المحاضرة غير صالحة.');await query('UPDATE lectures SET title=$1,subject=$2,book=$3,description=$4,channel_id=$5 WHERE id=$6',[req.body.title.trim(),channel.subject,req.body.book.trim(),req.body.description.trim(),channel.id,item.id]);res.json({ok:true}); }));
app.delete('/api/lectures/:id',requireUser,wrap(async(req,res)=>{ await owner(req,'lectures',req.params.id);await query('DELETE FROM lectures WHERE id=$1',[req.params.id]);res.json({ok:true}); }));
app.post('/api/lectures/:id/media/:kind',requireUser,wrap(async(req,res,next)=>{ await owner(req,'lectures',req.params.id);next(); }),lectureUpload.single('file'),wrap(async(req,res)=>{
 const {kind,id:lectureId}=req.params, file=req.file;
 if(!file||!file.size||!['audio','pdf'].includes(kind)||kind==='pdf'&&(file.mimetype!=='application/pdf'||file.size>25*1024*1024)||kind==='audio'&&!/^audio\/[a-z0-9.+_-]+$/i.test(file.mimetype)) throw fail(400,'نوع الملف غير مدعوم أو حجمه أكبر من المسموح.');
 const useBucket = kind === 'audio' && (audioStore || process.env.NODE_ENV === 'production');
 if (useBucket && !audioStore) throw fail(503, 'مخزن التسجيلات غير متاح حاليًا. حاول مرة أخرى لاحقًا.');
 let objectKey = null;
 if (useBucket) {
  try { objectKey = await audioStore.put(lectureId, file); }
  catch (error) {
    console.warn('Lecture audio upload failed:', error.name, error.$metadata?.httpStatusCode);
    throw fail(503, 'تعذّر حفظ التسجيل الصوتي. حاول مرة أخرى لاحقًا.');
  }
 }
 try {
  await query('INSERT INTO media(id,lecture_id,kind,mime,content,object_key) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(lecture_id,kind) DO UPDATE SET mime=$4,content=$5,object_key=$6',[id(),lectureId,kind,file.mimetype,objectKey ? Buffer.alloc(0) : file.buffer,objectKey]);
 } catch (error) {
  // Queue unreferenced uploads without deleting a file if the commit outcome is unknown.
  if (objectKey) {
    try { await query('INSERT INTO lecture_audio_cleanup(object_key) SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM media WHERE object_key=$1) ON CONFLICT DO NOTHING',[objectKey]); }
    catch { console.warn('Lecture audio cleanup could not be queued'); }
  }
  throw error;
 }
 res.json({ok:true});
}));
app.get('/api/lectures/:id/media/:kind',requireUser,wrap(async(req,res)=>{
 if(!['audio','pdf'].includes(req.params.kind)) throw fail(404,'نوع الملف غير موجود.');
 const {rows:items}=await query('SELECT id,owner_id,channel_id FROM lectures WHERE id=$1',[req.params.id]);
 if(!items.length) throw fail(404,'المحاضرة غير موجودة.');
 await authorizeLectureRead(req,items[0]);
 const {rows}=await query('SELECT mime,content,object_key FROM media WHERE lecture_id=$1 AND kind=$2',[req.params.id,req.params.kind]);
 const media=rows[0];
 if(!media) throw fail(404,'الملف غير موجود.');
 res.set('Cache-Control','private, no-store');
 if (media.object_key) {
  if (!audioStore) throw fail(503, 'مخزن التسجيلات غير متاح حاليًا.');
  return res.redirect(307, await audioStore.playbackUrl(media.object_key, req.method));
 }
 res.type(media.mime);
 res.set('Content-Disposition',`inline; filename="lecture-${req.params.id}.${req.params.kind==='pdf'?'pdf':'audio'}"`);
 sendMedia(req,res,media.content);
}));
installLectureStudyRoutes(app, { query, requireUser, wrap, fail, authorizeLectureRead, representativeCanManage, teaches });
app.use('/api/questions',createQuestionsRouter({query,id,requireUser,fail,pushStudent}));
app.use('/api',(req,res)=>res.status(404).json({error:'الطلب غير موجود.'}));
const dist=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../dist');
app.use(express.static(dist,{index:false}));
app.use((req,res)=>res.sendFile(path.join(dist,'index.html')));
app.use((err,req,res,next)=>{ if(err.code==='LIMIT_FILE_SIZE')return res.status(413).json({error:'الملف أكبر من الحجم المسموح لهذه العملية.'}); if(err.name==='MulterError')return res.status(400).json({error:'عدد الملفات أو بيانات الرفع غير صالحة.'}); if(err.code==='23503'||err.code==='22P02')return res.status(400).json({error:'بيانات الطلب غير صالحة.'});if(err.status)return res.status(err.status).json({error:err.message});console.error(err);res.status(500).json({error:'حدث خطأ في الخادم.'}); });
await init();
startLectureStudyWorker(query, audioStore);
if (audioStore) {
 const cleanAudio = async () => {
  try {
   const { rows } = await query('SELECT object_key FROM lecture_audio_cleanup WHERE available_at <= now() ORDER BY available_at LIMIT 20');
   for (const {object_key} of rows) {
    try {
     await audioStore.remove(object_key);
     await query('DELETE FROM lecture_audio_cleanup WHERE object_key=$1', [object_key]);
    } catch (error) { console.warn('Lecture audio cleanup failed:', error.name); }
   }
  } catch (error) { console.warn('Lecture audio cleanup lookup failed:', error.name); }
 };
 const runAudioCleanup = () => { void cleanAudio().finally(() => setTimeout(runAudioCleanup, 15 * 60_000).unref()); };
 runAudioCleanup();
 audioStore.check().then(() => console.info('Lecture audio bucket reachable')).catch(error => console.warn('Lecture audio bucket check failed:', error.name, error.$metadata?.httpStatusCode));
} else if (process.env.NODE_ENV === 'production') console.warn('Lecture audio bucket configuration is missing');
app.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('School server listening'));
