# 运维配置快照

这里保存生产环境实际生效的关键配置文件副本，便于追溯与回滚。
**权威来源仍是服务器上的实际文件**，本目录只作留档。

| 本地路径 | 生产路径 | 说明 |
|---|---|---|
| `nginx/0xsim.shop` | `/etc/nginx/sites-available/0xsim.shop` | 主站：预渲染 + SPA 白名单 + 尾斜杠规范化 |
| `nginx/0xsim-spa-routes.conf` | `/etc/nginx/conf.d/0xsim-spa-routes.conf` | SPA 路由白名单 map |
| `tools/prerender_slugcheck.py` | `/opt/dujiao-tools/prerender_slugcheck.py` | slug 存在性检查（nginx auth_request 后端） |
| `tools/prerender_0xsim.py` | 仓库内生成器；生产当前仍跑服务器上的 `/opt/dujiao-tools/prerender_0xsim.py` | 从公开接口生成预渲染 HTML |
| `prerender/` | 生成结果快照，对应 `/var/www/0xsim-prerender` | 首页 h1、us-eu 标题、关于页与 llms 文案 |
| `wl/products/*.jpg` | `/uploads/wl/products/` | 压缩后的商品图；需发布到该路径后前台才会替换原图 |

备份目录：`/var/backups/taij/paylang-20261224-105639/`
