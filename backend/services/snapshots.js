// Owner-controlled, same-cluster rollback copies. No public export/restore route.
const mongoose=require('mongoose');
const {BSON,MongoClient}=mongoose.mongo;
const crypto=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const collections=['appointments','users','businesssettings','services','debtledgers','clubconfigs','waitlistentries','rebookingsettings','rebookingoptouts'];
const project={
  users:{password:0,sessionVersion:0,recoveryHash:0,recoveryExpires:0},
  businesssettings:{vapidPrivateKey:0,vapidPublicKey:0}
};
function key(){
  const secret=process.env.SNAPSHOT_SECRET||process.env.JWT_SECRET;
  if(!secret||Buffer.byteLength(secret)<32)throw Error('Missing snapshot configuration');
  return crypto.hkdfSync('sha256',secret,'fadila','rollback-v1',32);
}
function seal(data){
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',key(),iv);
  const content=Buffer.concat([cipher.update(gzipSync(BSON.serialize(data))),cipher.final()]);
  if(content.length>10*1024*1024)throw Error('Snapshot size limit');
  return {content,iv,tag:cipher.getAuthTag()};
}
function open(row){
  const decipher=crypto.createDecipheriv('aes-256-gcm',key(),row.iv);
  decipher.setAuthTag(row.tag);
  return BSON.deserialize(gunzipSync(Buffer.concat([decipher.update(row.content),decipher.final()])));
}
const config=()=>mongoose.connection.db.collection('rollbackconfig');
const copies=()=>mongoose.connection.db.collection('rollbackcopies');
const id='daily';
async function getStatus(){
  const info=await config().findOne({_id:id});
  return {enabled:!!info?.enabled,last:info?.last,failed:!!info?.failed};
}
let running=false;
async function daily(){
  if(running)return;
  running=true;
  try{
    const {enabled,last}=await getStatus();
    if(!enabled||last&&Date.now()-last.getTime()<86400000)return;
    const rows={};
    await mongoose.connection.transaction(async session=>{
      let size=0;
      for(const name of collections){
        rows[name]=[];
        const cursor=mongoose.connection.db.collection(name).find({},{session,projection:project[name]||{}});
        for await(const row of cursor){
          size+=BSON.calculateObjectSize(row);
          if(size>32*1024*1024)throw Error('Snapshot source limit');
          rows[name].push(row);
        }
      }
    },{readConcern:{level:'snapshot'}});
    const at=new Date(),record=seal(rows);
    open(record);
    await copies().updateOne({_id:at.toISOString().slice(0,10)},{$set:{at,...record}},{upsert:true});
    const extra=await copies().find({},{projection:{_id:1}}).sort({at:-1}).skip(3).toArray();
    if(extra.length)await copies().deleteMany({_id:{$in:extra.map(r=>r._id)}});
    await config().updateOne({_id:id},{$set:{last:at,failed:false}});
  }catch{
    console.error('Snapshot failed. Check database and encryption settings.');
    await config().updateOne({_id:id,enabled:true},{$set:{failed:true}}).catch(()=>{});
  }finally{running=false}
}
exports.status=async(req,res)=>res.set('Cache-Control','no-store').json(await getStatus());
exports.update=async(req,res)=>{
  const enabled=req.body?.enabled;
  if(typeof enabled!=='boolean')return res.sendStatus(400);
  if(enabled)try{key()}catch{return res.status(503).json({error:'يلزم إعداد مفتاح النسخ على الخادم أولًا'})}
  await config().updateOne({_id:id},{$set:{enabled}},{upsert:true});
  if(enabled)await daily();
  return exports.status(req,res);
};
exports.start=()=>{void daily();setInterval(daily,3600000).unref()};
Object.assign(exports,{seal,open,project});
async function restore(){
  const {SOURCE_URI,RESTORE_URI}=process.env;
  if(!SOURCE_URI||!RESTORE_URI||SOURCE_URI===RESTORE_URI)throw Error('Provide an isolated target');
  const source=new MongoClient(SOURCE_URI),target=new MongoClient(RESTORE_URI);
  try{
    const row=await source.db().collection('rollbackcopies').findOne({},{sort:{at:-1},promoteBuffers:true});
    const data=open(row);
    const db=target.db();
    if(source.db().databaseName===db.databaseName||await db.listCollections().hasNext())throw Error('Use a differently named empty database');
    for(const name of collections){
      if(!data[name]?.length)continue;
      await db.createCollection(name);
      await db.collection(name).insertMany(data[name]);
    }
    console.log('Isolated recovery copy created');
  }finally{await Promise.all([source.close(),target.close()])}
}
if(require.main===module)restore().catch(()=>{console.error('Restore failed. Verify configuration and empty target.');process.exitCode=1});
