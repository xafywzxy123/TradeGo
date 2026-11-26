# 交易日志 PWA —— 部署步骤（约 15 分钟）

## 1. 建数据库（Supabase）
1. 注册 https://supabase.com，新建一个项目（区域选离你近的，如 Singapore / Tokyo）。
2. 左侧 **SQL Editor** → 新建查询 → 粘贴 `schema.sql` 全部内容 → Run。
   这一步会建好交易表、私有截图存储桶和权限（每个账号只能看自己的数据）。
3. **Project Settings → API**，复制 `Project URL` 和 `anon public` key。
4. 打开 `config.js`，把这两项填进去。
5. （可选）**Authentication → Providers → Email**，关闭 "Confirm email"，注册后可直接登录。

## 2. 发布成网址
把整个文件夹发布到任意静态托管，最简单的是 Cloudflare Pages 或 Netlify：
- Netlify：打开 https://app.netlify.com/drop ，把整个文件夹拖进去即可得到网址。
- Cloudflare Pages / Vercel / GitHub Pages 也可以。

## 3. 安装到各设备
- **安卓**：Chrome 打开网址 → 菜单 → 安装应用 / 添加到主屏幕
- **iPhone**：Safari 打开网址 → 分享 → 添加到主屏幕
- **Windows / Mac**：Chrome 或 Edge 打开网址 → 地址栏右侧的安装图标
- 所有设备用同一个邮箱登录，数据自动同步。

## 使用
- **新增**：填写平台、品种、方向、进场/离场点位、预设止损、盈亏金额、入场理由；
  主周期/次周期截图可点选相册，电脑上点选格子后直接 Ctrl+V 粘贴。
- **统计**：按日/周/月/年看单数、赢输、胜率、盈亏、平均盈亏比（R）和盈利因子。
- 盈亏比（R）= (离场−进场)×方向 ÷ |进场−预设止损|，所以每笔都建议填预设止损。

## 说明
- 开仓后可先只填进场点位、止损、理由、截图，平仓后再编辑补上离场点位和盈亏。
- 本版本为手动录入。MT5 CSV 导入、币安/欧易 API 同步可作为下一阶段。
