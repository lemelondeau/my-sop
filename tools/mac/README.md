# MyLife 的 Mac 备份

先在原手机入口的设置里导出完整 JSON，留好原文件。原 iOS 应用、局域网页、Safari 和主屏幕应用可能各自保存数据。

1. 在 Mac 上双击仓库根目录的「启用Mac备份.command」。它会在当前用户登录时运行本地服务，并尝试将这次网页更新推到原仓库。出现防火墙提示时仅在可信网络允许。Mac 和手机需要同一局域网。
2. 从弹出的 Finder 中只隔空投送 MyLife-Mac.cer 到自己的 iPhone。不要发送 server.key 或 config.json。在手机「设置 → 已下载描述文件」安装，核对名称与终端一致。在「设置 → 通用 → 关于本机 → 证书信任设置」只信任这张新证书。它是本地根证书，签发私钥生成后没有落盘。服务证书有效期 365 天，过期或 Mac 改名后重新运行脚本、删除旧描述文件并重新配对。
3. 用 Safari 打开 https://lemelondeau.github.io/my-sop/web/ ，添加到主屏幕。已安装的直接打开，若仍是旧版，关闭所有旧标签和主屏幕应用后重新打开，切勿清除网站数据。进入设置确认显示「离线缓存已就绪」，开启飞行模式重开一次验证，再联网。
4. 在最终使用的主屏幕应用内导入原 JSON，先看导入预览，确认合并后在回顾里核对。旧 MySOP 若只在原 Safari 中能读到，先在那里使用「导入此浏览器的旧版 MySOP 记录」再完整导出。旧版例行事项保留在备份 legacy 中。原数据由自己保留。
5. 只在这一个入口的设置里打开 Mac 自动备份，粘贴终端配对码，允许本地网络访问。保持页面打开，核对成功时间。无记录时可点立即备份。配对码保存在当前浏览器，不随备份导出。不要分享配对码或将其粘贴到其他网站。

备份位于 ~/Library/Application Support/MyLife-Mac/Backups/，包含明文的 latest.json、previous.json 和每日最后一份。单份最大 16 MiB。服务只接收写入，不能远程下载。恢复时将所需 JSON 隔空投送回手机再导入。配对后，应用打开、回到前台、记录变更后和前台每五分钟会检查是否有更新。Mac 休眠或网页关闭时不保证运行。若备份失败，请先手动导出。

停止时先在手机设置取消配对，在 Mac 终端执行以下命令，随后在手机「通用 → VPN 与设备管理」移除对应证书描述文件。备份文件仍然保留。

```sh
launchctl bootout "gui/$(id -u)/local.mylife.backup"
mv ~/Library/LaunchAgents/local.mylife.backup.plist ~/Library/Application\ Support/MyLife-Mac/disabled.plist
```
