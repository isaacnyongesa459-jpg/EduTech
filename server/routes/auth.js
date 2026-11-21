const { Router } = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { query } = require('../db/query');
const { audit } = require('../services/audit');

const router = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Try again later.' } });
const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) });

function requireAuth(req, res, next) {
  if (!req.session?.admin) return res.status(401).json({ error: 'Sign in required.' });
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session?.admin) return res.status(401).json({ error: 'Sign in required.' });
    if (!roles.includes(req.session.admin.role)) return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    next();
  };
}

function ensureCsrf(req, res, next) {
  if (['GET','HEAD','OPTIONS'].includes(req.method)) return next();
  const allowed = new Set((process.env.ALLOWED_ORIGINS || '').split(',').map((x)=>x.trim()).filter(Boolean));
  const origin=req.get('origin');
  if(origin && !allowed.has(origin)) return res.status(403).json({error:'Request origin is not allowed.'});
  if(req.path==='/login') return next();
  const supplied=req.get('x-csrf-token');
  const expected=req.session?.csrfToken;
  if(!supplied || !expected) return res.status(403).json({error:'Missing CSRF token.'});
  const a=Buffer.from(supplied), b=Buffer.from(expected);
  if(a.length!==b.length || !crypto.timingSafeEqual(a,b)) return res.status(403).json({error:'Invalid CSRF token.'});
  next();
}

router.get('/csrf', (req,res) => {
  if(!req.session.csrfToken) req.session.csrfToken=crypto.randomBytes(32).toString('base64url');
  res.json({csrfToken:req.session.csrfToken});
});

router.post('/login',loginLimiter,async(req,res,next)=>{
  try {
    const parsed=loginSchema.safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:'Enter a valid email and password.'});
    const email=parsed.data.email.trim().toLowerCase();
    const result=await query('SELECT id,name,email,password_hash,role,active FROM administrators WHERE email=$1',[email]);
    const admin=result.rows[0];
    if(!admin || !admin.active || !(await bcrypt.compare(parsed.data.password,admin.password_hash))) {
      await audit(null,'auth.login_failed','administrator',null,{email},req.ip).catch(()=>{});
      return res.status(401).json({error:'Email or password is incorrect.'});
    }
    await new Promise((resolve,reject)=>req.session.regenerate((error)=>error?reject(error):resolve()));
    req.session.admin={id:admin.id,name:admin.name,email:admin.email,role:admin.role};
    req.session.csrfToken=crypto.randomBytes(32).toString('base64url');
    await audit(admin.id,'auth.login','administrator',admin.id,{},req.ip);
    res.json({admin:req.session.admin,csrfToken:req.session.csrfToken});
  }catch(error){next(error);}
});

router.get('/me',requireAuth,(req,res)=>res.json({admin:req.session.admin,csrfToken:req.session.csrfToken}));
router.post('/logout',requireAuth,(req,res,next)=>{
  const admin=req.session.admin;
  req.session.destroy(async(error)=>{
    if(error)return next(error);
    res.clearCookie('edutech.sid');
    await audit(admin.id,'auth.logout','administrator',admin.id,{},req.ip).catch(()=>{});
    res.json({ok:true});
  });
});

module.exports={router,requireAuth,requireRole,ensureCsrf};
