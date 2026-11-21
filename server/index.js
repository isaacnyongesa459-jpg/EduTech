require('dotenv').config();
const {createApp}=require('./app');
const pool=require('./db/pool');

const app=createApp();
const port=Number(process.env.PORT||3000);
const server=app.listen(port,'0.0.0.0',()=>console.log(JSON.stringify({level:'info',event:'server_started',port,environment:process.env.NODE_ENV||'development'})));

async function shutdown(signal){
 console.log(JSON.stringify({level:'info',event:'shutdown',signal}));
 server.close(async()=>{await pool.end();process.exit(0);});
 setTimeout(()=>process.exit(1),10_000).unref();
}
process.on('SIGTERM',()=>shutdown('SIGTERM'));
process.on('SIGINT',()=>shutdown('SIGINT'));
