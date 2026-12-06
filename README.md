# 多无人系统智能协同自适应定位与跟踪仿真平台

<p align="center">
  <img src="public/app-mark.png" width="96" alt="平台应用图标" />
</p>

<p align="center">
  <strong>海空跨域多无人集群（10 艘 USV + 5 架 UAV）协同定位与动态跟踪桌面端三维仿真上位机</strong><br/>
  Three.js · Vite · TypeScript · Tauri 2 · 纯数值确定性 RK4 闭环仿真引擎
</p>

---

## 界面实景截图

### 1. 主界面全景态势与左右均衡飞行指挥台（1920×1080 · 60 FPS）
![主界面运行全景](docs/screenshots/main_overview.png)

### 2. 工业级三维装备与近海岛礁近景特写
| 高速水面无人艇（10 站位双断级深 V 艇体与蕾丝双尾波） | 工业四旋翼无人机（碳纤机臂、三轴吊舱与空中渐隐航迹） |
| :---: | :---: |
| ![水面无人艇特写](docs/screenshots/closeup_usv.png) | ![四旋翼无人机特写](docs/screenshots/closeup_uav.png) |

| 近海岛礁地貌（三层松柏林冠、潮间湿礁与翡翠浅滩岸沫） | 旗舰级 HiDPI 实时对比曲线（悬停探针 + 工况事件幕布） |
| :---: | :---: |
| ![近海岛礁特写](docs/screenshots/closeup_island.png) | ![双曲线特写](docs/screenshots/chart_panel_hover.png) |

### 3. 高清大屏检视台（Lightbox + 4× DPI 论文级导图）
![高清检视弹窗](docs/screenshots/chart_lightbox.png)

---

## 核心算法与定量指标

平台采用**确定性固定步长 RK4 双轨同屏影子对比引擎**（$\Delta t = 0.02\text{\,s}$），在完全一致的随机种子、高机动目标轨迹（蛇形突防 / 绕岛隐蔽 / 变速急转）、多向海浪扰动、三维岛礁视线遮挡（3D LOS Occlusion）、随机拓扑切换、通信拒止与重尾非高斯脉冲野值下同步并行运行两套算法：

* **传统基准轨（`D-EKF + APF-PID`）**：分布式一致性扩展卡尔曼滤波 + 人工势场 LOS-PID 编队跟踪控制。
* **自研先进轨（`MC-IMM-KLA + ESO-CBF-CT`）**：
  * **协同定位（`MC-IMM-KLA`）**：三模式交互多模型（CV / CT-L / CT-R）+ 自适应核宽最大相关熵准则（MCC，脉冲野值抑制率 >99%）+ 空海视距加权 Kullback-Leibler 信息一致性融合（HCMCI/KLA）。
  * **协同跟踪（`ESO-CBF-CT`）**：单艇非线性扩张状态观测器（ESO）实时前馈抑浪 + IMM 曲率与速度前瞻合围导引 + 解析控制障碍函数二次规划（CBF-QP）最小偏离切向绕岛避障。

| 考核工况 | 定位 RMSE（基准 vs. 自研） | **定位精度提升（目标 >30%）** | 跟踪 RMSE（基准 vs. 自研） | **跟踪精度提升（目标 >20%）** |
| :--- | :---: | :---: | :---: | :---: |
| **120s 完整综合工况**（遮挡+切换+拒止+脉冲） | `3.99 m` vs. `1.55 m` | **+61.03%** | `156.47 m` vs. `102.76 m` | **+34.33%** |
| **96s 极限压测工况**（强制拒止+高频切换+强脉冲） | `4.91 m` vs. `2.38 m` | **+51.47%** | `164.20 m` vs. `84.72 m` | **+48.40%** |

详细数学推导与机理分析请参阅 [算法设计说明书](docs/algorithm_design.md) 与 [开发日志](docs/多无人系统智能协同自适应定位与跟踪仿真平台开发日志.pdf)。

---

## 核心特性

* **写实晴空海洋与岛礁视景**：5 分量共享 Gerstner 海浪着色器、512×512 真实水深浅滩渐变与海岸白沫、无缝水天大气散射、5 点船长水线空间滤波与惯性阻尼稳浪姿态（纵摇 RMS 1.29°、横摇 RMS 2.32°）、蕾丝泡沫 V 形双 Kelvin 尾波与无人机渐隐航迹。
* **左右均衡、一眼即懂的深海蓝玻璃 HUD**：图标+中文直白标注，左上任务控制与算法机理遥测、右上核心达标卡片与 HiDPI 航天遥测双曲线（Fritsch-Carlson 保单调样条、双通道辉光、45° 优势夹层带、突发工况事件幕布、磁吸探针与 4× PNG 导出）、底部居中视角/图层/CSV 导出坞，1920×1080 净视口占比达 **80.1%**，稳锁 **60 FPS**。
* **电影级平滑运镜**：全景与高空视角支持柔和自动跟随与慢速航拍环绕，任意鼠标拖拽或缩放立即无缝礼让。
* **原生 Windows 桌面封装**：基于 Tauri 2 构建，无边框全屏启动、零白屏深海蓝启动过渡、自定义全尺寸 Windows 图标及一键安全退出。

---

## 下载与本地运行

### 直接运行（Windows 免安装）
前往本仓库右侧 **[Releases](https://github.com/ZHT1235456/multi-unmanned-sim-neon/releases)** 页面下载最新版本的 **`多无人系统智能协同自适应定位与跟踪仿真平台.exe`**，双击即可全屏运行（需系统已内置 WebView2 Runtime，Windows 10/11 默认自带）。

### 从源码构建
```bash
# 安装前端依赖
npm install

# 浏览器开发调试
npm run dev

# 运行确定性 RK4 双轨数值基准验收
npx esbuild scripts/verify_sim.ts --bundle --platform=node --format=esm | node --input-type=module

# 构建生产前端与 Tauri 2 Windows 原生桌面程序
npm run build
npm run tauri build
```
