# 网页和手机共用一次发布

本分支只提交到私有仓库。原站 shandai-app 和扩展站 shandai-fjhhheep 都有历史版本。请以团队 Netlify 控制台的站点关联、生产分支和部署记录为准，不要直接覆盖任一站点。

## 预览与正式更新

1. 在团队选定的 Netlify 站点关联 Yu417725/shandai，保留生产分支 main，允许 codex/mobile-experience 的分支预览。若已有仓库关联，只需要核对分支部署设置。根目录使用仓库根，构建配置见 netlify.toml，Node 24，npm run build，输出 .next。此项目包含服务端接口，不能只上传静态文件。
2. 给相应的预览环境配置 NEXT_PUBLIC_SUPABASE_URL、NEXT_PUBLIC_SUPABASE_ANON_KEY。需要模型估算时配置服务端 ZHIPU_API_KEY。地图与授权菜单由 AMAP_WEB_SERVICE_KEY 和 TAKEOUT_PROVIDER_URL 等服务端配置决定。没有供应商时不能把餐厅位置当作真实在售菜单。
3. 使用独立测试库或经团队确认兼容的库。核对 profiles、meals、foods 以及外卖反馈相关表，尤其是 meals 的 meal_time、nutrition_source 和 nutrition_note 字段。sql 目录供数据库负责人审阅，已有库不要重复初始化。应用不自动迁移数据库。
4. 在 Supabase 的登录回调白名单加入获准的预览地址及 /login。预览与生产环境分开配置。检查登录、推荐、单菜换菜、记餐、趋势、麦克风权限和主屏幕启动。确认真机页面使用 HTTPS。
5. 团队验收后合入生产分支。启用持续部署时，每次更新会生成新版本。已安装的用户重新打开或刷新即可。应用不在 Service Worker 中缓存日记或接口。账号数据由 Supabase 同步，浏览器本地设置和库存不会跨设备同步。
6. 若需回退，可在 Netlify 恢复上一个通过验收的部署，并在仓库回退对应变更。部署回退不撤销数据库改动。

## 交接边界

- 第一组维护画像字段和评分。推荐说明读取实际的 healthDetails、tasteMatches、repetitionPenalty 和 budget，不另算一套权重。
- 第二组维护外卖、周计划、食材与识别接口。周计划换菜会刷新营养合计与采购清单。合并前检查同名接口和页面，保留估算来源标记。
- 第三组维护 PWA、页面、交互、语音、解释和实验。实验脚本独立运行，线上站点不自动发起批量模型请求。
