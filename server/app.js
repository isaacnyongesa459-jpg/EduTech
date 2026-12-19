const path=require('node:path');
const crypto=require('node:crypto');
const express=require('express');
const helmet=require('helmet');
const cors=require('cors');
const session=require('express-session');
const pgSession=require('connect-pg-simple')(session);
const {rateLimit}=require('express-rate-limit');
const {router:authRouter,ensureCsrf}=require('./routes/auth');
const {router:webhookRouter}=require('./whatsapp/webhook');
const {router:resourceRouter}=require('./routes/resources');
const {router:catalogRouter}=require('./routes/catalog');
const {router:adminRouter}=require('./routes/admin');
const {router:administratorsRouter}=require('./routes/administrators');
const pool=require('./db/pool');

function createApp(){
 const app=express();
 const production=process.env.NODE_ENV==='production';
 if(production && process.env.TRUST_PROXY)app.set('trust proxy',Number(process.env.TRUST_PROXY)||1);
 app.disable('x-powered-by');
 app.use((req,res,next)=>{
  const incoming=req.get('X-Request-Id');
  req.requestId=/^[A-Za-z0-9._-]{8,128}$/.test(incoming||'')?incoming:crypto.randomUUID();
  res.set('X-Request-Id',req.requestId);
  next();
 });
 app.use(helmet({contentSecurityPolicy:production?undefined:false,crossOriginEmbedderPolicy:false}));
 const origins=(process.env.ALLOWED_ORIGINS||'http://localhost:5173').split(',').map(x=>x.trim()).filter(Boolean);
 app.use(cors({origin:(origin,callback)=>{if(!origin||origins.includes(origin))return callback(null,true);callback(new Error('Origin is not allowed by CORS.'));},credentials:true,methods:['GET','POST','PATCH','PUT','DELETE','OPTIONS'],allowedHeaders:['Content-Type','X-CSRF-Token']}));
 app.use(express.json({limit:'1mb',verify:(req,res,buf)=>{req.rawBody=Buffer.from(buf);}}));
 const sessionSecret=process.env.SESSION_SECRET;
 if(!sessionSecret || sessionSecret.length<32)throw new Error('SESSION_SECRET must contain at least 32 characters.');
 app.use(session({
  name:'edutech.sid',secret:sessionSecret,resave:false,saveUninitialized:false,rolling:true,
  store:new pgSession({pool,tableName:'user_sessions',createTableIfMissing:true,pruneSessionInterval:900}),
  cookie:{httpOnly:true,sameSite:'lax',secure:production,maxAge:8*60*60*1000,path:'/'},
  proxy:production&&Boolean(process.env.TRUST_PROXY)
 }));
 app.get('/healthz/live',(req,res)=>res.json({ok:true,service:'edutech',status:'live'}));
 app.get('/healthz',async(req,res)=>{try{await pool.query('SELECT 1');res.json({ok:true,service:'edutech',database:'available'});}catch(error){res.status(503).json({ok:false,service:'edutech',database:'unavailable'});}});
 app.use('/api/whatsapp',rateLimit({windowMs:60_000,limit:180,standardHeaders:'draft-7',legacyHeaders:false}),webhookRouter);
 app.use('/api/auth',ensureCsrf,authRouter);
 app.use('/api',ensureCsrf);
 app.use('/api/resources',resourceRouter);
 app.use('/api/catalog',catalogRouter);
 app.use('/api/admin',adminRouter);
 app.use('/api/administrators',administratorsRouter);
 app.use('/api', (req,res)=>res.status(404).json({error:'API route not found.',requestId:req.requestId}));
 app.use((error,req,res,next)=>{
  const status=error.status||error.statusCode||500;
  console.error(JSON.stringify({level:'error',event:'http_request_failed',requestId:req.requestId,path:req.path,status,message:error.message}));
  if(res.headersSent)return next(error);
  const publicMessage=status<500?error.message:'An unexpected server error occurred.';
  res.status(status).json({error:publicMessage,requestId:req.requestId});
 });
 const dist=path.join(__dirname,'../client/dist');
 app.use(express.static(dist,{index:false,maxAge:production?'1h':0}));
 app.get('*',(req,res,next)=>{if(req.path.startsWith('/api/'))return next();res.sendFile(path.join(dist,'index.html'),error=>{if(error)next();});});
 return app;
}
module.exports={createApp};
