// 仅在整页导航断网时提示。登录、日记、接口及静态资源全部使用浏览器默认缓存策略。
self.addEventListener("fetch", event => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET" ||
      new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>膳待 · 暂时离线</title><body style="font:18px system-ui;color:#205943;background:#f9f7ef;padding:12vh 8vw"><h1>暂时离线</h1><p>膳待需要联网才能读取和保存饮食记录。</p><a href="" style="color:inherit">重新连接</a></body></html>',
    {status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}}
  )));
});
