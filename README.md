# 膳待 · 手机与网页共用版

本版基于成员合并后的 `shandai_v3`，沿用原版配色、登录页和底栏。手机和电脑打开同一站点，使用同一套 Next.js 页面和 Supabase 账号。

## 本机运行

使用 Node.js 24 和 npm。先在项目根目录创建不提交的 `.env.local`，使用团队的 NEXT_PUBLIC_SUPABASE_URL 和 NEXT_PUBLIC_SUPABASE_ANON_KEY。需要模型功能时另设服务端 ZHIPU_API_KEY。请勿在客户端配置服务端密钥。

```sh
npm ci
npm test
npm run lint
npm run build
npm start
```

本机默认地址为 http://localhost:3000。日常开发用 `npm run dev`。在安装了 Playwright 和 Chrome 的测试环境，可运行 `node tests/mobile.cjs` 检查手机布局、换菜、推荐解释、语音和趋势，端口从 PORT 读取。测试使用模拟的登录、菜单和饮食数据，不向生产数据库写入。登录与注册错误提示测试使用 `node tests/login-browser.cjs`。旧版 browser-recommendation.cjs 的界面选择器只对应原版页面。

## USDA 菜库扩充

`data/foods_usda_reviewed.json` 保存已审核的 USDA FoodData Central SR Legacy 记录；生成器校验来源 ID、名称、别名、分类、营养值和 GI 来源，并输出可审阅的 UTF-8 SQL。重新生成：

```sh
node scripts/build-foods-import.mjs data/foods_usda_reviewed.json sql/foods_catalog_usda_expansion.generated.sql
```

推荐使用合并后的完整迁移文件 `sql/foods_catalog_complete.sql`。它已经按正确优先级合并：基础表 -> 食物字段迁移 -> USDA 基础记录 -> 第一批菜谱 -> 第二批菜谱。后面的菜谱 upsert 会覆盖同名 USDA 基础记录，保证推荐结果使用菜品配方而不是单一食材值。重新生成合并文件：

```sh
node scripts/build-complete-food-catalog.mjs
```





## 演示顺序

1. 从登录页展开“添加到手机桌面”。安卓用 Chrome，苹果用 Safari。需通过 HTTPS 站点安装。首次打开和读写个人记录需要联网，断网提示可重试。
2. 从“今天”查看碳水和钠。点摄入卡切换指标，在 7 天和近 30 天间切换。明细可进入当天日记。含估算值或缺失数据时不显示精确余量。
3. 在首页点击“这餐吃什么”。按餐时搭配，展开评分依据，试换一道和多选全换。只有确认已吃后才写入日记。点击临时换菜不改变长期喜好。
4. 进入“记一餐”，选择日期、时段和文字或语音，说“米饭两百克”。核对名称和克数。补记后可直接查看那天的日记。到“此刻可吃”说“家里有鸡蛋、番茄和黄瓜”。食材库存、显示偏好及部分操作历史保存在当前浏览器。
5. 打开“我的”调整字号与对比度，或进入“测试语音识别”完成六句实测。识别不可用时可改用键盘听写或文字。
6. 参阅[推荐实验与语音记录](experiment/README.md)和[部署说明](DEPLOY.md)。
