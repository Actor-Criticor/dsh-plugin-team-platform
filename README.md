# dsh-plugin-team-platform

面向 3–5 人竞赛团队的 AI 协作平台 **DSH 插件**：左侧「团队」面板驱动本机 teamd，按工作区注入身份卡与 `team_*` 原生工具，提供文件协作（主干快照 + 冲突可见）与可选算力租约。

本仓库是**自包含插件包**：已内置 teamd 运行时（`runtime/`），安装后无需 clone 主仓库、无需构建。

## 安装

要求：DSH ≥ 0.2.0-rc.2（web profile）+ Node ≥ 24。

**方式一：DSH 应用内「添加插件」**（推荐）

在输入框粘贴本仓库地址：

```
https://github.com/Actor-Criticor/dsh-plugin-team-platform
```

点「安装」→ 重启 DSH → 左侧出现「团队」图标。

**方式二：命令行**

```bash
dsh plugin --profile web add github:Actor-Criticor/dsh-plugin-team-platform
# 或本地目录
dsh plugin --profile web add file:/path/to/dsh-plugin-team-platform
```

**方式三：tgz 直链（不用 git，本机仍需 pnpm）**

在 DSH 插件页填：

```
https://cdn.jsdelivr.net/gh/Actor-Criticor/dsh-plugin-team-platform@79d66842951afd1e7183ec6b93cca5e627a40937/dsh-plugin-team-platform-0.4.4.tgz
```

**方式四：npm**（发布后）

```bash
dsh plugin --profile web add dsh-plugin-team-platform
```

## 使用

1. 重启 DSH，打开左侧「团队」面板。
2. 选择/打开一个工作区，打开二级开关；首次会让你发起组队或粘贴邀请包。
3. 所有人各自安装本插件；发起人在欢迎页「发起组队」一次填好项目名 + Gitee 私有仓库地址 + 私人令牌 → 直接得到最终邀请包；队友粘贴邀请包即可加入（不用注册 Gitee、不用再配置）。
4. **团队仓库在建队时固定**：地址、分支、令牌都不能更换/停用；工作台顶栏「团队仓库」只读，顶栏「邀请」任何成员都能复制邀请包。详见主仓库 `docs/团队仓库.md`。
5. 旧项目（0.4.0 之前创建）在「团队仓库」里一次性绑定并重新发邀请包；新队伍没有这个入口。
6. 容量：Gitee 免费私有仓库单仓 500MB，按"项目总量 ≤300MB"验收；接近上限前先不要直接换仓库（换仓库 = 重新发起队伍）。

## 升级

DSH 暂不支持插件自动更新：先卸载旧版，再安装新版，然后重启 DSH。

**所有成员必须同一版本**。当前为 **v0.4.5**（2026-12-20）：修复**在线状态误判**（成员机器时钟差 1–2 分钟导致“心跳一直走、对方却显示离线”；改用 Gitee 服务端提交时间算心跳年龄，双方都要升级）。0.4.4 修复算力征集队友的 AI 收不到（`team_inbox.compute`、身份卡、`team_compute_decide`、活跃会话 inject；不自动唤醒模型）。0.4.3 修复恢复旧会话/压缩后 AI 拿不到身份卡与 `team_*` 工具。0.4.2 修复事件因果回放、SSE 即时推送、主干头取错、审批后工作副本假删除、更新仓库不更新已有文件、红点漏亮，并把事件轮询从 15s 提到 8s。0.4.1 修复了 0 字节文件导致 outbox 卡住；旧版请一起升级。Tarball：`dsh-plugin-team-platform-0.4.5.tgz`。

## License

MIT
