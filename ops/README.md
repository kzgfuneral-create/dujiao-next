# 运维配置快照

这里保存生产环境实际生效的关键配置文件副本，便于追溯与回滚。
**权威来源仍是服务器上的实际文件**，本目录只作留档。

| 本地路径 | 生产路径 | 说明 |
|---|---|---|
| `nginx/0xsim.shop` | `/etc/nginx/sites-available/0xsim.shop` | 主站：预渲染 + SPA 白名单 + 尾斜杠规范化 |
| `nginx/0xsim-spa-routes.conf` | `/etc/nginx/conf.d/0xsim-spa-routes.conf` | SPA 路由白名单 map |
| `tools/prerender_slugcheck.py` | `/opt/dujiao-tools/prerender_slugcheck.py` | slug 存在性检查（nginx auth_request 后端） |

备份目录：`/var/backups/taij/paylang-20261224-105639/`
