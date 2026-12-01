# 接页产品介绍页

无构建依赖的静态页面，包含产品介绍、可展开的交互示意、40 秒宣传视频及 GitHub 链接。页面使用相对资源路径，可用于 GitHub Pages 项目站点。

## 本地预览

在仓库根目录执行 `python3 -m http.server 18767`，访问 http://localhost:18767/website/ 。

## 发布到 GitHub Pages

1. 将 `website/` 与 `.github/workflows/pages.yml` 提交并推送到 GitHub 仓库。
2. 打开仓库 **Settings → Pages → Build and deployment**，将 **Source** 设为 **GitHub Actions**。
3. 在 **Actions → Deploy product page → Run workflow** 手动运行；之后 main 或 master 分支内网站文件变化会自动部署。

默认地址为 https://xlthlx-7.github.io/carddesk-obsidian/ ，实际地址以部署任务返回值为准。此工作流只发布 `website/`，不包含数据库、配置或其他目录。

## 修改内容

- 文案与 GitHub 链接：`index.html`
- 视觉样式与响应式布局：`style.css`
- 首屏卡片示意：`script.js`
- 宣传视频：替换 `assets/carddesk-intro.mp4`
- 视频封面：替换 `assets/video-poster.jpg`

宣传视频取自 `video/first-cut/` 初版。页面提供播放器、下载和文字介绍，不自动播放。
