# 运行与部署

## 本地开发

开发需要 Node.js 22.14 或更高版本以及 npm。进入仓库根目录运行以下命令。

```sh
npm ci --ignore-scripts
npm run check
npm test
npm start
```

`npm start` 先执行[构建](../scripts/build.mjs)，再通过[本地入口](../scripts/local.mjs)监听 [127.0.0.1:4477](http://127.0.0.1:4477/)。修改前端或服务端后重新启动即可。可用环境变量 `PORT` 更换端口。两个窗口要使用相同的地址，例如都用 `127.0.0.1`。手机访问自己设备上的回环地址无法连接到电脑。

[本地模拟器](../scripts/memory.mjs)使用内存 SQLite 执行相同的 SQL 迁移，并用内存 Map 模拟对象存储。它不需要云端账户。退出进程后，本地发件数据丢失。局域网明文 HTTP 地址还可能无法使用浏览器的 Web Crypto 接口。

## 部署自己的实例

公开体验站点由 Sites 托管。仓库提供可移植的 Worker 源码和数据库迁移，不包含该站点的项目标识、部署凭据或数据。

1. 执行 `npm run build`。输出文件 `dist/server/index.js` 是包含 HTML、CSS、JavaScript、SVG 和接口的 ES 模块，默认导出 `fetch(request, env, ctx)`。
2. 在自己的托管环境中准备独立的 [D1 数据库](https://developers.cloudflare.com/d1/worker-api/d1-database/)和[私有 R2 桶](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)。Worker 需要通过 `env.DB` 和 `env.BUCKET` 访问它们。不要给文件桶开启公开访问。
3. 在空数据库上应用 [drizzle/0000_parcels.sql](../drizzle/0000_parcels.sql) 一次。通过托管平台的迁移机制更新表结构。不要在请求中执行建表语句。
4. 将 Worker 与两个绑定一起部署到独立 HTTPS 域名的根路径。HTML、资源和 API 使用同一个来源。若使用反向代理，请保留原始 HTTPS 主机信息、Origin 以及 `X-QD-` 开头的请求头，关闭缓存，不记录请求体和凭据。单个上传请求最多为 1 MiB 加 28 字节。
5. 使用两台设备或两个独立浏览器按下文完成验收，再分发链接。生成的取件链接会自动使用当前域名。不同实例的取件码和临时数据互不相通。

下例展示使用自有 Cloudflare Workers 环境时的 [Wrangler 配置](https://developers.cloudflare.com/workers/wrangler/configuration/)。将占位值替换成自己的资源名称和标识。请先检查服务商的资源配额和费用，尤其是匿名访问产生的存储、流量和请求次数。配置示例本身不会创建或部署资源。

```json
{
  "name": "qingdu",
  "main": "dist/server/index.js",
  "compatibility_date": "2026-12-01",
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "qingdu",
      "database_id": "<your-database-id>"
    }
  ],
  "r2_buckets": [
    {
      "binding": "BUCKET",
      "bucket_name": "<your-private-bucket>"
    }
  ]
}
```

## 验收步骤

使用临时生成的测试文件。不要使用真实个人信息、访问令牌或密钥。

- 用两个独立的浏览器环境打开同一实例，确认不需要登录。直接刷新首页应返回 `200`，API 和页面的响应应标有 `no-store`。
- 发送两个同名文件、一个空文件和中文留言。扫码或者在另一窗口打开取件链接，确认地址栏去掉片段，点击「接收内容」之前仍能使用原码。
- 分别单独下载和批量下载。解压 ZIP 后比较文件哈希、顺序和重名后缀。接收确认后，在第三窗口用原码重新领取应失败。
- 反向发送多行文字。使用带空格、小写或横线的取件码。检查接收内容保留换行并能复制。
- 再发送一份，从本页发件记录撤回。验证别的浏览器无法领取。等另一份内容自然过期，再验证同样的结果。
- 试传大于 1 MiB 的随机二进制文件以覆盖分片。只有在具备相应资源预算时才测试 50 MiB 上限。

## 容量与维护

[后端状态机](../server/parcels.js)按尚未清理的传输预留容量，至多 256 条记录、总计 768 MiB 打包数据。该阈值不包括加密开销、历史数据库元数据、日志、请求次数及带宽，因此不能代替费用控制。[请求频率控制](../server/http.js)使用单个运行实例的内存计数器，不同实例间不共享。开放到更大范围前请根据流量增加平台级速率限制、用量预警和滥用处理流程。

读写错误时先检查 HTTPS、绑定名、迁移是否生效、API 是否被代理缓存和平台配额。使用阶段名、响应状态与时间定位问题即可，避免收集原始凭据。过期清理依赖后续请求。若运营策略要求在固定期限内物理清理密文，需要另外部署定时清理及存储生命周期策略。
