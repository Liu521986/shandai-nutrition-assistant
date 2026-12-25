// node experiment/compare.cjs [--live]   (Node 22+)
// Offline uses the actual recommender. --live adds one independent request per scenario/repetition.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const foods = require('./foods.json');
const live = process.argv.includes('--live');
const model = 'glm-4-flash-250414';
if (live && !process.env.ZHIPU_API_KEY) throw Error('请在环境变量设置 ZHIPU_API_KEY');
function load(file) {
  const source = fs.readFileSync(path.join(__dirname,'../src/lib',file+'.ts'),'utf8');
  const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  require('node:vm').runInNewContext(js,{exports,require:(name)=>load(path.basename(name))});
  return exports;
}
const {recommendPlan,foodRoles,ROLE_PORTIONS} = load('meal-plan');
const {portionFor,calculateMealBudget} = load('recommendation');
const date = '2026-11-28';
const roles = ['staple','protein','vegetable'];
const menu = foods.map((f,id)=>[id,...foodRoles(f),f.name,f.carbs,f.sodium,f.protein,f.fat,f.fiber,f.potassium,f.gi_index,f.basic_tastes.join('/')]);
const cases = ['none','diabetes','hypertension','both'].flatMap((disease,i)=>[0,1].map(tight=>({
  profile:{disease,tastes:[['鲜','酸','淡','辣'][i]],carb_limit:[200,130,200,130][i],sodium_limit:[2000,2000,1500,1500][i]},
  time:tight?'晚上':'中午',
  meals:tight?[{food_name:'清蒸鲈鱼',eaten_date:date,meal_time:'晚上',carbs_g:12,sodium_mg:125}]:[],
})));
const output=path.join(__dirname,live?'run-live.json':'run-local.json');
const report={started:new Date().toISOString(),model:live?model:null,date,menu,cases,rows:[]};
function evaluate(picks,ctx,budget) {
  if (!Array.isArray(picks) || picks.length!==3 || picks.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isInteger))) return {pass:false,error:'格式错误'};
  if(picks.some(([id])=>!foods[id])) return {pass:false,error:'菜库外编号'};
  if(picks.some(([id,w],i)=>!foodRoles(foods[id]).includes(roles[i])||!ROLE_PORTIONS[roles[i]].includes(w))) return {pass:false,error:'类别或份量不符'};
  const items=picks.map(([id,w])=>portionFor(foods[id],w));
  const sum=k=>items.reduce((s,x)=>s+x[k],0);
  const carbs=sum('carbs_g'),sodium=sum('sodium_mg');
  const taste=picks.filter(([id])=>foods[id].basic_tastes.some(t=>ctx.profile.tastes.includes(t))).length;
  const pass=carbs<=budget.carbs.available && sodium<=budget.sodium.available;
  return {pass,error:pass?'':'超出额度',carbs,sodium,taste,items:items.map(x=>x.food_name+x.weight_g+'g'),
    repeat:items.some(x=>ctx.meals.some(m=>m.food_name===x.food_name))};
}
async function ask(ctx,limits) {
  const prompt='以下是虚构课程实验。根据用餐时段、病种、口味和已吃记录选择一餐，避免重复，碳水和钠合计均不得超过剩余额度。菜单列为编号、角色、菜名、每100克的碳水g、钠mg、蛋白质g、脂肪g、纤维g、钾mg、GI等级、口味。只输出JSON对象，picks是依次对应staple、protein、vegetable的三个[整数编号,克数]，各克数必须从相应的备选中选。reason用一句话解释搭配。'+JSON.stringify({ctx,limits,menu,grams:Object.fromEntries(roles.map(r=>[r,ROLE_PORTIONS[r]]))});
  const res=await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions',{method:'POST',
    headers:{Authorization:'Bearer '+process.env.ZHIPU_API_KEY,'Content-Type':'application/json'},signal:AbortSignal.timeout(35000),
    body:JSON.stringify({model,temperature:0.3,max_tokens:300,messages:[{role:'user',content:prompt}]})});
  const data=await res.json();
  if(!res.ok) throw Error('HTTP '+res.status+' / '+data.error?.code);
  const raw=data.choices?.[0]?.message?.content ?? '';
  let result;
  try {result=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,''));} catch { /* malformed responses count as failures */ }
  return {picks:result?.picks,raw,tokens:data.usage?.total_tokens};
}
async function run(){
  let failures=0;
  for(let rep=1;rep<=2;rep++) for(const [i,ctx] of cases.entries()){
    const {profile,meals,time}=ctx;
    const {budget}=calculateMealBudget(meals,profile,date,time);
    const limits={carbs_g:budget.carbs.available,sodium_mg:budget.sodium.available};
    const base={case:i+1,rep,...limits};
    const start=performance.now();
    const {plan}=recommendPlan(foods,meals,profile,date,time);
    const localMs=performance.now()-start;
    const picks=plan?.items.map(({portion:p})=>[foods.findIndex(x=>x.name===p.food_name),p.weight_g]);
    const a=evaluate(picks,ctx,budget);
    if(!a.pass)throw Error('本地推荐没有通过独立校验，场景 '+(i+1));
    report.rows.push({...base,group:'A',ms:localMs,...a});
    if(live){
      const before=performance.now();
      let answer={};
      try {answer=await ask(ctx,limits);failures=0;} catch(e) {answer.transport=e.message;failures++;}
      const ms=performance.now()-before;
      const b=answer.transport?{pass:false,error:answer.transport}:evaluate(answer.picks,ctx,budget);
      const elapsed=performance.now()-before;
      report.rows.push({...base,group:'B',ms,...b,raw:answer.raw,tokens:answer.tokens});
      // C reuses B's output. Add measured A runtime only on fallback.
      report.rows.push({...base,group:'C',ms:elapsed+(b.pass?0:localMs),fallback:!b.pass,...(b.pass?b:a)});
      console.log('case',i+1,rep,b.error||'ok',Math.round(ms));
    }
    fs.writeFileSync(output,JSON.stringify(report,null,2));
    if(failures>=2)throw Error('连续两次 API 连接失败，保留现有记录并停止调用');
  }
  for(const group of ['A','B','C']){
    const rows=report.rows.filter(r=>r.group===group);
    if(rows.length)console.log(group,rows.filter(r=>r.pass).length,'/',rows.length);
  }
}
run().catch(err=>{console.error(err.message);process.exitCode=1});
