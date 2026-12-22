// Siembra cuentas de login reales y verifica login de cada una.
// PINs temporales de operadores -> pins.json (gitignoreado). NO se imprimen.
const { Client } = require('pg'); const fs=require('fs'); const crypto=require('crypto');
const PASS=process.env.PGPASS||fs.readFileSync(__dirname+'/.pgpass','utf8').trim();
const REF='lintmcxqxnrholslatul', ANON='sb_publishable_9dpGbh-aKwTxC8gvOk8Muw_aSpMby0G';
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.'+REF,password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const pin4=()=>String(crypto.randomInt(1000,10000));
// login users: admin real de PERSONAL_MASTER + operadores de operaciones.personal
const D=JSON.parse(fs.readFileSync('dump.json','utf8')).data;
const rows=n=>{const a=D[n];const h=a[0];return a.slice(1).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])));};
const operadores=rows('Personal').filter(r=>String(r.rol||'').toLowerCase()==='operador' && String(r.estado||'').toLowerCase()==='activo');
(async()=>{
  await c.connect();
  const pins={};   // id -> pin (solo a archivo)
  const seed=async(id,nombre,rol,pin)=>{ await c.query('select seed_operador($1,$2,$3,$4)',[id,nombre,rol,pin]); pins[id]={nombre,rol,pin}; };
  // solo los 5 tipo Operador (entran a OperacionesPS). Patricia/Administrador -> PS Panel (migración aparte).
  for(const o of operadores){ await seed(o.id_empleado, o.nombre, 'Operador', pin4()); }
  fs.writeFileSync(__dirname+'/pins.json', JSON.stringify(pins,null,2));
  // verificacion de login por cuenta (usa el PIN del archivo, no lo imprime)
  let ok=0, bad=0;
  for(const id of Object.keys(pins)){
    const email=(id.toLowerCase())+'@paracas.local';
    const r=await fetch('https://'+REF+'.supabase.co/auth/v1/token?grant_type=password',{
      method:'POST',headers:{'apikey':ANON,'Content-Type':'application/json'},
      body:JSON.stringify({email,password:pins[id].pin})});
    const j=await r.json();
    if(r.status===200 && j.access_token){ok++;} else {bad++; console.log('FALLA login',id,pins[id].nombre,'status',r.status);}
  }
  const total=(await c.query('select count(*) n, count(*) filter(where rol=$1) adm from app_usuarios',['Administrador'])).rows[0];
  console.log('Sembrados:',Object.keys(pins).length,'| login OK:',ok,'| login FALLA:',bad);
  console.log('app_usuarios total:',total.n,'| administradores:',total.adm);
  console.log('PINs temporales escritos a pins.json (gitignoreado).');
  await c.end();
})().catch(e=>{console.error('ERROR',e.message);process.exit(1);});
