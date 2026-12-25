const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(file, mocks = {}, runtime = {}) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017} }).outputText;
  vm.runInNewContext(js, {exports, Request, Response, console, process:{env:runtime.env??{}},
    require: name => mocks[name] ?? (name.startsWith('@/') ? load('src/'+name.slice(2)+'.ts',mocks,runtime) :
      name.startsWith('./') ? load(path.join(path.dirname(file), name + '.ts'),mocks,runtime) : require(name)),
    fetch:runtime.fetch??(()=>{throw new Error('External services must not be called');}),
  });
  return exports;
}
const alg = load('src/lib/recommendation.ts');
const plans = load('src/lib/meal-plan.ts');
const nutrition = load('src/lib/nutrition-input.ts');
test('nutrition estimates accept complete values and expected units without inventing missing amounts',()=>{
  const result=nutrition.normalizeNutrition({food_name:' 红烧肉 ',weight_g:'200 克',carbs_g:'10g',sodium_mg:'600 mg',calories:'500 kcal',protein_g:null});
  assert.equal(result.food_name,'红烧肉');assert.equal(result.carbs_g,10);assert.equal(result.sodium_mg,600);assert.equal(result.weight_g,200);assert.equal(result.calories,500);assert.equal(result.protein_g,null);
  for(const value of [undefined,null,'','未知','10–20mg','10-20g蛋白质','10mg',-1,Infinity,true,{}])assert.equal(nutrition.normalizeNutrition({carbs_g:value}).carbs_g,null);
  assert.equal(nutrition.normalizeNutrition({carbs_g:'约10-20g'}).carbs_g,15);
  assert.equal(nutrition.normalizeNutrition({carbs_g:0}).carbs_g,0);
  assert.equal(nutrition.normalizeNutrition({carbs_g:'0 g'}).carbs_g,0);
});
const date = '2026-10-26';
const food = (overrides={}) => ({name:'样例菜',base_weight:100,dish_category:'热菜',diet_type:'半荤半素',cooking_methods:['蒸'],basic_tastes:['鲜'],flavor_profiles:['原味'],gi_index:'低',carbs:10,protein:10,fat:3,fiber:3,sodium:100,potassium:300,calories:107,...overrides});
const profile = (disease='none') => ({disease,tastes:['鲜'],carb_limit:130,sodium_limit:1500});
const meal = (overrides={}) => ({food_name:'昨天的菜',eaten_date:date,created_at:date+'T08:00:00Z',carbs_g:20,sodium_mg:100,...overrides});
const rank = (foods,meals=[],p=profile(),history=[],time='中午') => alg.rankFoods(foods,meals,p,date,time,history);
const detail = (result,key) => result.score.healthDetails.find(d=>d.dimension===key).points;

test('each disease profile has exactly 70 health points and expected emphasis',()=>{
  for(const weights of Object.values(alg.HEALTH_WEIGHTS))assert.equal(Object.values(weights).reduce((a,b)=>a+b,0),70);
  assert.ok(alg.HEALTH_WEIGHTS.diabetes.gi > alg.HEALTH_WEIGHTS.diabetes.sodium);
  assert.ok(alg.HEALTH_WEIGHTS.hypertension.sodium > alg.HEALTH_WEIGHTS.hypertension.gi);
});
test('200g portion scales nutrients from any valid base weight; never scales GI',()=>{
  assert.equal(alg.portionFor(food()).carbs_g,20);assert.equal(alg.portionFor(food()).sodium_mg,200);assert.equal(alg.portionFor(food()).calories,214);
  assert.equal(alg.portionFor(food({base_weight:50})).carbs_g,40);
  assert.equal(alg.portionFor(food({base_weight:0})),null);assert.equal(alg.portionFor(food({sodium:null})),null);
});
test('equivalent nutritional densities give equivalent scores regardless of base weight',()=>{
  const a=food();const b=food({base_weight:200,carbs:20,fat:6,fiber:6,sodium:200,potassium:600,calories:214});
  assert.equal(rank([a]).ranked[0].score.total,rank([b]).ranked[0].score.total);
});
test('disease changes winner for a GI/fiber vs sodium/potassium tradeoff',()=>{
  const foods=[food({name:'低GI纤维菜',gi_index:'低',fiber:4,sodium:250,potassium:50}),food({name:'低钠高钾菜',gi_index:'高',fiber:0,sodium:30,potassium:400})];
  assert.equal(rank(foods,[],profile('diabetes')).ranked[0].portion.food_name,'低GI纤维菜');
  assert.equal(rank(foods,[],profile('hypertension')).ranked[0].portion.food_name,'低钠高钾菜');
});
test('comorbidity penalizes GI and sodium while rewarding fiber and potassium',()=>{
  const p=profile('both'), base=rank([food()],[],p).ranked[0];
  for(const [key,changes] of [['gi',{gi_index:'高'}],['sodium',{sodium:250}],['fiber',{fiber:0}],['potassium',{potassium:0}]]){
    assert.ok(detail(base,key)>detail(rank([food(changes)],[],p).ranked[0],key),key);
  }
});
test('over-budget foods are rejected before taste, variety and scene bonuses',()=>{
  assert.equal(rank([food({sodium:751})]).ranked.length,0);
  assert.equal(rank([food({carbs:66})]).ranked.length,0);
  assert.equal(rank([food({sodium:100.0001})],[],{...profile(),sodium_limit:500}).ranked.length,0);
});
test('zero remainder permits only genuinely zero nutrients, no implicit minimum',()=>{
  const p={...profile(),carb_limit:0,sodium_limit:0};
  assert.equal(rank([food()],[],p).ranked.length,0);
  assert.equal(rank([food({carbs:0,sodium:0})],[],p).ranked.length,1);
});
test('todays actual consumption reduces remaining budget and future records are ignored',()=>{
  assert.equal(rank([food()],[meal({carbs_g:125})]).ranked.length,0);
  assert.equal(rank([food()],[meal({eaten_date:'2026-10-27',carbs_g:9999})]).ranked.length,1);
});
test('invalid/missing intake or limits cannot silently become zero',()=>{
  assert.match(rank([food()],[meal({sodium_mg:null})]).message,/缺失/);
  assert.match(rank([food()],[],{...profile(),carb_limit:-1}).message,/有效/);
  assert.equal(alg.numeric(''),null);assert.equal(alg.numeric(false),null);assert.equal(alg.numeric(Infinity),null);
});
test('new basic/compound taste fields work and aliases match without old tastes column',()=>{
  const c=rank([food({basic_tastes:['淡'],flavor_profiles:['清蒸']})],[],{...profile(),tastes:['清淡']}).ranked[0];
  assert.equal(c.score.taste,10);
  assert.equal(rank([food()],[],{...profile(),tastes:[]}).ranked[0].score.taste,5);
});
test('fourth consecutive sour recommendation loses six taste points',()=>{
  const foods=['酸一','酸二','酸三','酸四'].map(name=>food({name,basic_tastes:['酸']}));
  const p={...profile(),tastes:['酸']};
  const before=rank([foods[3]],[],p).ranked[0];
  const after=rank(foods,[],p,['酸一','酸二','酸三']).ranked[0];
  assert.equal(after.portion.food_name,'酸四');assert.equal(after.score.fatiguePenalty,6);assert.ok(after.score.taste<before.score.taste);
});
test('only the last consecutive three count; an intervening taste resets fatigue',()=>{
  const foods=['a','b','c','d','e'].map(name=>food({name,basic_tastes:[name==='d'?'甜':'酸']}));
  assert.equal(rank(foods,[],profile(),['a','b']).ranked[0].score.fatiguePenalty,0);
  assert.equal(rank(foods,[],profile(),['a','b','c','d']).ranked[0].score.fatiguePenalty,0);
});
test('recent same dish is penalized, not silently excluded; old history expires',()=>{
  const today=rank([food()],[meal({food_name:'[AI推荐] 样例菜'})]).ranked[0];assert.equal(today.score.repetitionPenalty,5);
  const yesterday=rank([food()],[meal({food_name:'样例菜',eaten_date:'2026-10-25'})]).ranked[0];assert.equal(yesterday.score.repetitionPenalty,3);
  const old=rank([food()],[meal({food_name:'样例菜',eaten_date:'2026-10-19'})]).ranked[0];assert.equal(old.score.repetitionPenalty,0);
});
test('latest actual meal drives meat/vegetable balance; unknown names get no guessed bonus',()=>{
  const foods=[food({name:'肉',diet_type:'纯荤'}),food({name:'素',diet_type:'纯素'})];
  const a=rank(foods,[meal({food_name:'肉'})]).ranked.find(c=>c.portion.food_name==='素');assert.equal(a.score.balanceBonus,5);
  assert.equal(rank([foods[1]],[meal({food_name:'没匹配到的肉'})]).ranked[0].score.balanceBonus,0);
});
test('breakfast staples, noon hot meat and low-fat dinner soup get scene bonus',()=>{
  assert.equal(rank([food({name:'包子',dish_category:'主食'})],[],profile(),[],'早上').ranked[0].score.scene,10);
  assert.equal(rank([food()],[],profile(),[],'中午').ranked[0].score.scene,10);
  assert.equal(rank([food({name:'清汤',dish_category:'汤羹',cooking_methods:['煮'],fat:2})],[],profile(),[],'晚上').ranked[0].score.scene,10);
  assert.equal(rank([food({name:'油汤',dish_category:'汤羹',fat:15})],[],profile(),[],'晚上').ranked[0].score.scene,4);
});
test('missing optional nutrition earns zero contribution rather than a healthy default',()=>{
  const score=rank([food({gi_index:null,fiber:null,potassium:null,fat:null})]).ranked[0].score;
  assert.equal(score.missingNutrients.length,4);for(const key of ['gi','fiber','potassium','fat'])assert.equal(score.healthDetails.find(d=>d.dimension===key).points,0);
});
test('bounded, additive and deterministic scores across disease profiles',()=>{
  for(const disease of Object.keys(alg.HEALTH_WEIGHTS))for(let i=0;i<60;i++){
    const f=food({name:'菜'+i,carbs:i,sodium:i*10,fiber:i/5,fat:i,potassium:i*20,gi_index:['低','中','高'][i%3]});
    const a=rank([f],[],profile(disease));
    for(const c of a.ranked){const s=c.score;assert.ok(s.total>=0&&s.total<=100);assert.equal(s.total,alg.round(s.health+s.taste+s.diversity+s.scene));assert.ok(s.health<=70&&s.taste<=10&&s.diversity<=10&&s.scene<=10);}
    assert.equal(JSON.stringify(a),JSON.stringify(rank([f],[],profile(disease))));
  }
});
test('empty/exhausted pools do not reset exclusions or constraints',()=>{
  assert.equal(rank([]).ranked.length,0);assert.equal(rank([food()],[],profile(),['样例菜']).ranked.length,0);
});
test('date range handles month/year boundaries and rejects impossible dates',()=>{
  assert.equal(alg.daysBefore('2026-01-02',6),'2025-12-27');assert.equal(alg.validDate('2026-02-30'),false);assert.equal(alg.validDate(date),true);
});

function routeWith({p=profile(),rows=[],foods=[food()],failure=null,authFailure=false,authError=null}={}){
  const calls=[];
  const db={auth:{getUser:async()=>({data:{user:authFailure||authError?null:{id:'real-user'}},error:authError||(authFailure?{}:null)})},from(table){
    const q={select(){return q},eq(k,v){calls.push([table,k,v]);return q},gte(k,v){calls.push([table,k,v]);return q},lte(k,v){calls.push([table,k,v]);return q},order(){return q},
      maybeSingle:async()=>({data:p,error:failure==='profiles'?{}:null}),
      range:async(start,end)=>{calls.push([table,'range',start]);return {data:(table==='foods'?foods:rows).slice(start,end+1),error:failure===table?{}:null};}};return q;
  }};
  return {route:load('src/app/api/recommend/route.ts',{'@supabase/supabase-js':{createClient:()=>db}}),calls};
}
const request=(body={date,currentTime:'中午'},auth=true)=>new Request('http://test/api/recommend',{method:'POST',headers:auth?{Authorization:'Bearer fixture'}:{},body:JSON.stringify(body)});
test('API validates auth and inputs before database access',async()=>{
  const {route}=routeWith();assert.equal((await route.POST(request(undefined,false))).status,401);
  assert.equal((await route.POST(request({date:'bad',currentTime:'中午'}))).status,400);
  assert.equal((await route.POST(request({date,currentTime:'中午',currentHistory:[null]}))).status,400);
  assert.equal((await route.POST(new Request('http://test',{method:'POST',body:'broken'}))).status,400);
});
test('API ignores forged browser disease/limits and queries authenticated user/date',async()=>{
  const {route,calls}=routeWith({p:profile('hypertension')});
  const response=await route.POST(request({date,currentTime:'中午',disease:'diabetes',remainingCarbs:9999}));const data=await response.json();
  assert.equal(data.disease,'hypertension');assert.equal(data.weight_g,200);assert.equal(data.sodium_mg,200);assert.equal(data.score.healthDetails.find(d=>d.dimension==='sodium').max,30);
  assert.ok(calls.some(([t,k,v])=>t==='profiles'&&k==='id'&&v==='real-user'));
  assert.ok(calls.some(([t,k,v])=>t==='meals'&&k==='user_id'&&v==='real-user'));
  assert.ok(calls.some(([t,k,v])=>t==='meals'&&k==='eaten_date'&&v==='2026-10-20'));
});
test('API paginates meals; second page cannot be omitted from intake',async()=>{
  const rows=Array.from({length:500},()=>meal({carbs_g:0,sodium_mg:0}));rows.push(meal({carbs_g:130}));
  const {route,calls}=routeWith({rows});const data=await (await route.POST(request())).json();
  assert.equal(data.recommendation,null);assert.ok(calls.some(([t,k,v])=>t==='meals'&&k==='range'&&v===500));
});
test('database failures and expired sessions never produce a recommendation',async()=>{
  for(const failure of ['foods','meals','profiles'])assert.equal((await routeWith({failure}).route.POST(request())).status,500);
  assert.equal((await routeWith({authFailure:true}).route.POST(request())).status,401);
  assert.equal((await routeWith({p:null}).route.POST(request())).status,400);
});

test('auth connectivity failures are unavailable, not expired sessions, and cannot query data',async()=>{
  for (const authError of [{name:'AuthRetryableFetchError',status:0},{status:503}]) {
    const {route,calls}=routeWith({authError});
    const response=await route.POST(request());
    assert.equal(response.status,503);
    assert.match((await response.json()).error,/无法连接/);
    assert.equal(calls.length,0);
  }
  assert.equal((await routeWith({authError:{status:401}}).route.POST(request())).status,401);
});

test('main meals divide daily limits 30/40/30 with no carry-forward',()=>{
  const p={carb_limit:250,sodium_limit:2000};
  for(const [time,carbs,sodium] of [['早上',75,600],['中午',100,800],['晚上',75,600]]){
    const b=alg.calculateMealBudget([],p,date,time).budget;
    assert.equal(b.carbs.available,carbs);assert.equal(b.sodium.available,sodium);
  }
  assert.equal(alg.calculateMealBudget([],p,date,'invalid').budget,undefined);
});

test('saved dishes accumulate within meal; changing afternoon/lunch cannot reset shared budget',()=>{
  const rows=[meal({meal_time:'中午',carbs_g:20,sodium_mg:200}),meal({meal_time:'下午',carbs_g:12,sodium_mg:100})];
  for(const time of ['中午','下午']){
    const b=alg.calculateMealBudget(rows,profile(),date,time).budget;
    assert.equal(b.carbs.target,52);assert.equal(b.carbs.available,20);assert.equal(b.sodium.available,300);
    assert.equal(b.carbs.consumed,32);
  }
  assert.equal(alg.calculateMealBudget(rows,profile(),date,'晚上').budget.carbs.available,39);
  rows.push(meal({meal_time:'中午',carbs_g:20,sodium_mg:300}));
  assert.equal(alg.calculateMealBudget(rows,profile(),date,'下午').budget.carbs.available,0);
  assert.equal(rank([food()],rows).ranked.length,0);
});

test('daily remainder constrains a meal when another meal overspent',()=>{
  const b=alg.calculateMealBudget([meal({meal_time:'早上',carbs_g:125,sodium_mg:1450})],profile(),date,'晚上').budget;
  assert.equal(b.carbs.consumed,0);assert.equal(b.carbs.available,5);assert.equal(b.sodium.available,50);
});

test('legacy unassigned meals reserve budget without guessing creation time; classification restores precise allowance',()=>{
  const row=meal({created_at:'2026-10-26T23:59:59Z',carbs_g:20,sodium_mg:100});
  const unknown=alg.calculateMealBudget([row],profile(),date,'中午').budget;
  assert.equal(unknown.unassignedCount,1);assert.equal(unknown.carbs.available,32);assert.equal(unknown.carbs.consumed,0);
  const known=alg.calculateMealBudget([{...row,meal_time:'早上'}],profile(),date,'中午').budget;
  assert.equal(known.carbs.available,52);assert.equal(known.unassignedCount,0);
  assert.equal(known.carbs.dailyRemaining,unknown.carbs.dailyRemaining);
  const invalid=alg.calculateMealBudget([{...row,meal_time:'unknown'}],profile(),date,'中午').budget;
  assert.equal(invalid.carbs.available,32);
});

test('meal cap rejects foods below daily cap and allows exact meal boundary only',()=>{
  const p={...profile(),carb_limit:100,sodium_limit:1000};
  assert.equal(rank([food({carbs:20,sodium:200})],[],p).ranked.length,1);
  assert.equal(rank([food({carbs:20.00001,sodium:200})],[],p).ranked.length,0);
  assert.equal(rank([food({carbs:20,sodium:200.00001})],[],p).ranked.length,0);
  assert.equal(rank([food({carbs:20,sodium:200})],[],p,[],'早上').ranked.length,0);
});

test('selected date alone contributes and missing intake blocks allocation',()=>{
  const rows=[meal({eaten_date:'2026-10-25',carbs_g:100}),meal({eaten_date:'2026-10-27',carbs_g:100})];
  assert.equal(alg.calculateMealBudget(rows,profile(),date,'中午').budget.carbs.available,52);
  assert.match(alg.calculateMealBudget([meal({carbs_g:null})],profile(),date,'中午').error,/缺失/);
});

test('API returns authoritative budget even with no candidate and ignores forged allocations',async()=>{
  const {route}=routeWith({rows:[meal({meal_time:'中午',carbs_g:52,sodium_mg:600})]});
  const data=await(await route.POST(request({date,currentTime:'下午',budget:{carbs:999},remainingSodium:9999}))).json();
  assert.equal(data.recommendation,null);assert.equal(data.budget.carbs.available,0);
  assert.equal(data.budget.time,'下午');assert.equal(data.budget.sodium.available,0);
});

const trio = () => [food({name:'米饭',dish_category:'主食',carbs:25,protein:3,sodium:5}),
  food({name:'清蒸鱼',diet_type:'纯荤',carbs:0,protein:20,sodium:100}),
  food({name:'清炒菠菜',diet_type:'纯素',carbs:3,protein:2,sodium:50})];
test('protein scales with weight, zero stays zero, unknown stays null',()=>{
  assert.equal(alg.portionFor(food({protein:8}),150).protein_g,12);
  assert.equal(alg.portionFor(food({protein:0}),75).protein_g,0);
  for(const protein of [null,undefined,-1,'',false])assert.equal(alg.portionFor(food({protein}),75).protein_g,null);
});
test('role screening requires real protein data and distinguishes vegetables from any vegetarian food',()=>{
  assert.equal(plans.foodRoles(food({name:'豆腐',diet_type:'纯素',protein:8}))[0],'protein');
  assert.equal(plans.foodRoles(food({name:'蛋糕',protein:8})).length,0);
  assert.equal(plans.vegetableKind(food({name:'土豆泥',diet_type:'纯素',protein:2})),'starchy');
  assert.equal(plans.foodRoles(food({name:'鸡肉',protein:null})).length,0);
  assert.equal(plans.foodRoles(trio()[2])[0],'vegetable');
});
test('plan sums three distinct role portions and enforces entire meal caps',()=>{
  const result=plans.recommendPlan(trio(),[],profile(),date,'中午');
  assert.ok(result.plan);const plan=result.plan;
  assert.deepEqual(Array.from(plan.items,i=>i.role),['staple','protein','vegetable']);
  assert.equal(new Set(plan.items.map(i=>i.portion.food_name)).size,3);
  for(const key of ['carbs_g','sodium_mg','protein_g','weight_g','calories'])assert.equal(plan.totals[key],plan.items.reduce((n,i)=>n+i.portion[key],0));
  assert.ok(plan.totals.carbs_g<=52&&plan.totals.sodium_mg<=600);
  assert.ok(plan.items.every(i=>plans.ROLE_PORTIONS[i.role].includes(i.portion.weight_g)));
  assert.equal(plan.score.total,alg.round(plan.score.health+plan.score.taste+plan.score.diversity+plan.score.scene));
  const tooSmall={...profile(),carb_limit:60}; // 24g lunch: staple alone needs >=25g.
  assert.equal(plans.recommendPlan(trio(),[],tooSmall,date,'中午').plan,null);
  // Each dish fits separately, their sum does not: no fallback.
  const sodiumTight={...profile(),sodium_limit:250};
  assert.equal(plans.recommendPlan(trio(),[],sodiumTight,date,'中午').plan,null);
});
test('same names with different weights cannot masquerade as a new plan',()=>{
  const first=plans.recommendPlan(trio(),[],profile(),date,'中午');
  const history=[first.plan.items.map(i=>i.portion.food_name)];
  assert.equal(plans.recommendPlan(trio(),[],profile(),date,'中午',history).plan,null);
  assert.equal(plans.recommendPlan(trio().slice(0,2),[],profile(),date,'中午').plan,null);
});
test('plan taste fatigue follows same role across last three complete plans',()=>{
  const foods=[...trio(),food({name:'荞麦饭',dish_category:'主食',protein:3,carbs:20,sodium:10})];
  const history=Array.from({length:3},()=>['米饭','清蒸鱼','清炒菠菜']);
  const result=plans.recommendPlan(foods,[],profile(),date,'中午',history);
  assert.ok(result.plan);assert.equal(result.plan.score.fatiguePenalty,6);
});
test('API plan response uses cloud budget and rejects malformed histories',async()=>{
  const {route}=routeWith({foods:trio()});
  const result=await(await route.POST(request({date,currentTime:'中午',mode:'plan',remainingCarbs:9999}))).json();
  assert.equal(result.plan.items.length,3);assert.equal(result.budget.carbs.target,52);
  assert.ok(result.plan.totals.protein_g>0);
  assert.equal((await route.POST(request({date,currentTime:'中午',mode:'plan',planHistory:[['only one']]}))).status,400);
});

const lunchBudget = (rows=[],p=profile()) => alg.calculateMealBudget(rows,p,date,'中午').budget;
function analyzeFixture({rows=[],error=null,estimates=[],apiKey='fixture'}={}){
  let calls=0;const queries=[];
  const db={from(table){assert.equal(table,'foods');let name;const q={select(){return q},eq(k,v){assert.equal(k,'name');name=v;queries.push(v);return q},ilike(k,v){assert.equal(k,'name');name=v.slice(1,-1);return q},limit:async()=>({data:rows.filter(r=>r.name.includes(name)),error})};return q}};
  const route=load('src/app/api/analyze/route.ts',{'@supabase/supabase-js':{createClient:()=>db}},{env:{ZHIPU_API_KEY:apiKey},fetch:async()=>{
    const value=estimates[calls++];return Response.json({choices:[{message:{content:JSON.stringify(value??{})}}]});
  }});
  return {run:(body={text:'红烧肉',weightG:200})=>route.POST(new Request('http://test/api/analyze',{method:'POST',body:JSON.stringify(body)})),calls:()=>calls,queries};
}
test('manual nutrition uses exact database values scaled by weight, without an AI key or AI request',async()=>{
  const f=analyzeFixture({rows:[food({name:'红烧肉',base_weight:100,carbs:3.678915,sodium:222.127474})],apiKey:''});
  const response=await f.run({text:' 红烧肉 ',weightG:200}),data=await response.json();
  assert.equal(response.status,200);assert.equal(data.source,'foods');assert.equal(data.carbs_g,7.35783);assert.equal(data.sodium_mg,444.254948);assert.equal(f.calls(),0);
  assert.equal((await f.run({text:'红烧肉',weightG:0})).status,400);
});
test('AI fallback retries missing carbs automatically and respects the typed portion weight',async()=>{
  const f=analyzeFixture({estimates:[{food_name:'新菜',weight_g:100,sodium_mg:60,calories:90},{food_name:'新菜',weight_g:100,carbs_g:'10g',sodium_mg:'600mg',calories:500}]});
  const response=await f.run(),data=await response.json();
  assert.equal(response.status,200);assert.equal(data.carbs_g,10);assert.equal(data.weight_g,200);assert.equal(data.food_name,'红烧肉');assert.equal(data.source,'ai');assert.equal(f.calls(),2);
});
test('incomplete AI estimates never return a successful empty or zero-filled form',async()=>{
  const f=analyzeFixture({estimates:[{carbs_g:null},{carbs_g:'未知'}]});
  assert.equal((await f.run()).status,502);assert.equal(f.calls(),3);
});
test('a useful partial estimate keeps unknown fields blank and prefers the most complete response',async()=>{
  const f=analyzeFixture({estimates:[{carbs_g:10,sodium_mg:60},{sodium_mg:80},{}]});
  const response=await f.run(),data=await response.json();
  assert.equal(response.status,200);assert.equal(data.partial,true);
  assert.equal(data.carbs_g,10);assert.equal(data.sodium_mg,60);assert.equal(data.calories,null);
});
test('food library failures do not silently replace known food data with AI estimates',async()=>{
  const f=analyzeFixture({error:{message:'offline'}});assert.equal((await f.run()).status,503);assert.equal(f.calls(),0);
});
test('ambiguous duplicate food names are not arbitrarily selected',async()=>{
  const f=analyzeFixture({rows:[food({name:'红烧肉'}),food({name:'红烧肉',carbs:99})],apiKey:''});
  assert.equal((await f.run()).status,503);
});
test('weekly fixed staple fits the meal allowance or preserves a safe original',()=>{
  const weekly = load('src/lib/weekly-prep.ts');
  const foods = [...trio(), food({name:'馒头',dish_category:'主食',carbs:85,protein:7,sodium:10})];
  const target = profile('diabetes');
  const requirements = {...weekly.EMPTY_REQUIREMENTS, stapleLock:'馒头'};
  const plan = weekly.generateWeekPlan(foods,[],target,date,[],requirements);
  const meals = plan.flatMap(day => day.meals.map(meal => ({day,meal})));
  assert.ok(meals.length > 0);
  for(const {day,meal} of meals) {
    const {budget}=alg.calculateMealBudget([],target,day.date,meal.time);
    assert.ok(meal.totals.carbs_g <= budget.carbs.available);
    assert.ok(meal.totals.sodium_mg <= budget.sodium.available);
    assert.equal(meal.items.find(item=>item.role==='staple').name,'米饭');
  }
});
test('photo recognition uses matched library nutrients after identifying food and weight',async()=>{
  const f=analyzeFixture({rows:[food({name:'红烧肉',carbs:4})],estimates:[{food_name:'红烧肉',weight_g:150}]});
  const r=await f.run({imageBase64:'data:image/png;base64,fixture'}),data=await r.json();
  assert.equal(r.status,200);assert.equal(data.source,'foods');assert.equal(data.carbs_g,6);assert.equal(f.calls(),1);
});
test('balanced carbohydrate scoring rewards the agreed interval, not near-zero intake',()=>{
  const b=lunchBudget().carbs;
  assert.equal(plans.carbQuality(35,b),1);
  assert.ok(plans.carbQuality(5,b)<plans.carbQuality(35,b));
  assert.ok(Math.abs(plans.carbQuality(31.2,b)-1)<1e-12);assert.ok(Math.abs(plans.carbQuality(44.2,b)-1)<1e-12);
  assert.equal(plans.carbQuality(52,b),0.5);assert.equal(plans.carbQuality(52.00001,b),0);
});
test('carbohydrate interval deducts eaten and legacy reserved intake and caps at daily remainder',()=>{
  for(const meal_time of ['中午',null]){
    const b=lunchBudget([meal({meal_time,carbs_g:20})]).carbs;
    assert.ok(Math.abs(plans.carbQuality(5,b)-5/11.2)<1e-12);
    assert.equal(plans.carbQuality(12,b),1);assert.equal(plans.carbQuality(24,b),1);
    assert.equal(plans.carbQuality(32,b),0.5);
  }
  const b=lunchBudget([meal({meal_time:'早上',carbs_g:125})]).carbs;
  assert.equal(b.available,5);assert.equal(plans.carbQuality(5,b),1);assert.equal(plans.carbQuality(6,b),0);
});
test('zero or already-filled carbohydrate references stay finite without inventing extra budget',()=>{
  const zero=lunchBudget([],{...profile(),carb_limit:0}).carbs;
  assert.equal(plans.carbQuality(0,zero),1);assert.equal(plans.carbQuality(0.001,zero),0);
  const b=lunchBudget([meal({meal_time:'中午',carbs_g:46})]).carbs;
  assert.equal(plans.carbQuality(0,b),1);assert.equal(plans.carbQuality(6,b),0.5);
});
test('sodium plateau uses cumulative meal intake and retains hard cap',()=>{
  const b=lunchBudget().sodium;
  for(const n of [0,100,300,420])assert.equal(plans.sodiumQuality(n,b),1);
  assert.ok(Math.abs(plans.sodiumQuality(540,b)-1/3)<1e-12);
  assert.equal(plans.sodiumQuality(600,b),0);assert.equal(plans.sodiumQuality(601,b),0);
  const eaten=lunchBudget([meal({meal_time:'中午',sodium_mg:300})]).sodium;
  assert.equal(plans.sodiumQuality(120,eaten),1);
  assert.ok(Math.abs(plans.sodiumQuality(240,eaten)-1/3)<1e-12);
  const zero=lunchBudget([],{...profile(),sodium_limit:0}).sodium;
  assert.equal(plans.sodiumQuality(0,zero),1);assert.equal(plans.sodiumQuality(1,zero),0);
});
test('fat has a 0-to-5g plateau, linear decline to 20, and missing is not healthy zero',()=>{
  for(const n of [0,1,5])assert.equal(plans.fatQuality(n),1);
  assert.equal(plans.fatQuality(12.5),0.5);assert.equal(plans.fatQuality(20),0);
  for(const n of [25,null,Infinity,-1])assert.equal(plans.fatQuality(n),0);
});
const balancedTrio=()=>trio().map((f,i)=>({...f,carbs:i===0?22:0,sodium:50,fat:3}));
test('plateau ties prefer 150/100/200g and remain deterministic under food ordering',()=>{
  const foods=balancedTrio(),a=plans.recommendPlan(foods,[],profile(),date,'中午').plan;
  assert.deepEqual(Array.from(a.items,i=>i.portion.weight_g),[150,100,200]);
  assert.equal(JSON.stringify(a),JSON.stringify(plans.recommendPlan([...foods].reverse(),[],profile(),date,'中午').plan));
  assert.equal(a.score.health,alg.round(a.score.healthDetails.reduce((n,d)=>n+d.points,0)));
  assert.equal(a.score.total,alg.round(a.score.health+a.score.taste+a.score.diversity+a.score.scene));
});
test('whole-plan ranking rejects the previous near-zero carb advantage',()=>{
  const foods=balancedTrio();foods[0].carbs=35;
  foods.push({...foods[0],name:'异常低碳主食',carbs:2.5});
  const result=plans.recommendPlan(foods,[],profile(),date,'中午');
  assert.equal(result.plan.items[0].portion.food_name,'米饭');
  assert.equal(result.plan.totals.carbs_g,35);
});
test('plan removes old fat and sodium-density rewards within the new plateaus',()=>{
  const run=(sodium,fat)=>plans.recommendPlan(balancedTrio().map(f=>({...f,sodium,fat})),[],profile(),date,'中午').plan;
  const a=run(0,0),b=run(80,5); // full meal 360mg remains below the 420mg plateau
  assert.equal(a.score.total,b.score.total);
  assert.deepEqual(Array.from(b.items,i=>i.portion.weight_g),[150,100,200]);
  assert.equal(b.score.healthDetails.find(d=>d.dimension==='sodium').points,15);
  assert.equal(b.score.healthDetails.find(d=>d.dimension==='fat').points,10);
});

test('vegetable roles use ingredient hints rather than vegan labels; mixed protein dishes stay separate',()=>{
  for(const name of ['蚝油生菜','蚝油西兰花','鱼香茄子','清炒鸡腿菇']) {
    assert.equal(plans.foodRoles(food({name,diet_type:'半荤半素',protein:2}))[0],'vegetable');
    assert.equal(plans.vegetableKind(food({name})),'non-starchy');
  }
  for(const name of ['虾仁西兰花','菠菜猪肝汤','莲藕排骨汤','番茄炒蛋'])assert.equal(plans.vegetableKind(food({name})),null);
  for(const name of ['莲藕','凉拌藕片','土豆丝','炒地三鲜'])assert.equal(plans.vegetableKind(food({name})),'starchy');
  assert.equal(plans.foodRoles(food({name:'虾仁西兰花',protein:10}))[0],'protein');
  assert.equal(plans.foodRoles(food({name:'蚝油生菜',protein:null})).length,0);
});

test('switching prefers zero overlap, then one, then two without relaxing budgets',()=>{
  const base=balancedTrio(),names=base.map(f=>f.name),other=base.map((f,i)=>({...f,name:['杂粮饭','蒸鸡肉','清炒生菜'][i],fiber:0,gi_index:'高'}));
  for(const count of [3,2,1]){
    const r=plans.recommendPlan([...base,...other.slice(0,count)],[],profile(),date,'中午',[names]);
    assert.ok(r.plan);assert.equal(r.selection.overlap,3-count);
    assert.ok(r.plan.totals.carbs_g<=r.budget.carbs.available&&r.plan.totals.sodium_mg<=r.budget.sodium.available);
  }
  const r=plans.recommendPlan([...base,...other.map(f=>({...f,sodium:10000})),{...base[2],name:'清炒生菜'}],[],profile(),date,'中午',[names]);
  assert.equal(r.selection.overlap,2);assert.equal(r.plan.items[2].portion.food_name,'清炒生菜');
});

test('within three points of the group maximum, prefer less displayed dishes; do not drift outside the window',()=>{
  const base=balancedTrio();base[2].fiber=3;
  const history=[['旧主食','旧荤菜',base[2].name],['另一主食','另一荤菜','另一蔬菜']];
  const run=extra=>plans.recommendPlan([...base,extra],[],profile(),date,'中午',history);
  const near={...base[2],name:'清炒生菜',fiber:2.9};
  const r=run(near);assert.equal(r.plan.items[2].portion.food_name,'清炒生菜');assert.ok(r.selection.scoreGap<=3);
  const far={...near,fiber:0,gi_index:'高'};
  assert.equal(run(far).plan.items[2].portion.food_name,base[2].name);
  const reversed=plans.recommendPlan([near,...base].reverse(),[],profile(),date,'中午',history);
  assert.equal(JSON.stringify(r.plan),JSON.stringify(reversed.plan));
});

test('similar-score vegetables prefer non-starchy but starchy options remain a valid fallback',()=>{
  const base=balancedTrio(),lotus={...base[2],name:'莲藕',fiber:3},leaf={...base[2],fiber:2.9};
  assert.equal(plans.recommendPlan([base[0],base[1],lotus,leaf],[],profile(),date,'中午').plan.items[2].portion.food_name,leaf.name);
  const r=plans.recommendPlan([base[0],base[1],lotus],[],profile(),date,'中午');
  assert.ok(r.plan);assert.equal(r.selection.vegetableKind,'starchy');
});

test('selecting every dish regenerates a plan and invalid swap requests are rejected', async () => {
  const {route}=routeWith({foods:trio()});
  const swap = (swapRoles,fixed=[]) => route.POST(request({date,currentTime:'中午',mode:'plan',swapRoles,fixed}));
  const all = await swap(['staple','protein','vegetable']);
  assert.equal(all.status,200);
  const {plan}=await all.json();
  assert.equal(plan.items.length,3);
  assert.equal((await swap(['protein','protein'])).status,400);
  assert.equal((await swap(['protein'])).status,400);
  assert.equal((await swap(['protein'],plan.items.filter(i=>i.role!=='protein'))).status,200);
  assert.equal((await swap(['protein'],plan.items.slice(0,2))).status,400);
});

test('spoken food preserves names, parses grams and rejects ambiguous weights',()=>{
  const {spokenMeal,splitFoods}=load('src/lib/spoken-food.ts');
  for(const [text,name,value] of [['米饭两百克。','米饭',200],['我吃了一百五十克豆腐','豆腐',150],['鸡蛋 ５０g','鸡蛋',50],['一碗冬瓜汤','一碗冬瓜汤',null],['三杯鸡','三杯鸡',null],['米饭一百五克','米饭一百五克',null],['米饭100克和鱼80克','米饭100克和鱼80克',null]]){
    const {dish,weight}=spokenMeal(text);
    assert.equal(dish,name);assert.equal(weight,value);
  }
  assert.deepEqual([...splitFoods('家里有番茄，还有鸡蛋和白菜、番茄。')],['番茄','鸡蛋','白菜']);
});

test('photo estimates retain the returned weight including 500 g',async()=>{
  const fixture=analyzeFixture({estimates:[{food_name:'菜',weight_g:500,carbs_g:20,sodium_mg:800,calories:420}]});
  const res=await fixture.run({imageBase64:'data:image/png;base64,fixture'});
  assert.equal((await res.json()).weight_g,500);
});
