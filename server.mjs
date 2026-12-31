import {DatabaseSync} from 'node:sqlite'
import {createServer} from 'node:http'
import {randomUUID,scryptSync} from 'node:crypto'
import {readFileSync} from 'node:fs'
const db=new DatabaseSync(process.env.DB||'pilot.sqlite'),origin=process.env.ORIGIN||'http://localhost:3000',key=process.env.PAYSTACK_SECRET||''
db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,hash TEXT,name TEXT,vehicle TEXT,approved INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,c TEXT,d TEXT,town TEXT,address TEXT,load TEXT,slot TEXT,amount INTEGER,state INTEGER DEFAULT 0,method TEXT,paid INTEGER DEFAULT 0,ref TEXT UNIQUE,url TEXT,gps TEXT);`)
const run=(sql,...v)=>db.prepare(sql).run(...v),one=(sql,...v)=>db.prepare(sql).get(...v)
if(process.argv[2]==='approve'){console.log(run('UPDATE users SET approved=1 WHERE email=? AND vehicle<>?',process.argv[3],'').changes+' approved');process.exit()}
function check(test,msg='Action unavailable. Refresh and try again.'){if(!test)throw new Error(msg)}
async function pay(path,data){
 check(key,'Online checkout unavailable')
 const r=await fetch('https://api.paystack.co/transaction/'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)})
 const j=await r.json();check(r.ok&&j.status,'Checkout unavailable. Check payment status before retrying.');return j.data
}
const attempts=new Map()
async function api(b,token,cookie){
 let {action:a,email='',password=''}=b
 const now=Date.now(),id=randomUUID(),valid=x=>typeof x==='string'&&x.trim()&&x.length<=150
 if(['join','login'].includes(a)){
 email=email.trim().toLowerCase()
 check(valid(email)&&/^\S+@\S+\.\S+$/.test(email)&&typeof password==='string'&&password.length>=10,'Enter an email and at least 10 password characters.')
 let rate=attempts.get(email)
 if(!rate||rate.end<now)attempts.set(email,rate={n:0,end:now+60000})
 check(++rate.n<=6,'Try again in one minute.')
 let u=one('SELECT * FROM users WHERE email=?',email)
 const hash=scryptSync(password,u?.id||id,64).toString('hex')
 if(a==='join'){
 check(!u&&valid(b.name)&&(!b.driver||valid(b.vehicle)),'Check your details or sign in to an existing account.')
 run('INSERT INTO users VALUES(?,?,?,?,?,0)',id,email,hash,b.name,b.driver?b.vehicle:'')
 }else check(u&&hash===u.hash,'Sign-in failed')
 const sid=randomUUID();run('INSERT INTO sessions VALUES(?,?,?)',sid,u?.id||id,now+604800000)
 cookie('sid='+sid+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800'+(origin.startsWith('https')?'; Secure':''));return {}
 }
 if(a==='logout'){run('DELETE FROM sessions WHERE token=?',token);return {}}
 const u=one('SELECT id,name,email,vehicle,approved FROM users JOIN sessions ON uid=id WHERE token=? AND expires>?',token,now)
 if(!u)return {guest:true}
 const driver=!!u.vehicle
 if(a==='view'){
 const jobs=db.prepare(`SELECT j.*,p.name AS driver,p.vehicle AS truck FROM jobs j LEFT JOIN users p ON p.id=j.d WHERE j.c=? OR j.d=? OR (j.state=0 AND ?=1) ORDER BY j.rowid DESC`).all(u.id,u.id,driver?u.approved:0)
 return {u,online:!!key,test:key.startsWith('sk_test'),jobs:jobs.map(j=>j.state===0&&driver?{id:j.id,town:j.town,load:j.load,slot:j.slot,amount:j.amount,state:0,method:j.method}:j)}
 }
 if(a==='book'){
 check(!driver&&valid(b.address)&&valid(b.town)&&valid(b.slot)&&['cash','online'].includes(b.method)&&(b.method==='cash'||key))
 const i=b.type,k=b.size;check([0,1,2,3].includes(i)&&[0,1,2].includes(k))
 run('INSERT INTO jobs(id,c,town,address,load,slot,amount,method) VALUES(?,?,?,?,?,?,?,?)',id,u.id,b.town,b.address,['Garden waste','Household bags','Furniture','Rubble'][i]+' · '+['¼','½','Full'][k]+' bakkie',b.slot+' · requested '+new Date().toLocaleString("en-ZA",{timeZone:"Africa/Johannesburg"}),[180,150,250,320][i]*[100,150,200][k],b.method);return {}
 }
 const j=one('SELECT * FROM jobs WHERE id=?',b.id)
 check(j)
 if(a==='accept'){
 check(driver&&u.approved&&j.state===0&&!one('SELECT id FROM jobs WHERE d=? AND state BETWEEN 1 AND 3',u.id),'Job taken or you already have an active pickup.')
 run('UPDATE jobs SET d=?,state=1 WHERE id=? AND state=0',u.id,j.id)
 }else if(a==='cancel'){
 check(j.c===u.id&&j.state===0);run('DELETE FROM jobs WHERE id=?',j.id)
 }else if(a==='gps'){
 check(j.d===u.id&&j.state===2)
 if(b.point){let [x,y]=b.point;check(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x)<=90&&Math.abs(y)<=180)}
 run('UPDATE jobs SET gps=? WHERE id=?',b.point?JSON.stringify([...b.point.slice(0,2),now]):null,j.id)
 }else if(a==='advance'){
 check(j.d===u.id&&j.state===b.state&&[1,2,3].includes(j.state))
 run('UPDATE jobs SET state=state+1,gps=NULL WHERE id=?',j.id)
 }else if(a==='cash'){
 check(j.d===u.id&&j.state>=3&&j.method==='cash');run('UPDATE jobs SET paid=1 WHERE id=?',j.id)
 }else{
 check(j.c===u.id&&j.method==='online'&&j.state>=3&&!j.paid)
 if(a==='pay'){
 if(j.url)return {url:j.url}
 // No saved url means the customer never got a checkout link, so a fresh reference is safe.
 run('UPDATE jobs SET ref=? WHERE id=?',id,j.id)
 const data=await pay('initialize',{email:u.email,amount:j.amount,currency:'ZAR',reference:id,callback_url:origin+'/'})
 check(new URL(data.authorization_url).origin==='https://checkout.paystack.com')
 check(run('UPDATE jobs SET url=? WHERE id=? AND ref=?',data.authorization_url,j.id,id).changes,'Another checkout was started. Please try again.');return {url:data.authorization_url}
 }
 check(a==='verify'&&j.ref)
 const p=await pay('verify/'+j.ref)
 check(p.status==='success'&&p.reference===j.ref&&p.amount===j.amount&&p.currency==='ZAR','Payment not confirmed yet.')
 run('UPDATE jobs SET paid=1 WHERE id=? AND ref=?',j.id,j.ref)
 }
 return {}
}
createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Frame-Options','DENY')
 try{
 if(req.method==='GET'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(readFileSync(new URL('./index.html',import.meta.url)))}
 check(req.headers.origin===origin&&req.method==='POST'&&req.url==='/api')
 let data='';req.setEncoding('utf8');for await(const chunk of req){data+=chunk;check(data.length<8192)}
 const result=await api(JSON.parse(data),req.headers.cookie?.match(/(?:^|; )sid=([a-f0-9-]+)/)?.[1]||'',v=>res.setHeader('Set-Cookie',v))
 res.end(JSON.stringify(result))
 }catch(e){res.statusCode=400;res.end(JSON.stringify({error:e.constructor===Error&&!e.code?e.message:'Request failed. Please retry.'}))}
}).listen(3000,'127.0.0.1')

