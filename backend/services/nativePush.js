const jwt=require('jsonwebtoken');
const http2=require('node:http2');
const env=process.env;
const key=value=>value.replace(/\\n/g,'\n');
const configured=()=>({
  android:!!(env.FCM_PROJECT_ID&&env.FCM_CLIENT_EMAIL&&env.FCM_PRIVATE_KEY),
  ios:!!(env.APNS_TEAM_ID&&env.APNS_KEY_ID&&env.APNS_PRIVATE_KEY)
});
const failure=statusCode=>Object.assign(Error('Native delivery failed'),{statusCode});
let google,apple;
async function oauth(){
  if(google?.until>Date.now())return google.token;
  const url='https://oauth2.googleapis.com/token';
  const assertion=jwt.sign({scope:'https://www.googleapis.com/auth/firebase.messaging'},key(env.FCM_PRIVATE_KEY),
    {algorithm:'RS256',issuer:env.FCM_CLIENT_EMAIL,audience:url,expiresIn:3600});
  const response=await fetch(url,{method:'POST',signal:AbortSignal.timeout(10000),
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
  const data=await response.json();
  if(!response.ok||!data.access_token)throw failure(502);
  google={token:data.access_token,until:Date.now()+Math.max(0,data.expires_in-120)*1000};
  return google.token;
}
async function android(token,{title,body,tag}){
  const url='https://fcm.googleapis.com/v1/projects/'+encodeURIComponent(env.FCM_PROJECT_ID)+'/messages:send';
  const response=await fetch(url,{method:'POST',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+await oauth(),'Content-Type':'application/json'},
    body:JSON.stringify({message:{token,notification:{title,body},data:{tag},
      android:{ttl:tag.startsWith('rebook-')?'3600s':'86400s',notification:{sound:'default',tag}}}})});
  if(response.ok)return;
  const data=await response.json();
  throw failure(data.error?.details?.some(d=>d.errorCode==='UNREGISTERED')?410:502);
}
function ios(token,{title,body,tag}){
  if(!apple||apple.until<=Date.now()){
    apple={token:jwt.sign({iss:env.APNS_TEAM_ID},key(env.APNS_PRIVATE_KEY),
      {keyid:env.APNS_KEY_ID,algorithm:'ES256'}),until:Date.now()+2400000};
  }
  return new Promise((resolve,reject)=>{
    const client=http2.connect(env.APNS_SANDBOX==='true'?'https://api.sandbox.push.apple.com':'https://api.push.apple.com');
    const timeout=setTimeout(()=>end(502),10000);
    function end(status){
      clearTimeout(timeout);client.destroy();
      if(status===200)resolve();else reject(failure(status===410?410:502));
    }
    client.once('error',()=>end(502));
    const stream=client.request({':method':'POST',':path':'/3/device/'+token,
      authorization:'bearer '+apple.token,'apns-topic':env.APNS_TOPIC||'com.fadilabarber.app',
      'apns-push-type':'alert','apns-expiration':String(Math.floor(Date.now()/1000)+(tag.startsWith('rebook-')?3600:86400))});
    let status;
    stream.on('response',headers=>{status=headers[':status']});
    stream.on('error',()=>end(502));stream.on('end',()=>end(status));stream.resume();
    stream.end(JSON.stringify({aps:{alert:{title,body},sound:'default'},tag}));
  });
}
const valid=(platform,endpoint)=>typeof endpoint==='string'&&(
  platform==='ios'&&/^ios:[0-9a-f]{64,256}$/i.test(endpoint)||
  platform==='android'&&/^android:[\w:-]{20,4096}$/.test(endpoint));
async function send({platform,endpoint},payload){
  if(!valid(platform,endpoint)||!configured()[platform])throw failure(503);
  return (platform==='ios'?ios:android)(endpoint.slice(platform.length+1),payload);
}
module.exports={valid,send,configured};
