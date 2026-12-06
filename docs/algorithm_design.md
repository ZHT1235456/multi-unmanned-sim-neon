# 多无人系统智能协同自适应定位与跟踪算法设计说明书

> **文档说明**：本说明书完整阐述海空跨域多无人系统（10 艘水面无人艇 USV + 5 架空中四旋翼无人机 UAV）在近海多岛礁复杂水域中对高速机动水面目标艇（Target）执行协同定位与动态跟踪的双轨算法体系，包括动力学建模、环境约束、文献调研脉络、公平基准算法（`D-EKF + APF-PID`）、自主原创先进算法（`MC-IMM-KLA + ESO-CBF-CT`）的数学推导、机理优势分析及前后端状态映射关系。

---

## 1. 任务场景与核心控制/估计痛点

### 1.1 跨域编队与拓扑结构
仿真环境构建于一片 $1200\,\text{m} \times 1200\,\text{m}$ 的近海多岛礁复杂水域（外延无缝远海），内置 6 座主岛屿与 2 座外礁的连续三维高度场 $h_{\mathrm{terrain}}(x, z)$。跨域集群由 $N = 15$ 个异构智能体组成：
- **水面无人艇集群（USV, $i \in \{1,\dots,10\}$）**：划分为 3 个战术小组——A 组（USV-01~03，3 艘）、B 组（USV-04~06，3 艘）、C 组（USV-07~10，4 艘），承担近海合围、水面态势感知与机动跟踪任务。
- **空中四旋翼集群（UAV, $i \in \{11,\dots,15\}$）**：巡航高度 $y_i \in [58, 86]\,\text{m}$，凭借高空视距优势跨越岛礁山脊，承担超视距目标探测与跨域信息中继枢纽任务。
- **高速机动水面目标艇（Target）**：在岛礁水道间循环执行三种典型对抗机动模式——（1）**高速蛇形突防**（高频正弦 S 型规避）；（2）**绕岛隐蔽机动**（紧贴岛礁峭壁高速穿行，制造连续水面视线遮挡）；（3）**变速急转突围**（突发加速与大角速率协调转弯）。

### 1.2 五大核心挑战工况
1. **岛礁三维视线遮挡（3D LOS Occlusion）**：基于真实三维岛屿高度场的射线步进检测，目标艇进入岛屿阴影区时，受遮挡水面 USV 的雷达/光电观测完全中断。
2. **通信拒止与随机拓扑切换（Switching Topology & Denial）**：空海通信链路同时受距离衰减、岛礁山体阻挡、周期性马尔可夫随机切换及突发区域通信拒止事件约束，通信图 $\mathcal{G}(t) = (\mathcal{V}, \mathcal{E}(t))$ 动态时变。
3. **重尾非高斯脉冲噪声（Heavy-Tailed Non-Gaussian Noise）**：海面多径反射与耀斑闪烁导致传感量测服从高斯混合/重尾分布（常规高斯噪声叠加 $12\%\text{–}18\%$ 概率、幅值 $6\sigma\text{–}10\sigma$ 的脉冲离群野值）。
4. **间歇传感丢包（Intermittent Observations）**：受海浪晃动与信道衰落影响，各节点观测按伯努利过程随机丢包。
5. **海浪扰动与未建模动力学（Wave Disturbances）**：多向 Gerstner 海浪与海流对水面艇施加持续时变的纵向、横向与艏摇综合环境扰动力/力矩 $\boldsymbol{\tau}_d(t)$。

---

## 2. 权威文献调研脉络

本算法体系综合借鉴并发展了控制、估计与机器人领域顶级期刊的四条核心理论脉络：

1. **信息论分布一致性融合（Kullback-Leibler Consensus）**：
   - G. Battistelli and L. Chisci, *"Kullback–Leibler average, consensus on probability densities, and distributed state estimation with guaranteed stability,"* **Automatica**, vol. 50, no. 3, pp. 707–718, 2014.
   - 核心启示：相较于传统欧氏状态平均易导致协方差低估与环路发散，基于 Kullback-Leibler 散度平均（KLA）的概率密度/信息矩阵一致性融合在时变切换拓扑与多跳网络下具备严格均方有界稳定性。
2. **抗重尾非高斯干扰的最大相关熵滤波（Maximum Correntropy Criterion）**：
   - B. Chen, X. Liu, H. Zhao, and J. C. Príncipe, *"Maximum correntropy Kalman filter,"* **Automatica**, vol. 76, pp. 70–77, 2017.
   - 核心启示：用信息论最大相关熵准则（MCC）替代传统最小均方误差（MMSE）准则，可在保留高斯工况最优精度的同时，通过核宽加权自动抑制重尾脉冲野值。
3. **高机动目标交互多模型估计（IMM）**：
   - H. A. P. Blom and Y. Bar-Shalom, *"The interacting multiple model algorithm for systems with Markovian switching coefficients,"* **IEEE Transactions on Automatic Control**, vol. 33, no. 8, pp. 780–783, 1988.
   - 核心启示：并行运行匀速（CV）与左右协调转弯（CT-L/CT-R）动力学子模型并按马氏链实时混合，可有效消除高速急转引起的模型失配滞后。
4. **扰动观测抗扰控制与安全控制障碍函数（ESO + CBF-QP）**：
   - Z. Peng, J. Wang, and J. Wang, *"Output-feedback cooperative formation maneuvering of autonomous surface vehicles with connectivity preservation and collision avoidance,"* **IEEE Transactions on Cybernetics**, vol. 50, no. 6, pp. 2527–2535, 2019; Z. Peng et al., **IEEE Transactions on Cybernetics**, vol. 51, no. 9, pp. 4611–4622, 2021.
   - A. D. Ames, X. Xu, J. W. Grizzle, and P. Tabuada, *"Control barrier function based quadratic programs for safety critical systems,"* **IEEE Transactions on Automatic Control**, vol. 62, no. 8, pp. 3861–3876, 2017.
   - T. I. Fossen, *Handbook of Marine Craft Hydrodynamics and Motion Control*, Wiley, 2011.
   - 核心启示：扩张状态观测器（ESO）实时估计并前馈抵消海浪/海流集总扰动；控制障碍函数（CBF-QP）以解析最小偏离投影保证岛礁避障与艇间防碰的前向不变性，克服传统人工势场（APF）的局部极小值与贴岸振荡缺陷。

---

## 3. 物理动力学与闭环仿真模型（固定步长 RK4）

全系统采用固定积分步长 $\Delta t = 0.02\,\text{s}$ 的四阶龙格-库塔（RK4）数值积分与确定性种子伪随机数生成器（Mulberry32 Seeded PRNG），保证双轨算法在**完全相同的随机种子、目标机动轨迹、海浪扰动、传感器脉冲噪声、三维岛礁遮挡与拓扑切换序列**下同步并行解算。

### 3.1 水面无人艇 3-DOF 非线性动力学（Fossen 模型）
每艘 USV 的水平面位姿为 $\boldsymbol{\eta}_i = [x_i, z_i, \psi_i]^\top$，体坐标系速度为 $\boldsymbol{\nu}_i = [u_i, v_i, r_i]^\top$（纵荡、横荡、艏摇角速度）：
$$\dot{\boldsymbol{\eta}}_i = \mathbf{R}(\psi_i)\boldsymbol{\nu}_i$$
$$\mathbf{M}\dot{\boldsymbol{\nu}}_i + \mathbf{C}(\boldsymbol{\nu}_i)\boldsymbol{\nu}_i + \mathbf{D}(\boldsymbol{\nu}_i)\boldsymbol{\nu}_i = \boldsymbol{\tau}_i + \boldsymbol{\tau}_{d,i}(t)$$
其中：
- 惯性矩阵 $\mathbf{M} = \mathrm{diag}(m_{11}, m_{22}, m_{33})$，科氏与向心矩阵 $\mathbf{C}(\boldsymbol{\nu})$ 满足斜对称性，水动力阻尼包含线性与二次非线性项 $\mathbf{D}(\boldsymbol{\nu}) = \mathrm{diag}(d_{11}+d_{11q}|u|, d_{22}+d_{22q}|v|, d_{33}+d_{33q}|r|)$；
- 控制输入 $\boldsymbol{\tau}_i = [\tau_{u,i}, 0, \tau_{r,i}]^\top$ 存在推力与转向力矩物理饱和约束（欠驱动特性，$|\tau_u| \le \tau_{u,\max}, |\tau_r| \le \tau_{r,\max}$）；
- 环境扰动 $\boldsymbol{\tau}_{d,i}(t)$ 由海面多向波浪力与稳态/时变洋流共同驱动。

### 3.2 空中四旋翼无人机三维动力学
每架 UAV 的三维位置 $\mathbf{p}_i = [x_i, y_i, z_i]^\top$ 与速度 $\mathbf{v}_i = [v_{x,i}, v_{y,i}, v_{z,i}]^\top$ 满足受气动阻尼与阵风扰动 $\mathbf{w}_i(t)$ 作用的二阶耦合动力学：
$$\dot{\mathbf{p}}_i = \mathbf{v}_i, \qquad \dot{\mathbf{v}}_i = \mathbf{a}_{\mathrm{cmd},i} - c_d \mathbf{v}_i + \mathbf{w}_i(t)$$
其三维滚转角 $\phi_i$ 与俯仰角 $\theta_i$ 由体坐标系加速度分量物理反解得到，以真实驱动机体的前倾与侧倾姿态。

### 3.3 传感量测与三维岛礁 LOS 遮挡模型
对任意节点 $i$ 在时刻 $k$ 对目标艇位置 $\mathbf{p}_T(k) = [x_T, z_T]^\top$ 的量测：
1. **3D 视线遮挡判定**：沿节点三维天线/光电吊舱坐标 $\mathbf{p}_{i,3\mathrm{D}}$ 至目标艇上层建筑坐标 $\mathbf{p}_{T,3\mathrm{D}}$ 的空间线段等距步进采样，若任意采样点高度低于海岛三维高度场 $h_{\mathrm{terrain}}(x, z)$，则置 $\gamma_{i,\mathrm{los}}(k) = 0$（遮挡无观测）；否则 $\gamma_{i,\mathrm{los}}(k) = 1$。
2. **间歇丢包与重尾脉冲噪声**：在满足探测距离且 $\gamma_{i,\mathrm{los}}(k) = 1$ 时，传感器以接收概率 $1 - p_{\mathrm{drop}}$ 输出极坐标量测 $\mathbf{z}_i(k) = [\rho_i, \beta_i]^\top + \mathbf{v}_i(k)$，其中噪声服从双分量高斯混合分布：
$$\mathbf{v}_i(k) \sim (1 - \epsilon)\,\mathcal{N}(\mathbf{0}, \mathbf{R}_0) + \epsilon\,\mathcal{N}(\mathbf{0}, \kappa^2 \mathbf{R}_0), \quad \epsilon \in [0.12, 0.22], \; \kappa \in [6, 10]$$

---

## 4. 公平传统基准轨：`D-EKF + APF-PID`

为保证学术对比的绝对严谨与公平，基准轨完整实现工程与文献中广泛采用的经典分布式估计与编队跟踪方案，参数经严格整定（在无脉冲野值、无遮挡的常规高斯平稳工况下定位 RMSE 稳定在 $1.8\text{–}2.4\,\text{m}$ 范围内，绝不人为削弱）：

1. **分布式一致性扩展卡尔曼滤波（`D-EKF`）**：
   - 采用标准匀速（CV）运动学状态 $\mathbf{x} = [x, z, v_x, v_z]^\top$，局部执行标准 EKF 时间预测与极坐标雅可比 $\mathbf{H}_i$ 量测更新；
   - 在当前活跃通信图 $\mathcal{G}(t)$ 上与邻居执行一步标准欧氏加权状态平均：
     $$\hat{\mathbf{x}}_i^{+} = \hat{\mathbf{x}}_i + \alpha_c \sum_{j \in \mathcal{N}_i(t)} (\hat{\mathbf{x}}_j - \hat{\mathbf{x}}_i)$$
2. **人工势场 PID 编队跟踪控制（`APF-PID`）**：
   - 各 USV/UAV 依据本地 `D-EKF` 目标估计位置计算固定几何编队期望点，结合经典人工势场（APF）岛礁斥力与艇间斥力合成期望航向与速度；
   - 采用整定良好的视线导引（LOS）+ PID 纵荡与艏摇控制律生成推力与力矩指令。

---

## 5. 原创先进算法轨：`MC-IMM-KLA + ESO-CBF-CT`

针对五大核心痛点，自主设计了**估计-控制深度耦合的海空跨域智能协同定位与自适应跟踪体系**：

### 5.1 协同定位：`MC-IMM-KLA`（最大相关熵交互多模型 KL 一致性信息滤波）

#### (1) 三模式交互多模型预测（IMM Mixing & Mode Prediction）
每个节点维护 3 个并行运动学子模型 $m \in \{1:\mathrm{CV},\; 2:\mathrm{CT\text{-}L}(+\omega_0),\; 3:\mathrm{CT\text{-}R}(-\omega_0)\}$，模型概率向量 $\boldsymbol{\mu}_i(k) = [\mu_{i,1}, \mu_{i,2}, \mu_{i,3}]^\top$ 遵循马尔可夫转移矩阵 $\boldsymbol{\Pi}$：
$$\bar{c}_{i,m} = \sum_{r=1}^3 \Pi_{rm}\mu_{i,r}(k-1), \qquad \mu_{i,r|m} = \frac{\Pi_{rm}\mu_{i,r}(k-1)}{\bar{c}_{i,m}}$$
在每一时刻完成状态与信息矩阵的交互混合后，按对应状态转移矩阵 $\mathbf{F}_m(\Delta t)$ 推进预测，使滤波器在目标执行蛇形突防、绕岛急转或突发变速时自动提升对应转弯模式权重，彻底消除单模型相位滞后。

#### (2) 自适应带宽最大相关熵信息更新（MCC Robust Information Update）
在信息空间中，定义先验信息矩阵 $\mathbf{\Omega}_{i,m}^{-} = (\mathbf{P}_{i,m}^{-})^{-1}$ 与信息向量 $\mathbf{q}_{i,m}^{-} = \mathbf{\Omega}_{i,m}^{-} \hat{\mathbf{x}}_{i,m}^{-}$。当节点 $i$ 获得有效量测 $\mathbf{z}_i(k)$ 时，计算极坐标新息 $\mathbf{e}_{i,m} = \mathbf{z}_i(k) - h_i(\hat{\mathbf{x}}_{i,m}^{-})$ 及其马氏距离 $d_{i,m} = \sqrt{\mathbf{e}_{i,m}^\top \mathbf{R}_0^{-1} \mathbf{e}_{i,m}}$。引入基于最大相关熵准则（MCC）的高斯核鲁棒权值：
$$L_{i,m}(k) = \exp\!\left(-\frac{d_{i,m}^2}{2\sigma_c^2}\right)$$
其中自适应核宽 $\sigma_c$ 与理论卡方置信门限协同整定。于是节点 $i$ 的局部鲁棒信息增量记为：
$$\delta\mathbf{\Omega}_{i,m} = L_{i,m}(k)\,\mathbf{H}_{i,m}^\top \mathbf{R}_0^{-1} \mathbf{H}_{i,m}, \qquad \delta\mathbf{q}_{i,m} = L_{i,m}(k)\,\mathbf{H}_{i,m}^\top \mathbf{R}_0^{-1}\!\left(\mathbf{e}_{i,m} + \mathbf{H}_{i,m}\hat{\mathbf{x}}_{i,m}^{-}\right)$$
**抗差机理**：
- 当量测处于正常高斯噪声区间（$d_{i,m} \lesssim 2.5$）时，$L_{i,m} \approx 1$，退化为最优扩展信息滤波；
- 当突发重尾脉冲/多径野值入侵（$d_{i,m} \gg 4$）时，$L_{i,m} \to 0$，异常量测的信息贡献被平滑归零，避免协方差失真与状态跳变。

#### (3) 空海异构加权 KL 散度信息一致性融合（Air-Sea KLA Consensus）
各节点更新自身局部信息对 $(\mathbf{\Omega}_{i,m}^{(0)}, \mathbf{q}_{i,m}^{(0)})$ 后，在当前时变通信图 $\mathcal{G}(t)$ 上执行 $N_c = 2$ 轮基于 Kullback-Leibler 平均（KLA）的异构置信加权一致性迭代：
$$\mathbf{\Omega}_{i,m}^{(l+1)} = \sum_{j \in \mathcal{N}_i(t) \cup \{i\}} \pi_{ij}(t)\,\mathbf{\Omega}_{j,m}^{(l)}, \qquad \mathbf{q}_{i,m}^{(l+1)} = \sum_{j \in \mathcal{N}_i(t) \cup \{i\}} \pi_{ij}(t)\,\mathbf{q}_{j,m}^{(l)}$$
其中权重 $\pi_{ij}(t)$ 采用**空海视距置信修正 Metropolis 权值**：拥有无遮挡高空视距的 UAV 节点因携带高 Fisher 信息量 $\mathrm{tr}(\delta\mathbf{\Omega}_j)$，在邻居聚合中自动获得更高信息路由优先级，使得被岛礁遮挡的水面 USV 在 1~2 跳内即可实时继承空中 UAV 的高精度目标后验分布。同时，各子模型似然在融合后更新模式概率 $\mu_{i,m}(k)$ 并输出最终融合估计 $\hat{\mathbf{x}}_i(k)$ 与全局协同后验协方差 $\mathbf{P}_i(k)$。

### 5.2 协同跟踪控制：`ESO-CBF-CT`（扩张状态观测器 + 安全控制障碍函数协同跟踪）

#### (1) 非线性扩张状态观测器（ESO）实时抗扰
对每艘 USV 的纵荡与艏摇通道分别设计二阶线性/非线性扩张状态观测器，将未知海浪、海流与未建模水动力耦合项统一视为扩张状态 $d_{u,i}, d_{r,i}$：
$$\begin{cases}
\dot{\hat{u}}_i = \hat{d}_{u,i} + m_{11}^{-1}\tau_{u,i} - \beta_{1u}(\hat{u}_i - u_i) \\
\dot{\hat{d}}_{u,i} = -\beta_{2u}(\hat{u}_i - u_i)
\end{cases}$$
同理构建艏摇通道观测器 $(\hat{r}_i, \hat{d}_{r,i})$，在控制律中直接前馈抵消 $-\mathbf{M}\hat{\mathbf{d}}_i(t)$，消除海浪引起的持续跟踪静差与航向摆动。

#### (2) 曲率前瞻式空海协同合围与拓扑增强导引
- **USV 三簇动态合围**：利用 `MC-IMM-KLA` 输出的目标位置 $\hat{\mathbf{p}}_T$、速度 $\hat{\mathbf{v}}_T$ 与 IMM 等效转弯率 $\hat{\omega}_T = (\mu_2 - \mu_3)\omega_0$，前瞻预测目标下一周期运动切线，将 3 组 10 艘 USV 动态分配至随目标航向旋转的扇区合围点，并叠加目标速度前馈 $\hat{\mathbf{v}}_T$ 与编队一致性微调项，显著压缩机动拐点处的滞后误差。
- **UAV 超视距中继构型优化**：5 架 UAV 在高空以目标估计位置为中心构建自适应五边形空域中继环，既最大化对目标的多视角三角交会几何精度（GDOP 最优），又维持对三组水面 USV 的高连通度（最大化拉普拉斯代数连通度 $\lambda_2(\mathbf{L})$）。

#### (3) 解析控制障碍函数安全滤波器（Analytical CBF-QP）
针对海岛地形与邻艇防碰，构造光滑控制障碍函数 $h_k(\mathbf{p}_i) = \|\mathbf{p}_i - \mathbf{c}_k\|^2 - R_{\mathrm{safe},k}^2 \ge 0$。对名义期望速度 $\mathbf{v}_{\mathrm{nom},i}$ 求解最小偏离二次规划（CBF-QP）：
$$\mathbf{v}_i^* = \arg\min_{\mathbf{v}} \frac{1}{2}\|\mathbf{v} - \mathbf{v}_{\mathrm{nom},i}\|^2 \quad \text{s.t.} \quad \nabla h_k(\mathbf{p}_i)^\top \mathbf{v} + \alpha_{\mathrm{cbf}} h_k(\mathbf{p}_i) \ge 0$$
其单约束/活跃集解析投影使无人艇在逼近岛礁峭壁时沿安全切线顺滑绕行，彻底消除 APF 斥力引发的减速停滞与往复抖动。

---

## 6. 理论稳定性与性能提升机理总结

| 挑战工况 | 传统基准 (`D-EKF + APF-PID`) 退化机理 | 自研算法 (`MC-IMM-KLA + ESO-CBF-CT`) 突破机理 |
| :--- | :--- | :--- |
| **岛礁 3D LOS 遮挡** | 局部无观测且简单状态平均导致协方差漂移 | KLA 信息矩阵融合 + UAV 高空视距跨跳注入，1~2 跳维持全局精度 |
| **非高斯脉冲野值** | MMSE 准则对离群野值二次方放大，轨迹剧烈跳变 | MCC 高斯核权重 $L_{i,m}\to 0$ 自动剔除离群脉冲，收敛平稳 |
| **目标高速急转机动** | 单一 CV 模型存在显著拐点相位滞后 | 3 模式 IMM 实时锁定转弯角速率 + 速度/曲率前馈导引 |
| **海浪扰动与近岛绕行** | 积分项滞后、APF 斥力引发近岸振荡与掉速 | ESO 实时前馈抑浪 + CBF-QP 最小偏离切向滑行绕岛 |
| **通信拒止与拓扑切换** | 断链节点状态失配、重连时瞬态冲击大 | KLA 概率密度一致性保证信息矩阵正定与无过冲平滑重构 |

---

## 7. 算法驱动的前端指挥台映射设计（Form Follows Algorithm）

本软件前端界面不堆砌任何无关装饰面板，所有遥测视图与操控入口均由上述后端算法核心变量直接衍生：
1. **核心指标与双轨实时曲线区**：直接呈现 `MC-IMM-KLA` vs. `D-EKF` 的定位 RMSE 对比曲线、`ESO-CBF-CT` vs. `APF-PID` 的跟踪 RMSE 对比曲线，实时计算并高亮达标提升率（>30% / >20%），并在通信拒止/拓扑切换/岛礁强遮挡触发时在时间轴同步绘制事件幕布。
2. **算法机理遥测抽屉（可折叠）**：精准可视化本算法的四个真实内部机理变量——（a）IMM 三模式后验概率 $\mu_{\mathrm{CV}}, \mu_{\mathrm{CT\text{-}L}}, \mu_{\mathrm{CT\text{-}R}}$；（b）MCC 平均相关熵权重 $\bar{L}_k$ 与脉冲野值抑制率；（c）空海通信拓扑代数连通度 $\lambda_2(\mathbf{L})$ 与 LOS 遮挡比；（d）ESO 实时扰动估计幅值 $\|\hat{\mathbf{d}}\|$ 与 CBF 活跃介入次数。
3. **极简图标操控坞**：单入口、零重复，仅保留仿真启停/重置/倍速、目标机动模式切换、突发挑战工况注入（通信拒止/拓扑切换/脉冲干扰）、预设电影机位、三维态势图层显隐（通信链路/基准幽灵残影/误差不确定包络）、实验报告导出及全屏切换；右上角独立固定安全退出图标按钮。
