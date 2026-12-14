# 轻渡 · Qingdu

**在手机和电脑之间传文件、截图和文字。** 两端打开同一个网页，扫码或输入取件码即可。无需注册，也不需要连同一个 Wi-Fi。

[打开轻渡](https://qingdu.sharpsalmon8.chatgpt.site/) · [手机界面](docs/mobile.png) · [传输流程与权限](docs/protocol.md) · [运行与部署](docs/deployment.md)

[![轻渡的桌面界面，左侧发送文件和文字，右侧输入取件码](docs/desktop.png)](https://qingdu.sharpsalmon8.chatgpt.site/)

## 马上试一次

<table>
<tr>
<td width="180" align="center">
<a href="https://qingdu.sharpsalmon8.chatgpt.site/"><img src="docs/open-qingdu.png" width="160" alt="扫码打开轻渡首页"></a><br>
<sub>扫码打开首页</sub>
</td>
<td>

1. 在电脑上打开[轻渡](https://qingdu.sharpsalmon8.chatgpt.site/)，拖入照片、粘贴截图，或切换到「文字」。
2. 点「生成取件码」。收到成功提示后，可以关闭发送页。保留页面才能查看状态或提前撤回。
3. 用手机扫描**发送完成后页面上出现的取件二维码**，点「接收内容」，再保存文件或复制文字。反向传输时，在电脑上输入手机生成的 12 位码即可。

</td>
</tr>
</table>

一次成功领取后，原取件码就会失效。**先把内容保存好，再关闭接收页。** 打开分享链接只会填入取件码，需要主动确认才会开始接收。

## 使用场景

| 你想做的事 | 怎么操作 |
| --- | --- |
| 把手机照片传到电脑 | 手机上选照片，电脑端输入取件码，下载 ZIP 或逐张保存 |
| 把电脑截图发到手机 | 截图后在文件模式按 Ctrl+V，生成取件码，用手机扫码 |
| 跨设备复制文字或链接 | 选择「文字」，粘贴内容，接收后点「复制文字」 |
| 带一句说明发送多个附件 | 添加文件后点「添加留言」，接收端会同时显示留言与文件 |
| 发错了或不想继续分享 | 在原页面点「撤回」。已收到的数据无法收回 |

每次最多 **10 个文件，合计 50 MB**（52,428,800 字节），可附带最多 20,000 个 UTF-16 代码单元的文字。有效期从上传完成算起，可选 10 分钟、30 分钟或 1 小时。传输需要联网。手机上如果内置浏览器限制下载，请在领取前用系统浏览器打开链接。

## 数据与隐私

- 浏览器先加密文件、文件名和文字，再将密文上传至中转服务。应用服务器可以看到传输大小、时间、状态等元数据。
- 任何拿到取件码、取件二维码或完整链接的人都可能领取。请只发给接收者。勿用本服务传递密码、证件或其他高度敏感资料。
- 领取确认或撤回后，服务会停止后续访问并请求删除密文。未领取的内容到期即不可读，存储清理在后续访问或发件时分批进行。没有访问时，过期密文可能继续留存。
- 发件记录和撤回凭据只保留在本页内存。接收端不会自动打开文件。请自行判断来源是否可信。
- 公开实例属于体验服务。有容量和频率限制，不承诺长期可用或永久保存。完整的权限边界和故障情况见[协议说明](docs/protocol.md)。

## 在本机运行

使用 Node.js 22.14 及以上版本和 npm。仓库包含依赖锁定文件，本地版使用内存中的 SQLite 和对象存储模拟器。

```sh
git clone https://github.com/ITQAQTI/qingdu.git
cd qingdu
npm ci --ignore-scripts
npm start
```

在两个独立浏览器窗口中打开 [http://127.0.0.1:4477/](http://127.0.0.1:4477/) 测试。此地址只供本机开发，关掉进程后数据清空。跨设备请使用[公开网站](https://qingdu.sharpsalmon8.chatgpt.site/)或[部署自己的 HTTPS 实例](docs/deployment.md)。

```sh
npm run check
npm test
npm run build
```

`npm run build` 将网页、SVG 和 API 打入单个 Worker ES 模块 `dist/server/index.js`。生产环境需要 `DB` 和 `BUCKET` 绑定及 [SQL 迁移](drizzle/0000_parcels.sql)。仅将静态网页复制到 GitHub Pages 无法提供传输接口。

## 源码导航

| 位置 | 职责 |
| --- | --- |
| [client/compose.js](client/compose.js) 和 [client/receipt.js](client/receipt.js) | 选择文件、粘贴、发件记录、二维码与撤回 |
| [client/receive.js](client/receive.js) | 解析取件链接、接收确认、复制和 ZIP 下载 |
| [client/crypto.js](client/crypto.js) 和 [client/package.js](client/package.js) | 生成取件码、派生密钥、分片加密、校验与文件名处理 |
| [client/transport.js](client/transport.js) | 上传、领取、超时、重试、接收确认 |
| [server/worker.js](server/worker.js) 和 [server/http.js](server/http.js) | 同源接口、请求限制、凭据摘要和响应头 |
| [server/parcels.js](server/parcels.js) | 写入进度、领取锁、撤回、过期和密文清理 |
| [shared/limits.js](shared/limits.js) | 前后端共用的格式和大小限制 |
| [test](test) | 使用合成数据的自动化测试 |

浏览器打包依赖 qrcode、dijkstrajs 和 fflate。见[第三方许可](public/third-party.txt)。

## English

[Open Qingdu](https://qingdu.sharpsalmon8.chatgpt.site/) to move files or text between devices without an account. Choose files or paste text, generate a code, and scan the resulting QR on the receiving device. You can also enter the code manually. Save your files before closing the receiving page. A successful acknowledgment invalidates the code. Anyone with the code or link can claim the transfer.

The browser encrypts the bundle before upload. A Worker mediates temporary storage and pickup through a D1 database and an R2 bucket. The service can observe size and timing. Expired ciphertext is removed opportunistically. For development, run `npm ci --ignore-scripts` and `npm start` with Node.js 22.14 or later.
