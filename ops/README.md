# 运维配置快照

这里保存生产环境实际生效的关键配置文件副本，便于追溯与回滚。
**权威来源仍是服务器上的实际文件**，本目录只作留档。

| 本地路径 | 生产路径 | 说明 |
|---|---|---|
| `nginx/0xsim.shop` | `/etc/nginx/sites-available/0xsim.shop` | 主站：预渲染 + SPA 白名单 + 尾斜杠规范化 |
| `nginx/0xsim-spa-routes.conf` | `/etc/nginx/conf.d/0xsim-spa-routes.conf` | SPA 路由白名单 map |
| `tools/prerender_slugcheck.py` | `/opt/dujiao-tools/prerender_slugcheck.py` | slug 存在性检查（nginx auth_request 后端） |
| `tools/prerender_0xsim.py` | `/opt/dujiao-tools/prerender_0xsim.py`（内容一致，仓库为基线） | 按 nginx `try_files` 文件名生成预渲染 HTML；含内置校验、`--dry-run`、nginx map 同步与原子软链切换 |
| `prerender/` | 生成结果快照。nginx 查找 `index.html`、`about.html`、`products.html`、`products/<slug>.html`、`categories/<slug>.html`、`404.html` 等扁平文件 | 含 og/twitter/JSON-LD；空博客/公告页保留但不进 sitemap。`llms.txt` 生产可由后端生成 |
| `wl/products/*.jpg` | `/uploads/wl/products/` | 压缩后的商品图；需发布到该路径后前台才会替换原图 |

备份目录：`/var/backups/taij/paylang-20261224-105639/`
