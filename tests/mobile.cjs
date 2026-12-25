// Isolated browser flow: the actual route and algorithm run against mocked DB rows.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const ts=require('typescript');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const configPath=path.join(root,'.env.local');
const env=Object.fromEntries((fs.existsSync(configPath)?fs.readFileSync(configPath,'utf8'):'').split(/\r?\n/).filter(l=>l.includes('=')&&!l.startsWith('#')).map(l=>{const i=l.indexOf('=');return[l.slice(0,i).trim(),l.slice(i+1).trim().replace(/^["']|["']$/g,'')];}));
const host=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL).host,key='sb-'+host.split('.')[0]+'-auth-token';
const user={id:'00000000-0000-4000-8000-000000000002',aud:'authenticated',role:'authenticated',email:'fixture@example.test',app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,token=[Buffer.from('{}').toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,exp})).toString('base64url'),'fixture'].join('.');
const profile={disease:'diabetes',tastes:['酸'],carb_limit:130,sodium_limit:1500};
const lifestyle={sleep_hours:5,sleep_quality:'差'};
const foods=['米饭','荞麦饭','燕麦饭','杂粮饭','糙米饭','鸡蛋羹','蒸鱼','蒸鸡肉','炖牛肉','清炒菠菜','清炒青菜','清炒生菜','清炒白菜'].map((name,i)=>({id:String(i),name,base_weight:100,dish_category:i<5?'主食':'热菜',diet_type:i>=5&&i<9?'纯荤':'纯素',basic_tastes:['酸'],flavor_profiles:['酸辣'],cooking_methods:['蒸'],gi_index:'低',carbs:i<5?20:2,protein:i>=5&&i<9?15:2,sodium:50,fiber:3,potassium:300,fat:3,calories:100}));
let meals=[];const apiBodies=[],apiResults=[];
const db={auth:{getUser:async()=>({data:{user},error:null})},from(table){const q={select(){return q},eq(){return q},gte(){return q},lte(){return q},order(){return q},limit(){return q},maybeSingle:async()=>({data:table==='lifestyle_logs'?lifestyle:profile,error:null}),range:async(start,end)=>({data:(table==='foods'?foods:meals).slice(start,end+1),error:null})};return q;}};
function load(file){const exports={};const js=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017}}).outputText;vm.runInNewContext(js,{exports,Request,Response,process:{env:{}},console,require:name=>name==='@supabase/supabase-js'?{createClient:()=>db}:name.startsWith('@/')?load('src/'+name.slice(2)+'.ts'):name.startsWith('./')?load(path.join(path.dirname(file),name+'.ts')):require(name),fetch:()=>{throw Error('External fetch not permitted');}});return exports;}
const route=load('src/app/api/recommend/route.ts'),weekly=load('src/app/api/weekly-prep/route.ts'),algorithm=load('src/lib/recommendation.ts');

const base='http://127.0.0.1:'+(process.env.PORT||'3000');
const dir=process.env.SHOT_DIR||'test-results/';
async function verify(){
 fs.mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch({channel:process.env.TEST_BROWSER||'chrome',headless:true});
 try {
 const c=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',locale:'zh-CN',isMobile:true,hasTouch:true});
 const today=new Date();
 const historicalDate=algorithm.daysBefore(algorithm.localDate(today),2);
 meals=Array.from({length:12},(_,i)=>({id:String(i),meal_time:'早上',eaten_date:algorithm.daysBefore(algorithm.localDate(today),i),food_name:'香菇蒸鸡',carbs_g:[56,92,77,81,60,137,94][i%7],sodium_mg:[603,1023,1187,624,789,1560,990][i%7],calories:515,protein_g:28}));
 await c.addInitScript(({key,session})=>{
  localStorage.setItem(key,JSON.stringify(session));
  window.SpeechRecognition=class {
    start(){setTimeout(()=>{if(window.mockError)this.onerror({error:window.mockError});else this.onresult({results:[[{transcript:window.mockSpeech||'米饭两百克。'}]]});this.onend();},65);}
    abort(){}stop(){this.onend()}
  };
 },{key,session:{access_token:token,refresh_token:'fixture',expires_at:exp,expires_in:3600,token_type:'bearer',user}});
 await c.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin===base) {
     if(u.pathname==='/api/recommend'){
       const response=await route.POST(new Request(u,{method:'POST',headers:req.headers(),body:req.postData()}));
       const json=await response.json();apiBodies.push(req.postDataJSON());apiResults.push(json);
       return r.fulfill({status:response.status,json});
     }
     if(u.pathname==='/api/takeout')return r.fulfill({json:{preferences:{budget:40,radiusM:3000,dislikes:[],allergens:[],vegetarian:false,strictNutrition:false,hypoMeds:false},capabilities:{nearby:false,provider:false,menuRecognition:false},feedback:[],menus:[],notices:[],ranked:[],restaurants:[],plans:[]}});
     if(u.pathname==='/api/weekly-prep'){
       const response=await weekly.POST(new Request(u,{method:'POST',headers:req.headers(),body:req.postData()}));
       return r.fulfill({status:response.status,json:await response.json()});
     }
     if(u.pathname==='/api/analyze'){
       const body=req.postDataJSON();
       return r.fulfill({json:{source:'foods',food_name:body.text,weight_g:body.weightG,carbs_g:21,sodium_mg:2,calories:110,protein_g:3}});
     }
     if(u.pathname==='/api/report')return r.fulfill({status:503,json:{error:'复诊报告暂不可用'}});
     if(u.pathname.startsWith('/api/'))return r.fulfill({json:{}});
     return r.continue();
   }
   if(u.host!==host)return r.abort();
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
   if(u.pathname.endsWith('/meals')&&req.method()==='POST'){
     const newRows=req.postDataJSON().map((row,index)=>({...row,id:'new-'+index,created_at:new Date().toISOString()}));
     assert.equal(newRows[0].eaten_date,historicalDate);
     assert.equal(newRows[0].meal_time,'中午');
     meals.unshift(...newRows);
     return r.fulfill({status:201,headers,json:newRows.map(({id})=>({id}))});
   }
   const dateFilter=u.searchParams.get('eaten_date');
   const json=u.pathname==='/auth/v1/user'?user:u.pathname.endsWith('profiles')?(req.headers().accept?.includes('object')?profile:[profile]):u.pathname.endsWith('meals')?meals.filter(meal=>!dateFilter?.startsWith('eq.')||dateFilter.slice(3)===meal.eaten_date):[];
   return r.fulfill({headers,json});
 });
 const p=await c.newPage(); p.setDefaultTimeout(4800);
 const errors=[];p.on('pageerror',e=>errors.push(e.message.slice(0,200)));
 const snap=async name=>{
   await p.addStyleTag({content:'nextjs-portal { display: none !important; }'});
   await p.waitForTimeout(260);
   await p.screenshot({path:dir+name+'.png'});
 };
 const click=async name=>p.getByRole('button',{name,exact:true}).first().click();
 const goto=async url=>{await p.goto(base+url,{waitUntil:'load'}); await p.waitForTimeout(260)};
 try {
  for (const width of [390,1280,320]){
   await p.setViewportSize({width,height:width===1280?950:844});
   for(const [url,name] of [['/login','login'],['/','home'],['/eat','eat'],['/daily?view=recommend','plan'],['/record','record'],['/now','now'],['/daily','daily'],['/profile','profile'],['/family','family'],['/takeout','takeout'],['/voice-test','voice'],['/check','check'],['/prep','prep'],['/cook','cook'],['/preferences','preferences'],['/report','report'],['/taste-training','taste'],['/kitchen-black-box','kitchen'],['/leftover-learning','leftovers'],['/trends','trends']]){
    await goto(url); if(width!==320)await snap(name+width);
    const overflow=await p.evaluate(()=>[...document.querySelectorAll('main *,.app-tabs a')].filter(e=>e.clientWidth&&e.getBoundingClientRect().right>innerWidth+2&&!e.closest('.recharts-wrapper')).map(e=>e.tagName+'.'+e.className).slice(0,4));
    assert.deepEqual(overflow,[],width+' '+name+' overflow: '+overflow.join());
    if(name==='home'){
      const nav=p.getByRole('navigation',{name:'主导航'});
      assert.deepEqual(await nav.getByRole('link').allTextContents(),['今天','找吃的','记一餐','饮食日记','我的']);
      assert.equal(await nav.getByRole('link',{name:'今天'}).getAttribute('aria-current'),'page');
      const position=await nav.evaluate(el=>({top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,height:innerHeight}));
      assert.ok(width>=768 ? position.top<20 : position.height-position.bottom<12);
      const panels=await p.locator('.home-workspace').evaluate(el=>Array.from(el.children)
        .filter(section=>section.getClientRects().length>0)
        .map(section=>({name:section.classList[0],...section.getBoundingClientRect().toJSON()}))
        .sort((a,b)=>a.y-b.y));
      assert.deepEqual(panels.map(panel=>panel.name),width>=768
        ? ['home-actions','home-intake','home-links','home-trend']
        : ['home-trend','home-actions','home-intake']);
      if(width>=768){
        assert.equal(panels[0].y,panels[1].y);
        assert.equal(panels[2].y,panels[3].y);
        assert.equal(panels[0].x,panels[3].x);
        assert.equal(panels[1].x,panels[2].x);
        assert.ok(panels[1].x>panels[0].x);
      } else {
        assert.ok(panels.every(panel=>panel.x===panels[0].x && panel.width===panels[0].width));
      }
      await click('近 30 天');await click('钠');await p.getByText(/钠日均/).waitFor();await click('7 天');
      const summary=p.getByText('趋势明细与周报',{exact:true});
      if(width<768) await summary.click();
      await p.getByRole('button',{name:'生成最近 7 天周报'}).waitFor();
      if(width<768) await summary.click();
    }
    if(!['login','home','eat','family','trends'].includes(name)) {
      await p.getByRole('link',{name:/返回/}).first().waitFor({state:'visible'});
    }
   }
  }
  await p.setViewportSize({width:1920,height:912});
  const nav=p.getByRole('navigation',{name:'主导航'});
  await goto('/');
  await nav.getByRole('link',{name:'找吃的',exact:true}).click();
  await p.getByRole('heading',{name:'找吃的',exact:true}).waitFor();
  for (const href of ['/now','/cook','/prep','/takeout','/check']) {
   await p.getByRole('main').locator('a[href="'+href+'"]').waitFor({state:'visible'});
  }
  await nav.getByRole('link',{name:'我的',exact:true}).click();
  await p.getByRole('link',{name:'家庭厨房工具',exact:true}).click();
  for (const href of ['/taste-training','/kitchen-black-box','/leftover-learning']) {
   await p.getByRole('main').locator('a[href="'+href+'"]').waitFor({state:'visible'});
  }
  await goto('/');
  const familyShortcut=p.locator('#family-tools');
  await familyShortcut.waitFor({state:'visible'});
  assert.equal(await familyShortcut.getAttribute('href'),'/family');
  assert.ok(await familyShortcut.evaluate(el=>el.getBoundingClientRect().width<el.closest('section').getBoundingClientRect().width/2));
  await snap('home1920');
  await p.setViewportSize({width:390,height:844});
  await goto('/daily?view=recommend');await click('午餐');await click('为我搭配一餐');
  await p.getByText('这餐是怎么选的？').waitFor();await snap('reason');
  const explanation=p.getByRole('region',{name:'推荐依据'});
  await explanation.getByText(/你偏好酸味/).waitFor();
  await explanation.getByText(/这套搭得挺齐/).waitFor();
  await explanation.getByText(/你最近一次记录里，睡了 5 小时.*升糖指数较低.*纤维较多/).waitFor();
  await explanation.getByRole('link',{name:'更新睡眠和活动'}).waitFor();
  await explanation.getByText(/大约有 .*克碳水和 .*毫克钠/).waitFor();
  await explanation.getByRole('link',{name:'改改我的口味偏好'}).waitFor();
  await p.locator('.why summary').first().click();await snap('why');
  await explanation.getByRole('region',{name:'本餐营养预算'}).waitFor();
  await click('多选换'); for(const cb of await p.locator('dialog input[type=checkbox]').all()) await cb.check();
  await click('换所选');await p.waitForTimeout(480);
  assert.equal(apiBodies.length,2);assert.ok(apiResults[1].plan);assert.equal(apiBodies[1].avoid.length,0);
  await p.getByRole('button',{name:/^更换/}).last().click();await p.waitForTimeout(400);assert.equal(apiBodies.at(-1).fixed.length,2);assert.ok(apiResults.at(-1).plan);
  await p.getByRole('status').getByText('这次换了什么').waitFor();
  await p.getByText(/其他 2 道照旧/).waitFor();
  await p.keyboard.press('Escape');
  await p.getByText('只推荐一种菜').click();await click('热菜');
  await p.getByText('这道菜合适在哪儿？').first().waitFor();
  await p.keyboard.press('Escape');
  await goto('/record');await click('文字或语音');await click('语音输入');await p.waitForTimeout(300);
  const vals=await p.locator('input').evaluateAll(es=>es.map(e=>e.value));assert.ok(vals.includes('米饭')&&vals.includes('200'));
  await p.getByLabel('用餐日期').fill(historicalDate);
  await p.getByLabel('用餐时段',{exact:true}).selectOption('中午');
  await click('确认并分析营养');
  await click('确认并记录这餐');
  await p.getByText(historicalDate+' · 午餐',{exact:true}).waitFor();
  await snap('record-past390');
  await p.getByRole('link',{name:'完成，查看这天的记录'}).click();
  await p.getByRole('heading',{name:'午餐的记录'}).waitFor();
  await p.getByText('米饭',{exact:true}).waitFor();
  assert.equal(await p.getByLabel('查看日期').inputValue(),historicalDate);
  await click('全天');
  await p.getByText('香菇蒸鸡',{exact:true}).waitFor();
  await p.getByRole('main').getByRole('link',{name:'记一餐',exact:true}).click();
  assert.equal(await p.getByLabel('用餐日期').inputValue(),historicalDate);
  await goto('/daily');
  await p.getByLabel('查看日期').fill(historicalDate);
  await click('查看');
  await p.getByText('米饭',{exact:true}).waitFor();
  await p.getByRole('link',{name:'复诊报告',exact:true}).click();
  await p.getByRole('link',{name:'返回饮食日记'}).click();
  assert.equal(await p.getByLabel('查看日期').inputValue(),historicalDate);
  await goto('/prep');
  await click('生成未来 7 天食谱 + 采购备餐清单');
  await p.getByRole('heading',{name:/一周食谱/}).waitFor({timeout:15000});
  await p.getByText('这周怎么吃、怎么备？').waitFor();
  assert.ok(await p.getByRole('checkbox',{name:'采用'}).count()>0);
  await click('全不选');
  await p.getByText('还没有勾选任何一餐。').waitFor();
  await click('全选');
  await p.getByText(/合计预估/).waitFor();
  await goto('/voice-test');await p.evaluate(()=>window.mockSpeech='清蒸鲈鱼。');await click('语音输入');await p.getByText(/匹配 1 \/ 1/).waitFor();
  await p.evaluate(()=>window.mockError='not-allowed');await click('语音输入');await p.getByText(/匹配 1 \/ 2/).waitFor();await snap('voice-results');
  await goto('/now');await p.evaluate(()=>window.mockSpeech='家里有鸡蛋、黄瓜和白菜。');await click('语音输入');await p.waitForTimeout(400);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('shandai:pantry')).length),3);
  await p.setViewportSize({width:1280,height:900});
  await goto('/daily?view=recommend');
  await click('晚餐'); await click('为我搭配一餐');
  await p.getByText('这餐是怎么选的？').waitFor();
  const planColumns=await p.locator('.plan-result-grid').evaluate(el=>Array.from(el.children, child=>child.getBoundingClientRect().left));
  assert.ok(planColumns[1]>planColumns[0]);
  await snap('reason1280');
  console.log('errors',errors);assert.equal(errors.length,0);console.log('MOBILE OK');
 }catch(e){console.log(errors,apiResults.at(-1)?.message,apiResults.at(-1)?.error,(await p.locator('body').innerText()).slice(0,400));await snap('failure');throw e}
 }finally{await browser.close()}
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
