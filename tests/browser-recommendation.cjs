// Isolated browser flow: the actual route and algorithm run against mocked DB rows.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const ts=require('typescript');
const {chromium}=require('C:/Users/baobao/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(__dirname,'..');
const env=Object.fromEntries(fs.readFileSync(path.join(root,'.env.local'),'utf8').split(/\r?\n/).filter(l=>l.includes('=')&&!l.startsWith('#')).map(l=>{const i=l.indexOf('=');return[l.slice(0,i).trim(),l.slice(i+1).trim().replace(/^["']|["']$/g,'')];}));
const host=new URL(env.NEXT_PUBLIC_SUPABASE_URL).host,key='sb-'+host.split('.')[0]+'-auth-token';
const date='2026-10-26',user={id:'00000000-0000-4000-8000-000000000002',aud:'authenticated',role:'authenticated',email:'fixture@example.test',app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,token=[Buffer.from('{}').toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,exp})).toString('base64url'),'fixture'].join('.');
const profile={disease:'diabetes',tastes:['酸'],carb_limit:130,sodium_limit:1500};
const foods=['米饭','荞麦饭','燕麦饭','杂粮饭','糙米饭','鸡蛋羹','蒸鱼','蒸鸡肉','炖牛肉','清炒菠菜','清炒青菜','清炒生菜','清炒白菜'].map((name,i)=>({id:String(i),name,base_weight:100,dish_category:i<5?'主食':'热菜',diet_type:i>=5&&i<9?'纯荤':'纯素',basic_tastes:['酸'],flavor_profiles:['酸辣'],cooking_methods:['蒸'],gi_index:'低',carbs:i<5?20:2,protein:i>=5&&i<9?15:2,sodium:50,fiber:3,potassium:300,fat:3,calories:100}));
let meals=[],failReads=false,failWrites=false,manualProtein=null,manualCarbs=null;const apiBodies=[],apiResults=[];
const db={auth:{getUser:async()=>({data:{user},error:null})},from(table){const q={select(){return q},eq(){return q},gte(){return q},lte(){return q},order(){return q},maybeSingle:async()=>({data:profile,error:null}),range:async(start,end)=>({data:(table==='foods'?foods:meals).slice(start,end+1),error:failReads?{}:null})};return q;}};
function load(file){const exports={};const js=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017}}).outputText;vm.runInNewContext(js,{exports,Request,Response,process:{env:{}},console,require:name=>name==='@supabase/supabase-js'?{createClient:()=>db}:name.startsWith('@/')?load('src/'+name.slice(2)+'.ts'):require(name),fetch:()=>{throw Error('External fetch not permitted');}});return exports;}
const route=load('src/app/api/recommend/route.ts'),algorithm=load('src/lib/recommendation.ts'),planner=load('src/lib/meal-plan.ts');
const output=path.resolve(root,'../.review/meal-plan');fs.mkdirSync(output,{recursive:true});
async function scoreLibrary(){
  const data=JSON.parse(fs.readFileSync(path.resolve(root,'../.review/foods257-fixture.json'),'utf8'));
  const report={};
  for(const disease of ['none','diabetes','hypertension','both']){
    const p={disease,tastes:['清淡'],carb_limit:['diabetes','both'].includes(disease)?130:250,sodium_limit:['hypertension','both'].includes(disease)?1500:2000};
    const start=Date.now(),result=planner.recommendPlan(data,[],p,date,'中午',[]);
    assert.ok(result.plan);assert.equal(result.plan.items.length,3);
    assert.ok(result.plan.totals.carbs_g<=result.budget.carbs.available);assert.ok(result.plan.totals.sodium_mg<=result.budget.sodium.available);
    assert.ok(result.plan.score.total>=0&&result.plan.score.total<=100);
    report[disease]={milliseconds:Date.now()-start,feasible:result.feasible,plan:result.plan};
    console.log(disease+': '+report[disease].milliseconds+'ms, '+result.feasible+' feasible combinations');
  }
  fs.writeFileSync(path.join(output,'257-foods-report.json'),JSON.stringify(report,null,2));
  console.log('257 food fixture checks passed for four disease profiles.');
}
(async()=>{
  if(!process.env.BROWSER_ONLY)await scoreLibrary();
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1280,height:1000}});
    await context.addInitScript(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));localStorage.setItem('disease','hypertension');}, {key,session:{access_token:token,refresh_token:'fixture',expires_at:exp,expires_in:3600,token_type:'bearer',user}});
    await context.route('**/*',async intercepted=>{
      const request=intercepted.request(),url=new URL(request.url());
      if(url.host==='localhost:3000'){
        if(url.pathname==='/api/analyze')return intercepted.fulfill({status:200,json:{food_name:'手动测试鸡蛋',weight_g:100,carbs_g:manualCarbs,sodium_mg:20,protein_g:manualProtein,calories:100}});
        if(url.pathname==='/api/recommend'){
          apiBodies.push(request.postDataJSON());const response=await route.POST(new Request(url,{method:'POST',headers:request.headers(),body:request.postData()}));
          const body=await response.json();apiResults.push(body);return intercepted.fulfill({status:response.status,json:body});
        }return intercepted.continue();
      }
      if(url.host!==host)return intercepted.abort();
      if(request.method()==='OPTIONS')return intercepted.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'}});
      let data;
      if(url.pathname==='/auth/v1/user')data=user;
      else if(url.pathname==='/rest/v1/profiles')data=[profile];
      else if(url.pathname==='/rest/v1/meals'){
        if(request.method()==='POST'){
          if(failWrites)return intercepted.fulfill({status:400,json:{message:"Could not find the 'protein_g' column of 'meals'",code:'PGRST204'},headers:{'access-control-allow-origin':'*'}});
          const rows=request.postDataJSON();meals.push(...rows.map((r,i)=>({...r,id:String(i+1),created_at:date+'T12:00:00Z'})));data=null;
        }else if(request.method()==='PATCH'){
          const id=url.searchParams.get('id')?.replace('eq.','');const row=meals.find(m=>m.id===id);if(row)Object.assign(row,request.postDataJSON());data=row?[row]:[];
        }else data=meals;
      }else return intercepted.fulfill({status:404,json:{message:'Unexpected fixture endpoint'}});
      if(request.headers().accept?.includes('application/vnd.pgrst.object+json')&&Array.isArray(data))data=data[0]??null;
      return intercepted.fulfill({status:200,json:data,headers:{'access-control-allow-origin':'*'}});
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>d.accept());
    await page.goto('http://localhost:3000/daily?date='+date);
    await page.getByRole('heading',{name:date+' 看板',exact:false}).waitFor().catch(async e=>{console.log('Page diagnostics:',errors,await page.locator('body').innerText());throw e;});
    await page.getByLabel('推荐用餐时段').selectOption('中午');
    await page.getByRole('button',{name:'✨ 推荐一份套餐'}).click();
    await page.getByText(/糖尿病 · 综合分/).waitFor();
    assert.equal(apiResults[0].disease,'diabetes');assert.equal(apiResults[0].plan.items.length,3);assert.equal(apiResults[0].budget.carbs.available,52);
    await page.locator('summary').click();
    await page.screenshot({path:path.join(output,'desktop.png'),fullPage:true});
    for(let i=0;i<3;i++){
      const prev=apiResults.length;await page.getByRole('button',{name:'🔄 换一套'}).click();
      await page.waitForFunction(()=>document.body.innerText.includes('综合分'));
      assert.equal(apiResults.length,prev+1);
      const previousNames=apiResults[prev-1].plan.items.map(i=>i.portion.food_name);
      assert.ok(apiResults[prev].plan.items.every(i=>!previousNames.includes(i.portion.food_name)));
    }
    assert.equal(apiBodies[3].planHistory.length,3);assert.equal(apiResults[3].plan.score.fatiguePenalty,6);
    assert.equal(new Set(apiResults.slice(0,4).map(r=>r.plan.key)).size,4);
    await page.getByRole('button',{name:'取消关闭'}).click();
    await page.getByRole('button',{name:'✨ 推荐一份套餐'}).click();
    await page.getByText(/糖尿病 · 综合分/).waitFor();
    assert.equal(apiBodies.at(-1).planHistory.length,4);
    await page.reload();await page.getByRole('button',{name:'✨ 推荐一份套餐'}).waitFor();
    await page.getByLabel('推荐用餐时段').selectOption('中午');
    await page.getByRole('button',{name:'✨ 推荐一份套餐'}).click();
    await page.getByText(/糖尿病 · 综合分/).waitFor();
    assert.equal(apiBodies.at(-1).planHistory.length,5);
    await page.setViewportSize({width:390,height:844});
    await page.locator('summary').click();
    await page.screenshot({path:path.join(output,'mobile-fatigue.png'),fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const selected=apiResults.at(-1);failWrites=true;
    await page.getByRole('button',{name:'已吃，记录整餐'}).click();
    await page.getByRole('alert').filter({hasText:'餐时预算_新增字段.sql'}).waitFor();
    assert.equal(meals.length,0);failWrites=false;
    await page.getByRole('button',{name:'已吃，记录整餐'}).click();
    await page.getByRole('dialog').waitFor({state:'hidden'});
    assert.equal(meals.length,3);assert.ok(meals.every(m=>m.meal_time==='中午'));
    assert.equal(meals.reduce((n,m)=>n+m.protein_g,0),selected.plan.totals.protein_g);
    await page.reload();await page.getByRole('button',{name:'✨ 推荐一份套餐'}).waitFor();
    assert.ok(!(await page.locator('body').innerText()).includes('已知摄入'));
    assert.ok((await page.locator('body').innerText()).includes('蛋白质'));
    await page.getByLabel('推荐用餐时段').selectOption('中午');
    await page.getByRole('button',{name:'✨ 推荐一份套餐'}).click();
    await page.getByRole('dialog').getByText(/综合分|暂无符合|缺少/).first().waitFor();
    assert.equal(apiResults.at(-1).budget.carbs.available,52-selected.plan.totals.carbs_g);
    await page.getByRole('button',{name:'取消关闭'}).click();
    meals=[{...meals[0],carbs_g:130,sodium_mg:1500}];
    await page.getByRole('button',{name:'✨ 推荐一份套餐'}).click();
    await page.getByRole('status').filter({hasText:/暂无符合|缺少/}).waitFor();
    assert.equal(await page.getByRole('button',{name:'已吃，记录整餐'}).count(),0);
    await page.screenshot({path:path.join(output,'mobile-empty.png'),fullPage:true});
    await page.getByRole('button',{name:'取消关闭'}).click();failReads=true;
    await page.getByRole('button',{name:'✨ 推荐一份套餐'}).click();
    await page.getByRole('status').filter({hasText:'近期饮食读取失败'}).waitFor();
    failReads=false;
    meals=[{id:'legacy',food_name:'旧记录',eaten_date:date,carbs_g:10,sodium_mg:20,protein_g:null,meal_time:null}];
    await page.reload();await page.getByLabel('旧记录的用餐时段').waitFor();
    await page.getByLabel('推荐用餐时段').selectOption('中午');
    assert.ok((await page.locator('body').innerText()).includes('蛋白质 缺失'));
    await page.getByLabel('旧记录的用餐时段').selectOption('早上');
    await page.waitForFunction(()=>!document.body.innerText.includes('暂从本餐预留'));
    assert.equal(meals[0].meal_time,'早上');
    await page.goto('http://localhost:3000/record?date='+date+'&time='+encodeURIComponent('晚上'));
    await page.getByRole('button',{name:'⌨️ 文字输入'}).click();
    await page.getByPlaceholder('例如：红烧肉、一碗米饭').fill('鸡蛋');
    await page.getByPlaceholder('例如：200').fill('100');
    const missingAlert=page.waitForEvent('dialog');
    await page.getByRole('button',{name:'确认并分析营养'}).click();
    assert.match((await missingAlert).message(),/未能自动生成完整/);
    assert.equal(await page.getByRole('button',{name:'确认并记录这餐'}).count(),0);
    manualCarbs=2;
    await page.getByRole('button',{name:'确认并分析营养'}).click();
    await page.getByText('分析完成，请核对：').waitFor();
    assert.equal(await page.locator('input[name="protein_g"]').count(),0);
    await page.locator('input[name="carbs_g"]').fill('');
    const savedBefore=meals.length;
    await page.getByRole('button',{name:'确认并记录这餐'}).click();
    await page.getByText('请填写有效菜名、重量及非负营养数值。').waitFor();
    assert.equal(meals.length,savedBefore);
    await page.locator('input[name="carbs_g"]').fill('0');
    await page.locator('input[name="carbs_g"]').fill('');
    await page.getByRole('status').filter({hasText:'碳水数值已清空'}).waitFor();
    await page.locator('input[name="carbs_g"]').fill('2');
    await page.getByRole('button',{name:'确认并记录这餐'}).click();
    await page.waitForURL('**/daily?date='+date);
    assert.equal(meals.at(-1).protein_g,null);assert.equal(meals.at(-1).meal_time,'晚上');
    manualProtein=13.5;manualCarbs='10g';
    await page.goto('http://localhost:3000/record?date='+date+'&time='+encodeURIComponent('晚上'));
    await page.getByRole('button',{name:'⌨️ 文字输入'}).click();
    await page.getByPlaceholder('例如：红烧肉、一碗米饭').fill('鸡蛋');
    await page.getByPlaceholder('例如：200').fill('100');
    await page.getByRole('button',{name:'确认并分析营养'}).click();
    await page.getByText('分析完成，请核对：').waitFor();
    assert.equal(await page.locator('input[name="protein_g"]').count(),0);
    assert.equal(await page.locator('input[name="carbs_g"]').inputValue(),'10');
    await page.getByRole('button',{name:'确认并记录这餐'}).click();
    await page.waitForURL('**/daily?date='+date);
    await page.getByText(/蛋白质 13.5g/).waitFor();
    assert.equal(meals.at(-1).protein_g,13.5);
    assert.equal(meals.at(-1).carbs_g,10);
    await page.screenshot({path:path.join(output,'mobile-daily.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('Browser passed: plans/fatigue, three-row save/protein sum, budget reload, no-candidate/error, legacy classification, manual unknown protein, mobile layout.');
    fs.writeFileSync(path.join(output,'browser-result.json'),JSON.stringify({passed:true,pageErrors:errors,requests:apiBodies.length},null,2));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
