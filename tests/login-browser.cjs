// Checks client hydration and auth error handling; never sends credentials to a real service.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER||'chrome',headless:true});
  try {
    for(const host of (process.env.TEST_HOST?[process.env.TEST_HOST]:['localhost','127.0.0.1'])) {
      const context=await browser.newContext({serviceWorkers:'block'});let calls=0;
      await context.route('**/*',async route=>{
        const url=new URL(route.request().url());
        if(url.host===host+':'+(process.env.PORT||'3000'))return route.continue();
        if(url.pathname==='/auth/v1/token'||url.pathname==='/auth/v1/signup'){
          if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'*'}});
          calls++;return route.fulfill({status:400,json:{message:'测试认证响应：请求已送达',error_code:'fixture_error'},headers:{'access-control-allow-origin':'*'}});
        }
        return route.abort();
      });
      const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto('http://'+host+':'+(process.env.PORT||'3000')+'/login');
      await page.getByRole('button',{name:'没有账号？去注册',exact:true}).click();
      await page.getByRole('heading',{name:'注册膳待账号'}).waitFor({timeout:12000});
      await page.getByLabel('邮箱').fill('fixture@example.test');
      await page.getByLabel('密码').fill('fixture-password');
      await page.getByRole('button',{name:'注册',exact:true}).click();
      await page.getByText('测试认证响应：请求已送达',{exact:true}).waitFor();
      await page.getByRole('button',{name:'已有账号？去登录'}).click();
      await page.getByRole('button',{name:'登录',exact:true}).click();
      await page.waitForFunction(()=>document.body.innerText.includes('测试认证响应：请求已送达')&&!document.body.innerText.includes('处理中'));
      assert.equal(calls,2);assert.deepEqual(errors,[]);
      console.log(host+': registration toggle, registration request, login request and error feedback passed');
      await context.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
