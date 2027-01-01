import {existsSync,readFileSync,writeFileSync,cpSync,readdirSync,copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import sharp from 'sharp';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const os=process.argv[2];
if(!['ios','android'].includes(os))throw Error('Choose ios or android');
const write=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2));
const patch=(file,needle,value)=>{
 const data=readFileSync(file,'utf8');
 if(data.includes(value))return;
 if(!data.includes(needle))throw Error('Check the native template for '+file);
 writeFileSync(file,data.replace(needle,value));
};
const cap=(...args)=>execFileSync('node_modules/.bin/cap',args,{stdio:'inherit'});
const google=process.env.GOOGLE_SERVICES_FILE;
const hasFirebase=os==='android'&&!!(google||existsSync('android/app/google-services.json'));
write('capacitor.config.json',{appId:'com.fadilabarber.app',appName:'Fadila Barber',webDir:'www',
 server:{androidScheme:'https',iosScheme:'capacitor',cleartext:false},
 plugins:{PushNotifications:{presentationOptions:['badge','sound','alert']}}});
cpSync('../frontend','www',{recursive:true});
await build({entryPoints:['native.mjs'],outfile:'www/native.js',bundle:true,platform:'browser',target:'es2022',
 define:{ANDROID_FIREBASE:JSON.stringify(hasFirebase)}});
for(const page of ['index','dashboard','admin','gallery']){
 const file='www/'+page+'.html';
 patch(file,'<script src="config.js','<script src="native.js"></script><script src="config.js');
}
if(!existsSync(os))cap('add',os);
const icon=()=>sharp('www/images/icon-512.png').flatten({background:'#ffffff'});
if(os==='ios'){
 const root='ios/App/App/';
 patch(root+'Info.plist','</dict>\n</plist>','\t<key>NSFaceIDUsageDescription</key>\n\t<string>تسجيل الدخول إلى حسابك في صالون فضيلة بموافقتك</string>\n</dict>\n</plist>');
 const swift=root+'AppDelegate.swift';
 if(!readFileSync(swift,'utf8').includes('didRegisterForRemoteNotificationsWithDeviceToken')){
  writeFileSync(swift,readFileSync(swift,'utf8')+'\n'+[
   'extension AppDelegate {',
   ' func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {',
   '    NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)',
   ' }',
   ' func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {',
   '    NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)',
   ' }','}'].join('\n')+'\n');
 }
 const icons=root+'Assets.xcassets/AppIcon.appiconset/';
 write(icons+'Contents.json',{images:[{idiom:'universal',platform:'ios',size:'1024x1024',filename:'AppIcon-512@2x.png'}],info:{author:'xcode',version:1}});
 await icon().resize(1024,1024).png().toFile(icons+'AppIcon-512@2x.png');
 for(const file of readdirSync(root+'Assets.xcassets/Splash.imageset').filter(n=>n.endsWith('.png')))
  await icon().resize(2732,2732,{fit:'contain',withoutEnlargement:true,background:'#ffffff'}).png().toFile(root+'Assets.xcassets/Splash.imageset/'+file);
}else{
 const root='android/app/src/main/';
 if(google)copyFileSync(google,'android/app/google-services.json');
 patch(root+'AndroidManifest.xml','<application','<uses-permission android:name="android.permission.USE_BIOMETRIC" />\n    <application android:usesCleartextTraffic="false"');
 const res=root+'res/';
 for(const [scale,size] of Object.entries({mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192})){
  const dir=res+'mipmap-'+scale+'/';
  for(const file of ['ic_launcher','ic_launcher_round','ic_launcher_foreground']){
   const fg=file.endsWith('foreground'),pad=fg?Math.floor(size*0.625):0;
   await icon().resize(size,size).extend({top:pad,bottom:pad,left:pad,right:pad,background:'#ffffff'}).png().toFile(dir+file+'.png');
  }
 }
 for(const folder of readdirSync(res).filter(n=>n.startsWith('drawable'))){
  const file=res+folder+'/splash.png';
  if(existsSync(file)){
   const {width,height}=await sharp(file).metadata();
   await icon().resize(Math.floor(Math.min(width,height)*0.32)).png().toFile(file);
  }
 }
}
cap('sync',os);
