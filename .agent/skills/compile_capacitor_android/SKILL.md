---
name: Compile Capacitor Android App
description: Instructions and troubleshooting for compiling Capacitor Android projects on Windows
---

# 编译 Capacitor Android 项目

遇到 Capacitor 项目在 Windows 上的安卓打包相关的编译失败时，请参考以下经验和排错指南。

## 1. 检查 `local.properties`

如果没有 `local.properties` 文件，或者指向了错误的 SDK 路径，Gradle 将会报 `SDK location not found` 的错误。
遇到此情况，需要在 `android/local.properties` 文件中指明安卓 SDK 路径：
```properties
sdk.dir=C\:\\Users\\Administrator\\AppData\\Local\\Android\\Sdk
```
> **注意**：Windows 路径中的反斜杠需要被转义（`\\`）或者使用正斜杠（`/`）。

## 2. Java 版本 / JDK 配置 (源发行版：21)

如果出现 `错误: 无效的源发行版：21` 或 `Invalid source release: 21`，说明命令行默认的 `JAVA_HOME` 并非 JDK 21。
较高版本的 Capacitor（与最新的 Android 插件）通常要求 **Java 21**及以上。
你可以临时将 `JAVA_HOME` 指向 Android Studio 自带的 JDK 21 环境，例如：
```powershell
$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"
```

## 3. 解决 AccessDeniedException (文件被深度锁定导致挂起或报错)

如果终端抛出类似如下的 `AccessDeniedException` 报错，或者打包过程一直挂起卡住超过 5 分钟，通常是由于文件系统被死锁占用：
```text
Execution failed for task ':app:mergeDebugAssets'.
> Cannot access output property 'outputDir' of task ':app:mergeDebugAssets'
> java.nio.file.AccessDeniedException: ...\mergeDebugAssets\public\assets
```
**解决方案**：
普通的 `.\gradlew clean` 往往不能删除被底层锁住的文件包。必须关闭 Gradle 守护进程，并用系统原生命令进行暴力物理删除：
```powershell
cd android
.\gradlew --stop
Remove-Item -Recurse -Force .\app\build -ErrorAction SilentlyContinue
.\gradlew clean assembleDebug
```

## 4. 标准打包完整流程（分步执行，推荐）

> **⚠️ 重要经验**：不要将所有命令用 `;` 串联成一条超长命令执行！实践中发现 `npm run build`（Vite）在 Windows PowerShell 的长链命令中容易卡住/挂起（疑似输出缓冲区满或子进程信号问题）。**必须分 3 步独立执行**。

### 第 1 步：编译前端产物
```powershell
npx vite build --mode production 2>&1
```
等待看到 `✓ built in X.XXs` 后再执行下一步。

### 第 2 步：同步到 Android 项目
```powershell
npx cap sync android 2>&1
```
等待看到 `Sync finished` 后再执行下一步。

### 第 3 步：Gradle 编译 APK（带强制清理）
```powershell
$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr" ; cd android ; .\gradlew --stop ; Remove-Item -Recurse -Force .\app\build -ErrorAction SilentlyContinue ; .\gradlew clean assembleDebug 2>&1
```
> 注意：第 3 步内部的多条 Gradle 命令可以用 `;` 串联，因为它们都是 Gradle/JVM 命令，不会出现 npm 那样的卡死问题。

### 编译产物位置
APK 生成路径：`android/app/build/outputs/apk/debug/app-debug.apk`

### 为什么一键链式命令会失败？
| 方式 | 结果 | 原因 |
|------|------|------|
| 全部用 `;` 串联 | ❌ 经常卡在 `npm run build` | npm/Vite 在 PowerShell 长链命令中的子进程输出缓冲可能满，导致进程阻塞 |
| 分 3 步独立运行 | ✅ 稳定成功 | 每步独立运行、独立结束，不存在进程串联阻塞问题 |
