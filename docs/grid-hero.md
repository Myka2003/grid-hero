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
| 根配置 | `version: 1`；`seed` 整数 0–999999；`layers` 1–16 层，按从底到顶绘制 |
| `canvas` | `width` / `height` 64–4096（构图坐标，不是显示尺寸）；`background` 十六进制 `#rrggbb`；`transparent`；`fit` (`cover` 裁切 / `contain` 完整显示)；`anchorX` / `anchorY` 0–1 决定裁切对齐；`maxDpr` 1–3 |
| `motion` | `autoplay`；`fps` 整数 6–60；`timeScale` 0–4（0 等于静止） |
| `interaction` | `radius` 0.02–0.5（相对画幅短边）；`extraMarks` 允许在格点之间补点 |
| `label` | `show`；`title`；`caption`；`color` (`#rrggbb`)；`showMotionToggle` |

### 图层字段

| 类别 | 选项 |
|---|---|
| 标识与可见性 | `name`、`visible`、`opacity` (0–1)、`salt` (0–999999；省略时用图层索引 × 101) |
| 笔触 | `shape`: `dot`, `triangle`, `rectangle`, `rounded-star`, `binary`, `ascii`；`fill` / `stroke` (`#rrggbb`)、`width` (0–12)、`hollow`、`union`、`chars` (ASCII 图层字库，1–64 字符) |
| 格网 | `size` (1–120)、`gap` (−24–240)、`aspect` (0.1–360，仅矩形和 ASCII)、`rounding` (0–100，仅矩形)、`x` / `y` (−4096–4096) |
| 强度 | `mode`: `random`, `smooth`, `fractal`, `snakes`, `blobs`, `image`, `drift`, `gradient`；`scale` (8–1000)、`density` / `cut` / `range` (0–100：格点密度 / 强度门槛 / 尺寸波动) |
| 区域 | `zone`: `full`, `diagonal`, `upper-island`, `lower-island`, `crosscurrent`, `orbit` |
| 动效 | `phase` (−10000–10000)、`speed` (−2–2，每秒相位推进量；0 固定；正负号改变方向)；`mouse`、`mouseStrength` (0–100) |
| 图像 | `mode: "image"` 时必须设 `image`，为仓库内 `images/` 目录下的文件名（PNG、JPEG、WebP、AVIF），不接受网址；图片读不到只跳过该层 |

## 怎么调才不乱

几个实测有用的手法：

- **想减轻杂乱**：先提高次要图层的 `cut`，或降低它的 `opacity`。不用换 seed。
- **想让两层咬合**：给它们相同的 `salt`、`mode`、`scale` 和 `speed`，两条等高线会沿同一份强度场走，边缘自然贴合。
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
