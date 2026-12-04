# 配置说明

页面结构：

```
index.html      入口，引用 src/hero.css 和 src/hero.mjs
scene.json      ← 只改这个文件
src/           校验、渲染、动画循环
images/         可选，mode: "image" 用的本地图片
```

## 改画面只动一个文件

编辑 [`../scene.json`](../scene.json)。下面是版本 1 的全部字段；除 `version` 和 `layers` 外，省略字段会使用默认值。

未知字段或非法值会让整份配置被拒绝（浏览器控制台打印出错字段名），画面保持空白底色，不会画出半成品。这是故意的：宁可空着，也不要让人看到一个不认识的图。

| 位置 | 选项 |
|---|---|
| 根配置 | `version: 1`；`seed` 整数 0–999999；`layers` 1–16 层，按从底到顶绘制；`focus`、`light` 见下 |
| `canvas` | `width` / `height` 64–4096（构图坐标，不是显示尺寸）；`background` 十六进制 `#rrggbb`；`transparent`；`fit` (`cover` 裁切 / `contain` 完整显示)；`anchorX` / `anchorY` 0–1 决定裁切对齐；`maxDpr` 1–3；`grain` / `fibre` / `scanline` 见「整幅后处理」 |
| `motion` | `autoplay`；`fps` 整数 6–60；`timeScale` 0–4（0 等于静止）；`ease`、`stagger` 见「时间」 |
| `interaction` | `radius` 0.02–0.5（相对画幅短边）；`extraMarks` 允许在格点之间补点；`trail` 见「时间」 |
| `label` | `show`；`title`；`caption`；`color` (`#rrggbb`)；`showMotionToggle` |

### 图层字段

| 类别 | 选项 |
|---|---|
| 标识与可见性 | `name`、`visible`、`opacity` (0–1)、`salt` (0–999999；省略时用图层索引 × 101) |
| 笔触 | `shape`: `dot`, `triangle`, `rectangle`, `rounded-star`, `binary`, `ascii`, `ring`（环）, `line`（短线，受 `aspect`）, `cross`（十字）, `arc`（Truchet 四分之一弧，转动后首尾相接）, `diagonal`（半格三角）、`rhombus`（菱形，三个共享格位就是等距立方）；`fill` / `stroke` (`#rrggbb`)、`width` (0–12)、`hollow`、`union`、`chars` (1–64 字符) |
| 格网 | `size` (1–120)、`gap` (−24–240)、`aspect` (0.1–360，仅 `rectangle` / `ascii` / `line`)、`rounding` (0–100，仅矩形)、`x` / `y` (−4096–4096) |
| 分轴间距 | `gap` 可写成 `[x, y]`：一轴闭合（设成 `-size`）让笔触连成丝，另一轴张开让丝彼此分开。配 `depth.swell` 就是丝带锥度——薄行各自按高度取宽，叠起来自然收窄，不需要会“收窄”的形状 |
| 强度 | `mode`：噪声类 `random`, `smooth`, `fractal`, `snakes`, `blobs`, `drift`, `gradient`, `image`；几何类 `radial`（圆盘，半径 = `scale`）, `linear`（直线渐变）, `bands`（条带）, `ripple`（同心环）, `spiral`（螺旋）。`scale` (8–1000)、`density` / `cut` / `range` (0–100) |
| 区域 | `zone`: `full`, `diagonal`, `upper-island`, `lower-island`, `crosscurrent`, `orbit`；`bounds` `[x0, y0, x1, y1]`（0–1，与 `zone` 取交集） |
| 合成 | `blend`: `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `difference`, `add`, `mask`（只画在下方已有笔触上）, `knockout`（挖空下方图层） |
| 动效 | `phase` (−10000–10000)、`speed` (−2–2，每秒相位推进量)；`mouse`、`mouseStrength` (0–100) |
| 图像 | `mode: "image"` 时必须设 `image`，为 `images/` 下的文件名（PNG、JPEG、WebP、AVIF），不接受网址 |

### 四个可选维度

每层还可以带 `field`、`lattice`、`mark`、`ink` 四个小对象。省略任何一个，这一层就和原来一模一样；只写需要的键。**它们全部默认不生效**——默认值是 0 / false / null，不写就不执行、也不付代价。

| 对象 | 键 | 作用 |
|---|---|---|
| `field` 场 | `angle` (−360–360)、`stretch` (0.1–10)、`center` `[x, y]`（画幅比例，−1–2） | 绕中心旋转、拉长强度场；几何场的圆心也在这里。格网本身不转 |
| | `warp` (0–100) | 用噪声扭曲坐标：圆变成水滴，条带变成木纹。几何场加了 `warp` 也会随 `speed` 流动 |
| | `with` `{mode, scale, op}` | 第二个场与本层的场相遇。`op`: `union`（取大）, `intersect`（取小）, `subtract`, `multiply`, `difference`。`scale` 省略时沿用本层；与本层共享方向和扭曲 |
| | `pulse` (0–100)、`shimmer` (0–100) | `pulse` 让门槛随相位一起呼吸；`shimmer` 让每格错开一点节拍，呼吸变成闪烁 |
| | `life` (0–100) | 每格自己走一遍生死：出生、胀大、停住、消失。`shimmer` 决定谁先出生。**`pulse` 是所有格一起呼吸，`life` 是每格各自一轮**——格子会真的消失再长出来，不是整体变淡 |
| | `fold` `{count 1–12, angle}` | 采样**前**把坐标折叠 `count` 次，笔触、颜色、字符全继承这个对称。count 2 是镜像，count 6 是万花筒。**只对本身不对称的场有效**——径向场已经是对称的，折叠它看不出任何东西 |
| `lattice` 格位 | `offset` (0–1) | 奇数行错开一段：0.5 是砖缝，配圆点就近似六边形 |
| | `jitter` (0–100) | 每格位置随机偏移，像手放上去的 |
| | `merge` (0–100) | 把 4×4 的格子按概率并成大块、2×2 中块或单格，形成大小分级的方块构图 |
| | `polar` | 行绕成同心环：`size + gap` 是环距，`x` / `y` 移动圆心，笔触沿切向摆放 |
| | `wander` (0–100) | `jitter` 是手放上去就不动了，`wander` 让偏移随相位继续漂。位移量是格距的一个比例：**低于一半看着还是整齐的格网，80 以上读起来像破损，60 左右是不整齐但还活着** |
| | `stream` (0–100) | 场变成水流：笔触顺着场的坡向被带走，再放回原格，各有各的节拍。格网还是格网，但看得出在流 |
| | `skew` (0–100) | 切变格网。方形网点切斜了，就是半调网屏的那个角度 |
| | `soft` (0–100) | 区域边缘不再是一条切断的线，而是朝外逐渐稀疏。`zone` 和 `bounds` 都适用 |
| `mark` 朝向 | `turn` (−360–360)、`scatter` (0–360)、`flow` | 固定角度、每格随机散开的角度、沿场的等值线。`arc` / `diagonal` / `line` / `rectangle` 会吸附到能首尾相接的角度：`arc` + `scatter: 360` 即 Truchet 迷宫 |
| | `shade` | 场不只决定哪些格子出现，还决定**画哪个字符**：亮处用墨重的字，暗处用墨轻的。`chars` 这时被当成重量梯度，且**按实测墨量自动排序**——手排的梯度通常是错的（`@%#*+=-:.` 里 `:` 比 `-` 更黑） |
| | `arrow` | `chars` 改读成**一圈方向**，由场的坡向选字：8 个字符就是 8 个方向，4 个就是 4 个，从正东起顺时针数。只看箭头就能读出场的形状。**不能和 `shade` 同时开**——同一串字符不能既是重量又是方向 |
| | `rough` (0–100) | 笔触轮廓不再是干净曲线，带上撕边的起伏。同一个位置的撕边每帧都一样 |
| `ink` 着色 | `colors`（0–6 个 `#rrggbb`，空时用 `fill`）、`by`: `field` / `x` / `y` / `cell` | 按场强、横向、纵向或逐格随机分配颜色 |
| | `dither` (0–100) | 有序抖动：两色交界处变成棋盘般的过渡，门槛的边缘也随之颗粒化 |
| | `offset` `[dx, dy]` (−24–24) | 第 n 种颜色偏移 n 倍，像套色没对准的孔版印刷 |
| | `glow` (0–40) | 笔触以自身颜色发光 |
| | `grain` (0–100) | 纸纹咬进墨里，空格不受影响 |
| | `steps` (0–48) | 在 `colors` 的相邻档之间插值，把 4–6 个色摊成连续色阶。在 OKLab 里插值，中途不会发灰。0 = 不插值（原样） |
| | `shift` (0–100) | 色阶沿相位整体滑动，像在换色。速率跟着本层的 `speed` 走（`speed` 0.6 + `shift` 60 约 2.8 秒一轮）。`band` 先量化、`shift` 后滑动，所以色块是**整块换色**，不会散 |
| | `wash` `{melt, split, band}` | 见下一节 |

### `ink.wash`：弥散

三个标量，一起决定「笔触的边界还剩多少」。

| 键 | 取值 | 作用 |
|---|---|---|
| `melt` | 0–100 | 把整层糊开。**melt 是「底」，不是「面」**——需要分辨率的东西（`depth`、字符、细密笔触）必须锐利地叠在它**上面**，不能和它同层 |
| `split` | 0–10 | 把颜色通道错开一点，像套色没对准 |
| `band` | 0–48 | 把色阶切成几级硬台阶 |

**`band` 不是敌人，`band` 单独用才是。** `band` 切色阶，`melt` 把硬边糊柔——两个一起就是等高线。`band` 没有 `melt` 就是扁平色块。

`melt` 会让 `depth` 塌成格子布、字符糊成点、细密排线糊成雾，所以 **`melt` 不能和任何 `depth` 后果同层**。逐层的 `ink.grain` 也一样（它会从小缓冲里粗着回来）——要纸纹就用整幅的 `canvas.grain`。这两种组合都会被校验直接拒掉并指出字段。

### `depth`：隆起

`field`/`lattice`/`mark`/`ink` 管的是平面内的排布。`depth` 给每个格点一个**高度**，这是项目里唯一和纵深有关的东西。

| 键 | 取值 | 作用 |
|---|---|---|
| `from` | `focus`（到焦点的距离）、`field`（本层强度）、`gradient`（自上而下） | 高度从哪来 |
| `radius` | 0.02–0.6 | `from: focus` 的作用半径，按短边比例 |
| `falloff` | `dome`（半球）、`bell`（平顶软边）、`linear` | 高度随距离怎么落 |
| `lift` | −200–200 | 高度把笔触上下移动多少像素 |
| `spread` | −300–300 | 沿半径向外推多少（占半径的百分比） |
| `swell` | −100–400 | 高度把笔触放大多少（%） |
| `shade` | 0–100 | 高度改用颜色表达：越高越靠 `ink.colors` 的前端。要 2–4 个色才看得出 |
| `extrude` | 0–300 | 每个笔触向下拉出侧壁。柱子、方块都靠它 |
| `order` | `flat`（默认，全部一起画）、`row`（从后往前逐行画） | `row` 才有遮挡：近处的行盖住远处的行 |

**`swell` 要明显大于 `spread`，否则中间会凹成一个洞。** 经验上 `swell` 至少是 `spread` 的三倍。

`order: row` 和 `extrude` 只在 `blend: normal` 下成立——它们需要“逐层完成后再叠”，而 `mask`/`knockout` 要读下层已画好的内容。违反会被校验直接拒掉并指出字段。

### `focus`：一个点，两个驱动

`depth` 的 `from: focus` 和每层的 `mouse` 都读同一个焦点。它的位置由两件事**相加**得到，不是二选一：

| 键 | 取值 | 作用 |
|---|---|---|
| `drift` | 0–100 | 自己走：两道互质频率的正弦叠加，轨迹不重复。0 等于不动 |
| `cycle` | 0.5–60 | 走完一轮多少秒 |
| `reach` | 0–100 | 走到画幅多远的范围 |
| `mouse` | 0–100 | 指针把漂移中的点拉过去多少。100 = 完全跟随；0 = 完全无视指针 |

省略整个 `focus` 就是 `drift: 0, mouse: 100`——只跟鼠标，和自己动之前的行为一致。

想让画面**不用鼠标也在动**，给 `drift` 一个值就行；想让鼠标也能介入，`mouse` 保持 100，两者自动叠加。

### `light`：一盏灯（场景级，可省略）

`light: {angle 0–360, falloff 0–100}`。**省略整个 `light` 就是 `null`，一盏灯都不点**，画面和加它之前一模一样——所以别指望它默认生效。

- `angle` 光从哪个方向来。受光面变亮、背光面落进阴影，高度才读得出是「面」。
- `falloff` 暗角强度。

**只有带「面」的高度能被照亮**：`depth.from: focus`（径向）和 `depth.from: gradient`（垂直）。`depth.from: field` 没有面可照，给它配灯是白写。

它还要求焦点真的在动：`focus` 的 `drift` 和 `mouse` 都是 0 时，焦点不存在，高度恒为 0，灯照不到任何东西。

### 时间：`ease`、`stagger`、`trail`

| 键 | 取值 | 作用 |
|---|---|---|
| `motion.ease` | 0–100 | **改速率，不改位置，永不倒退**。`elapsed = clock − e·(P/2π)·cos(2π·clock/P)`，P 固定 8 秒。画面会像呼吸一样快慢交替，但不会倒着走 |
| `motion.stagger` | 0–100 | 每层偏移 `index × stagger/100` 的相位。几层同样的场不再齐步走 |
| `interaction.trail` | 0–100 | 指针划过的痕迹。它是**渲染器里唯一的跨帧状态**（环形缓冲，最多 14 点，指数衰减）；别的都是当前帧算出来的 |

### 整幅后处理：`grain`、`fibre`、`scanline`

都是场景级、默认 0、画完整幅再叠上去，所以**不需要分辨率**——这正是它们和逐层 `ink.grain` 的区别。

| 键 | 取值 | 作用 |
|---|---|---|
| `canvas.grain` | 0–100 | 各向同性的颗粒，像胶片 |
| `canvas.fibre` | 0–100 | **有方向**的纤维，像纸的帘纹。噪声是 8 像素宽、1 像素高，所以被抹成了丝 |
| `canvas.scanline` | 0–100 | 扫描线 |

三个都用 `source-atop` / `destination-out` 合成，**不用 `multiply`**——`multiply` 会把透明底也涂上，那是 `split` 曾经把整层画成白纸的同一个错误。

`grain` **不是性能优化**（实测 62 对 63 毫秒，图案填充太便宜了），它只买更细腻的质感。

## 例子

一个被条带切开的圆，边缘轻微晃动，随机色点像套印：

```json
{"shape": "dot", "mode": "radial", "scale": 150, "size": 6, "gap": 2, "cut": 30,
 "field": {"warp": 12, "with": {"mode": "bands", "scale": 18, "op": "subtract"}},
 "ink": {"colors": ["#1d3b8f", "#e8452c"], "by": "cell", "offset": [1.5, 1]}}
```

一张 Truchet 迷宫：每格随机转 90° 的倍数，弧线自动首尾相接

```json
{"shape": "arc", "mode": "smooth", "size": 18, "gap": 0, "cut": 0, "mark": {"scatter": 360}}
```

## 怎么调才不乱

几个实测有用的手法：

- **想减轻杂乱**：先提高次要图层的 `cut`，或降低它的 `opacity`。不用换 seed。
- **想让两层咬合**：给它们相同的 `salt`、`mode`、`scale` 和 `speed`，两条等高线会沿同一份强度场走，边缘自然贴合。
- **想要一个干净的形**：用几何场（`radial` / `linear` / `bands`）定形，再用一点 `field.warp` 让它活过来，比在噪声里碰运气可靠。
- **想让一层成形、另一层只在形里显现**：下层定出形状，上层用 `blend: "mask"`；想在形里开窗，用 `knockout`；在同一层里做，用 `field.with` 的 `intersect` / `subtract`。
- **想要一块渐变的面而不是三层叠色**：同一层给 `ink.colors`，再加 `dither`，比三层不同 `cut` 更省也更整。
- **想要构图的层级而不是均匀的格子**：`lattice.merge` 让大块和小格共存。
- **想让画面安静下来**：减少到 2–3 层，其余靠 `opacity` 压到 0.5 以下。
- **想让节奏变慢**：调小 `motion.timeScale` 和每层的 `speed`，比调 `fps` 更自然——`fps` 只影响流畅度，不影响速度。

`scale` 和 `size` 是两件事：`scale` 是噪声的波长（图形长多大），`size` 是单个格点多大。想让图形变大但点不变粗，只加 `scale`。

## 边界

- 这个页面是**公开**的。`scene.json` 和 `images/` 里的任何东西都能被匿名读取，不要放私人数据、私人照片或密钥。
- 校验限制每层及总格点数量，避免误配让页面卡死。
- 高分屏会按总画布数量限制内部分辨率，图层加多了不会把内存吃穿。
- 动画离开视口或切到后台就停，不空转耗电。
- 浏览器开启「减少动态效果」时默认静止，可以手动点播放。
- 目前**没有**任何数据映射。心率、运动、情绪这类接入是后续的事，现在只有静态配置。

## 验证

```bash
node --test tests/grid-config.test.mjs    # 配置校验 + 渲染核心
node tests/grid-browser.mjs               # 真实 Chromium 端到端
```

浏览器测试会自己起一个静态服务器，覆盖：自动播放、暂停保持帧、减少动态效果默认静止、手动播放、离屏停止、非法配置降级、桌面与手机布局。

## 发布到 Glance

Glance 用原生 `iframe` widget 引用，不改 Glance 源码：

```yaml
pages:
  - name: Home
    head-widgets:
      - type: iframe
        title: Grid Hero
        hide-header: true
        source: https://<这个仓库的地址>/
        height: 388
```

`head-widgets` 让它横跨整个内容区。改完 `scene.json` 推送即可，Glance 那边不用动；浏览器会重新验证配置的缓存。

若要把 widget 整个撤掉，删掉 `head-widgets` 里那一条就行。

## 多幅并排对比

[`scene-lab.html`](./scene-lab.html) 是单文件试片台，双击即可打开，不需要服务器。它能一次铺开全部预设、按 1/2/3/4 个一行排列，并且支持「只刷新选中的那一格」——这样改参数时可以留住旧版本对照。

试片台里的渲染器不是手抄的：`scripts/build-scene-lab.mjs` 从 `src/` 读取真实代码内联，并写入内容指纹；改了 `src/` 却忘记重建，`npm test` 会失败。改过源码或预设之后跑一次：

```bash
npm run build:lab
```
