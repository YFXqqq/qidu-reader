# 栖读 · 本地小说阅读器

栖读是一款面向 Android 手机的本地小说阅读器，也提供响应式网页体验版。界面采用焦糖棕与奶油白配色，书籍、进度和阅读时长保存在本机。

![栖读手机阅读界面](qa/04-reader-mobile.png)

## 功能

- 导入 TXT、EPUB 2/3、Markdown、HTML、TEXT 和 LOG 文本；支持多选导入。TXT 可识别 UTF-8、UTF-16 与常见简体中文编码。
- 自动整理章节和目录，记住每本书的阅读进度，并支持连续滚动或左右翻页。
- 搜索整本书的词语或句子，查看匹配章节和上下文，并跳转到原文位置。
- 调整字号、行距、背景与翻页方式；阅读时可隐藏菜单。
- 按书记录阅读时长和每日统计。阅读页处于前台时计时，切到后台或离开阅读页时暂停。
- Android 版提供系统语音朗读，可使用设备安装的中文离线音色；支持后台播放、锁屏控制和听书进度记忆。可用音色取决于手机的语音引擎和已安装语音包。
- 无需账号或云服务即可阅读和使用离线朗读。书籍和阅读记录默认保存在当前浏览器或 Android 应用的本地空间；目前没有云同步或整库备份功能。

项目以本地阅读和系统离线朗读为目标，不提供在线朗读服务的配置教程。当前代码中仍保留可选在线音色入口；如果手动启用，该服务会收到正在朗读的文字。默认使用系统离线音色时，正文不会发送到语音服务。

## 网页体验

在 Windows 上双击 `启动栖读.cmd`，浏览器会打开本机网页体验版。也可以从命令行启动开发服务器：

```powershell
npm ci
npm run dev
```

然后访问 `http://localhost:5174`。首次打开会显示原创示例书，也可以导入自己的文件。要预览生产构建，可运行 `npm run build`，再运行 `npm run preview` 并访问 `http://localhost:4174`。

## 构建 Android 版

当前安卓构建脚本面向 Windows。需要 Node.js 24、JDK 21，以及安装 Android 36 平台和构建工具的 Android SDK。脚本默认查找 `D:\Android\jdk21` 与 `D:\Android\Sdk`；若安装在其他位置，可设置 `QIDU_JAVA_HOME` 和 `ANDROID_HOME`。

```powershell
npm ci
npm run android:build
```

构建成功后，APK 会生成在 `release/` 目录。APK、签名文件和签名密钥不会提交到公开仓库；请在自己的电脑上构建安装包。首次构建会创建本地签名，之后要覆盖安装同一台设备上的版本，请妥善保留 `android/keystore/` 和 `android/signing.properties`。不要公开或丢失这些文件，否则无法用该签名升级已安装的版本。

最低支持 Android 8.0（API 26），需要 Chromium 108 或更新版本的 Android System WebView。应用通过系统文件选择器导入书籍，不申请全盘文件管理权限。网页体验版和 Android 安装版使用各自独立的数据。

## 开发与测试

```powershell
npm ci
npm run dev
npm run build
npm test
```

Playwright 验收测试使用 Microsoft Edge。安卓构建还会执行原生朗读单元测试、Lint 和安装包校验。测试不会替代真实设备测试；当前 Android 后台朗读、通知控制、耳机打断和系统文件选择仍需在目标手机上验收。

## 阅读格式与已知限制

- 主要支持可重排文字，不支持 DRM 加密书籍、ZIP64、固定版式漫画、PDF、Word 或 RTF。
- EPUB 解压内容总量上限为 90 MB，单个内部文件上限为 12 MB；单本导入文件上限为 64 MB。
- EPUB 可显示常见内嵌 PNG、JPEG、GIF 和 WebP 图片；远程图片默认不加载，复杂 EPUB CSS 与 SVG 图片不保留。
- 浏览器数据属于当前浏览器和访问地址，Android 数据属于当前设备上的栖读应用。清理网站数据、卸载应用或清除应用数据可能删除对应书房内容，请另行保留原书文件。

## 技术栈

React、TypeScript、Vite、Capacitor、IndexedDB、JSZip、Marked 和 DOMPurify。Android 原生工程位于 `android/`。

## 许可证

本项目采用 MIT License，详情见 [LICENSE](LICENSE)。